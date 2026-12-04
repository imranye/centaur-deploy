#!/usr/bin/env bash
# Centaur Deploy installer: deploys Centaur into the customer's own Kubernetes cluster
# (or a fresh Linux VM via k3s), wired to the customer's own Slack app and
# model-provider keys. Nothing customer-content-related ever leaves their infra;
# the only outbound call to Centaur Deploy is license activation plus an optional,
# daily, content-free heartbeat (license id, domain, chart version).
#
# Typical use (from the onboarding page, values pre-filled):
#
#   curl -fsSL https://centaur-deploy-site.imran-c3f.workers.dev/install.sh | bash -s -- \
#     --license CDP-XXXX-XXXX-XXXX-XXXX \
#     --domain agents.acme.com \
#     --admin-email ops@acme.com \
#     --tls-email ops@acme.com \
#     --k3s
#
# Secrets are read from the environment so they never land in shell history:
#   SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET, and at least one of
#   ANTHROPIC_API_KEY / OPENAI_API_KEY.
#
# Re-running is safe: generated secrets are kept, Slack/model keys are updated
# when provided, and helm upgrades in place.
set -euo pipefail

CDEPLOY_VERSION="0.1.0"
CDEPLOY_API="${CDEPLOY_API:-https://centaur-deploy-site.imran-c3f.workers.dev}"
CHART_REPO="${CDEPLOY_CHART_REPO:-https://github.com/paradigmxyz/centaur.git}"
CHART_REF="${CDEPLOY_CHART_REF:-main}"
IMAGE_REGISTRY="${CDEPLOY_IMAGE_REGISTRY:-ghcr.io/paradigmxyz/centaur}"
IMAGE_TAG="${CDEPLOY_IMAGE_TAG:-main}"

LICENSE="${CDEPLOY_LICENSE:-}"
DOMAIN="${CDEPLOY_DOMAIN:-}"
CONSOLE_DOMAIN="${CDEPLOY_CONSOLE_DOMAIN:-}"
ADMIN_EMAIL="${CDEPLOY_ADMIN_EMAIL:-}"
TLS_EMAIL="${CDEPLOY_TLS_EMAIL:-}"
NAMESPACE="${CDEPLOY_NAMESPACE:-centaur-system}"
RELEASE="${CDEPLOY_RELEASE:-centaur}"
INGRESS_CLASS="${CDEPLOY_INGRESS_CLASS:-}"
DEFAULT_HARNESS="${CDEPLOY_DEFAULT_HARNESS:-}"
INSTALL_K3S=0
DRY_RUN=0
HEARTBEAT=1
CHART_DIR="${CDEPLOY_CHART_DIR:-}"
STATE_DIR="${CDEPLOY_STATE_DIR:-$HOME/.centaur-deploy}"

log() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarn:\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: install.sh --license KEY --domain HOST [options]

Required:
  --license KEY          Centaur Deploy license key (from your onboarding page)
  --domain HOST          Public hostname Slack will call, e.g. agents.acme.com

Options:
  --console-domain HOST  Console hostname (default: console.<domain>)
  --admin-email EMAIL    First Console admin (default: admin@<domain>)
  --tls-email EMAIL      Install cert-manager + Let's Encrypt for HTTPS
  --ingress-class NAME   Ingress class (default: traefik with --k3s, else cluster default)
  --namespace NAME       Kubernetes namespace (default: centaur-system)
  --release NAME         Helm release name (default: centaur)
  --harness NAME         Default harness: claude or codex (default: from keys given)
  --k3s                  Install k3s + helm on this Linux host first
  --chart-dir PATH       Use a local chart instead of cloning the Centaur repo
  --no-heartbeat         Skip the daily content-free license heartbeat CronJob
  --dry-run              Render values and manifests to the state dir; change nothing
  -h, --help             Show this help

Environment (secrets; never pass these as flags):
  SLACK_BOT_TOKEN        xoxb-... from your Slack app (Install App page)
  SLACK_SIGNING_SECRET   from your Slack app (Basic Information page)
  ANTHROPIC_API_KEY      enables the Claude Code harness
  OPENAI_API_KEY         enables the Codex harness
  GITHUB_TOKEN           optional; lets agents clone your private repos
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --license) LICENSE="${2:?}"; shift 2 ;;
    --domain) DOMAIN="${2:?}"; shift 2 ;;
    --console-domain) CONSOLE_DOMAIN="${2:?}"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:?}"; shift 2 ;;
    --tls-email) TLS_EMAIL="${2:?}"; shift 2 ;;
    --ingress-class) INGRESS_CLASS="${2:?}"; shift 2 ;;
    --namespace) NAMESPACE="${2:?}"; shift 2 ;;
    --release) RELEASE="${2:?}"; shift 2 ;;
    --harness) DEFAULT_HARNESS="${2:?}"; shift 2 ;;
    --chart-dir) CHART_DIR="${2:?}"; shift 2 ;;
    --k3s) INSTALL_K3S=1; shift ;;
    --no-heartbeat) HEARTBEAT=0; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; die "unknown argument: $1" ;;
  esac
done

# ---------------------------------------------------------------------------
# Validate inputs
# ---------------------------------------------------------------------------
[[ -n "$LICENSE" ]] || die "--license is required (find it on your onboarding page)"
[[ "$LICENSE" =~ ^CDP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$ ]] \
  || die "license key looks malformed: expected CDP-XXXX-XXXX-XXXX-XXXX"
[[ -n "$DOMAIN" ]] || die "--domain is required (the hostname Slack will send events to)"
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || die "invalid --domain: $DOMAIN"
CONSOLE_DOMAIN="${CONSOLE_DOMAIN:-console.$DOMAIN}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@$DOMAIN}"

if [[ "$DRY_RUN" == "0" ]]; then
  [[ -n "${SLACK_BOT_TOKEN:-}" ]] || die "SLACK_BOT_TOKEN must be set in the environment"
  [[ -n "${SLACK_SIGNING_SECRET:-}" ]] || die "SLACK_SIGNING_SECRET must be set in the environment"
  [[ "${SLACK_BOT_TOKEN}" == xoxb-* ]] || die "SLACK_BOT_TOKEN should start with xoxb-"
  [[ -n "${ANTHROPIC_API_KEY:-}${OPENAI_API_KEY:-}" ]] \
    || die "set ANTHROPIC_API_KEY and/or OPENAI_API_KEY (your own model keys; Centaur Deploy never sees them)"
fi

if [[ -z "$DEFAULT_HARNESS" ]]; then
  if [[ -n "${ANTHROPIC_API_KEY:-}" ]]; then DEFAULT_HARNESS=claude; else DEFAULT_HARNESS=codex; fi
fi
case "$DEFAULT_HARNESS" in claude|codex) ;; *) die "--harness must be claude or codex" ;; esac

RUN_DIR="$STATE_DIR/$RELEASE"
mkdir -p "$RUN_DIR"
chmod 700 "$STATE_DIR" "$RUN_DIR"

need() { command -v "$1" >/dev/null 2>&1 || die "required command not found: $1"; }
rand_hex() { openssl rand -hex "${1:-32}" | tr -d '\n'; }

# ---------------------------------------------------------------------------
# License activation (the only call home). Fails closed on an invalid or
# revoked key; fails open with a warning if the license server is unreachable
# so a Centaur Deploy outage can never block a customer's deploy.
# ---------------------------------------------------------------------------
activate_license() {
  need curl
  log "Activating license"
  local body resp code
  body=$(printf '{"license":"%s","domain":"%s","installer_version":"%s","chart_ref":"%s"}' \
    "$LICENSE" "$DOMAIN" "$CDEPLOY_VERSION" "$CHART_REF")
  set +e
  resp=$(curl -sS -m 20 -w '\n%{http_code}' -H 'content-type: application/json' \
    -d "$body" "$CDEPLOY_API/api/license/activate" 2>/dev/null)
  local rc=$?
  set -e
  if [[ $rc -ne 0 ]]; then
    warn "license server unreachable; continuing. Activation will retry via the heartbeat."
    return 0
  fi
  code="${resp##*$'\n'}"
  resp="${resp%$'\n'*}"
  case "$code" in
    200) log "License active: $(printf '%s' "$resp" | sed -n 's/.*"plan":"\([^"]*\)".*/\1/p') plan" ;;
    402|403|404) die "license rejected ($code): $resp" ;;
    *) warn "license server returned $code; continuing" ;;
  esac
}

# ---------------------------------------------------------------------------
# Optional host bootstrap: k3s + helm on a fresh Linux VM.
# ---------------------------------------------------------------------------
install_k3s() {
  [[ "$(uname -s)" == "Linux" ]] || die "--k3s only works on Linux hosts"
  need curl
  if ! command -v k3s >/dev/null 2>&1; then
    log "Installing k3s"
    curl -sfL https://get.k3s.io | sh -s - --write-kubeconfig-mode 644
  fi
  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
  if ! command -v helm >/dev/null 2>&1; then
    log "Installing helm"
    curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash
  fi
  INGRESS_CLASS="${INGRESS_CLASS:-traefik}"
}

fetch_chart() {
  if [[ -n "$CHART_DIR" ]]; then
    [[ -f "$CHART_DIR/Chart.yaml" ]] || die "--chart-dir has no Chart.yaml: $CHART_DIR"
    return
  fi
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
  if [[ -n "$here" && -f "$here/../../contrib/chart/Chart.yaml" ]]; then
    CHART_DIR="$(cd "$here/../../contrib/chart" && pwd)"
    return
  fi
  need git
  log "Fetching Centaur chart ($CHART_REF)"
  rm -rf "$RUN_DIR/src"
  git clone --quiet --depth 1 --branch "$CHART_REF" "$CHART_REPO" "$RUN_DIR/src"
  CHART_DIR="$RUN_DIR/src/contrib/chart"
}

# ---------------------------------------------------------------------------
# Values: upstream GHCR images, env-backed secrets (no 1Password needed),
# bundled Postgres, HTTPS ingress for Slack and the Console.
# ---------------------------------------------------------------------------
write_values() {
  local scheme="http" img="$IMAGE_REGISTRY" engine="$DEFAULT_HARNESS"
  [[ "$engine" == "claude" ]] && engine="claudecode"
  [[ -n "$TLS_EMAIL" ]] && scheme="https"

  image() { printf '{ repository: %s/%s, tag: "%s", pullPolicy: IfNotPresent }' "$img" "$1" "$IMAGE_TAG"; }

  ingress_block() { # $1 indent, $2 host, $3 tls secret name
    local i="$1"
    printf '%senabled: true\n' "$i"
    printf '%sclassName: "%s"\n' "$i" "$INGRESS_CLASS"
    printf '%shost: "%s"\n' "$i" "$2"
    if [[ -n "$TLS_EMAIL" ]]; then
      printf '%sannotations:\n%s  cert-manager.io/cluster-issuer: cdeploy-letsencrypt\n' "$i" "$i"
      printf '%stls:\n%s  - secretName: %s\n%s    hosts: ["%s"]\n' "$i" "$i" "$3" "$i" "$2"
    else
      printf '%sannotations: {}\n%stls: []\n' "$i" "$i"
    fi
  }

  {
    cat <<EOF
# Generated by the Centaur Deploy installer $CDEPLOY_VERSION. Re-running the installer
# regenerates this file; put your own overrides in values.local.yaml.
secretManager:
  existingSecretName: centaur-infra-env
  envPrefix: ""

# Credentials come from the centaur-infra-env Secret; no 1Password required.
ironProxy:
  secretSource: env
  image: $(image centaur-iron-proxy)

toolServer:
  enabled: true
  repo: paradigmxyz/centaur
  ref: "$CHART_REF"

sandbox:
  image: $(image centaur-agent)
  harnessEngine: $engine
  codexAuthMode: api_key
  claudeCodeAuthMode: api_key

apiRs:
  image: $(image centaur-api-rs)
companyContext:
  image: $(image centaur-company-context)
proxySync:
  image: $(image centaur-proxy-sync)
codemode:
  image: $(image centaur-codemode)
tokenBroker:
  image: $(image centaur-token-broker)
brain:
  image: $(image centaur-brain)
chartRenderer:
  image: $(image centaur-chart-renderer)
slackbotv2:
  image: $(image centaur-slackbotv2)

postgres:
  enabled: true

console:
  publicUrl: "$scheme://$CONSOLE_DOMAIN"
  ingress:
EOF
    ingress_block "    " "$CONSOLE_DOMAIN" cdeploy-console-tls
    echo
    echo "ingress:"
    ingress_block "  " "$DOMAIN" cdeploy-slack-tls
  } >"$RUN_DIR/values.yaml"
  touch "$RUN_DIR/values.local.yaml"
  log "Wrote $RUN_DIR/values.yaml"
}

# ---------------------------------------------------------------------------
# Secrets: generated once and kept across re-runs.
# ---------------------------------------------------------------------------
secret_get() {
  kubectl -n "$NAMESPACE" get secret centaur-infra-env -o "jsonpath={.data.$1}" 2>/dev/null \
    | openssl base64 -d -A 2>/dev/null || true
}

write_infra_secret() {
  local pg_pass db_host
  db_host="${RELEASE}-centaur-postgres"
  pg_pass="$(secret_get POSTGRES_PASSWORD)"; pg_pass="${pg_pass:-$(rand_hex)}"

  keep() { local v; v="$(secret_get "$1")"; printf '%s' "${v:-$2}"; }

  local args=(
    -n "$NAMESPACE" create secret generic centaur-infra-env --dry-run=client -o yaml
    --from-literal=POSTGRES_PASSWORD="$pg_pass"
    --from-literal=DATABASE_URL="postgresql://tempo:${pg_pass}@${db_host}:5432/ai_v2"
    --from-literal=IRON_CONTROL_DATABASE_URL="postgresql://tempo:${pg_pass}@${db_host}:5432"
    --from-literal=IRON_MANAGEMENT_API_KEY="$(keep IRON_MANAGEMENT_API_KEY "$(rand_hex)")"
    --from-literal=SLACK_BOT_TOKEN="${SLACK_BOT_TOKEN:-$(secret_get SLACK_BOT_TOKEN)}"
    --from-literal=SLACK_SIGNING_SECRET="${SLACK_SIGNING_SECRET:-$(secret_get SLACK_SIGNING_SECRET)}"
    --from-literal=SLACKBOT_API_KEY="$(keep SLACKBOT_API_KEY "$(rand_hex)")"
    --from-literal=CENTAUR_APIRS_ADMIN_API_KEY="$(keep CENTAUR_APIRS_ADMIN_API_KEY "$(rand_hex)")"
    --from-literal=IRON_CONTROL_INITIAL_USER_EMAIL="$(keep IRON_CONTROL_INITIAL_USER_EMAIL "$ADMIN_EMAIL")"
    --from-literal=IRON_CONTROL_INITIAL_USER_PASSWORD="$(keep IRON_CONTROL_INITIAL_USER_PASSWORD "$(rand_hex 16)")"
    --from-literal=IRON_CONTROL_AR_ENCRYPTION_PRIMARY_KEY="$(keep IRON_CONTROL_AR_ENCRYPTION_PRIMARY_KEY "$(rand_hex)")"
    --from-literal=IRON_CONTROL_AR_ENCRYPTION_KEY_DERIVATION_SALT="$(keep IRON_CONTROL_AR_ENCRYPTION_KEY_DERIVATION_SALT "$(rand_hex)")"
    --from-literal=IRON_CONTROL_SECRET_KEY_BASE="$(keep IRON_CONTROL_SECRET_KEY_BASE "$(rand_hex 64)")"
    --from-literal=CENTAUR_JWT_SIGNING_SECRET="$(keep CENTAUR_JWT_SIGNING_SECRET "$(rand_hex 64)")"
    --from-literal=CDEPLOY_LICENSE="$LICENSE"
  )
  local k
  for k in ANTHROPIC_API_KEY OPENAI_API_KEY GITHUB_TOKEN; do
    local v="${!k:-$(secret_get "$k")}"
    [[ -n "$v" ]] && args+=(--from-literal="$k=$v")
  done
  if [[ "$DRY_RUN" == "1" ]]; then
    log "dry-run: would apply Secret centaur-infra-env with keys:"
    printf '  %s\n' "${args[@]}" | sed -n 's/^  --from-literal=\([A-Z_]*\)=.*/  \1/p'
    return
  fi
  kubectl "${args[@]}" | kubectl apply -f - >/dev/null
  log "Secret centaur-infra-env applied"
}

write_ca_secrets() {
  if kubectl -n "$NAMESPACE" get secret centaur-firewall-ca >/dev/null 2>&1 \
    && kubectl -n "$NAMESPACE" get secret centaur-firewall-ca-key >/dev/null 2>&1; then
    return
  fi
  local tmp; tmp="$(mktemp -d)"
  openssl genrsa -out "$tmp/ca-key.pem" 4096 >/dev/null 2>&1
  openssl req -x509 -new -nodes -key "$tmp/ca-key.pem" -sha256 -days 3650 \
    -subj "/CN=centaur iron-proxy CA" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign" \
    -out "$tmp/ca-cert.pem" >/dev/null 2>&1
  kubectl -n "$NAMESPACE" create secret generic centaur-firewall-ca \
    --from-file=ca-cert.pem="$tmp/ca-cert.pem" >/dev/null
  kubectl -n "$NAMESPACE" create secret generic centaur-firewall-ca-key \
    --from-file=ca-cert.pem="$tmp/ca-cert.pem" --from-file=ca-key.pem="$tmp/ca-key.pem" >/dev/null
  rm -rf "$tmp"
  log "Generated iron-proxy CA"
}

install_cert_manager() {
  [[ -n "$TLS_EMAIL" ]] || return 0
  if ! kubectl get crd certificates.cert-manager.io >/dev/null 2>&1; then
    log "Installing cert-manager"
    helm repo add jetstack https://charts.jetstack.io >/dev/null
    helm repo update jetstack >/dev/null
    helm upgrade --install cert-manager jetstack/cert-manager \
      --namespace cert-manager --create-namespace --set crds.enabled=true --wait >/dev/null
  fi
  kubectl apply -f - >/dev/null <<EOF
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: cdeploy-letsencrypt
spec:
  acme:
    server: https://acme-v02.api.letsencrypt.org/directory
    email: $TLS_EMAIL
    privateKeySecretRef: { name: cdeploy-letsencrypt-account }
    solvers:
      - http01:
          ingress: {${INGRESS_CLASS:+ ingressClassName: $INGRESS_CLASS }}
EOF
}

write_heartbeat() {
  # Content-free: license key, domain, chart ref, and a ready flag. No messages,
  # prompts, user names, or tool data. Disable with --no-heartbeat.
  cat >"$RUN_DIR/heartbeat.yaml" <<EOF
apiVersion: batch/v1
kind: CronJob
metadata:
  name: cdeploy-heartbeat
  namespace: $NAMESPACE
  labels: { app.kubernetes.io/part-of: centaur-deploy }
spec:
  schedule: "17 3 * * *"
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 1
  failedJobsHistoryLimit: 1
  jobTemplate:
    spec:
      backoffLimit: 0
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: heartbeat
              image: curlimages/curl:8.11.1
              env:
                - name: CDEPLOY_LICENSE
                  valueFrom: { secretKeyRef: { name: centaur-infra-env, key: CDEPLOY_LICENSE } }
              command: ["/bin/sh", "-c"]
              args:
                - >-
                  ready=\$(curl -s -o /dev/null -w '%{http_code}' http://${RELEASE}-centaur-api-rs:8080/readyz);
                  curl -sS -m 20 -H 'content-type: application/json'
                  -d "{\"license\":\"\$CDEPLOY_LICENSE\",\"domain\":\"$DOMAIN\",\"chart_ref\":\"$CHART_REF\",\"installer_version\":\"$CDEPLOY_VERSION\",\"ready\":\$([ \"\$ready\" = 200 ] && echo true || echo false)}"
                  $CDEPLOY_API/api/license/heartbeat || true
EOF
}

build_chart_deps() {
  # The chart vendors agent-sandbox and optionally pulls 1Password Connect;
  # helm needs the repo registered even when that subchart stays disabled.
  helm repo add onepassword https://1password.github.io/connect-helm-charts >/dev/null 2>&1 || true
  helm dependency build "$CHART_DIR" >/dev/null || die "helm dependency build failed for $CHART_DIR"
}

main() {
  log "Centaur Deploy installer $CDEPLOY_VERSION -> $DOMAIN (namespace $NAMESPACE)"
  need openssl
  if [[ "$DRY_RUN" == "0" ]]; then
    activate_license
    [[ "$INSTALL_K3S" == "1" ]] && install_k3s
    need kubectl
    need helm
    kubectl version >/dev/null 2>&1 || die "kubectl cannot reach a cluster (set KUBECONFIG, or use --k3s on a fresh VM)"
  fi
  fetch_chart
  write_values
  write_heartbeat

  if [[ "$DRY_RUN" == "1" ]]; then
    write_infra_secret
    if command -v helm >/dev/null 2>&1; then
      build_chart_deps
      helm template "$RELEASE" "$CHART_DIR" --namespace "$NAMESPACE" \
        -f "$RUN_DIR/values.yaml" -f "$RUN_DIR/values.local.yaml" >"$RUN_DIR/rendered.yaml"
      log "Rendered $(grep -c '^kind:' "$RUN_DIR/rendered.yaml") Kubernetes objects to $RUN_DIR/rendered.yaml"
    fi
    log "dry-run complete; rendered files are in $RUN_DIR"
    return
  fi

  kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  write_infra_secret
  write_ca_secrets
  install_cert_manager

  log "Installing Centaur (this pulls images; first run takes 5-15 minutes)"
  build_chart_deps
  helm upgrade --install "$RELEASE" "$CHART_DIR" \
    --namespace "$NAMESPACE" \
    -f "$RUN_DIR/values.yaml" -f "$RUN_DIR/values.local.yaml" \
    --wait --timeout 20m

  if [[ "$HEARTBEAT" == "1" ]]; then
    kubectl apply -f "$RUN_DIR/heartbeat.yaml" >/dev/null
  fi

  log "Checking API health"
  kubectl -n "$NAMESPACE" exec "deploy/${RELEASE}-centaur-api-rs" -- \
    curl -fsS http://localhost:8080/readyz >/dev/null && log "api-rs ready"

  local scheme=http; [[ -n "$TLS_EMAIL" ]] && scheme=https
  cat <<EOF

  Centaur is running in your cluster.

  1. Point DNS for $DOMAIN and $CONSOLE_DOMAIN at your ingress / node IP:
       kubectl get svc -A | grep -i -E 'traefik|ingress'
  2. In your Slack app, set Event Subscriptions + Interactivity Request URL to:
       $scheme://$DOMAIN/api/webhooks/slack
  3. Console (permissions, tools, API keys): $scheme://$CONSOLE_DOMAIN
       user:     $(secret_get IRON_CONTROL_INITIAL_USER_EMAIL)
       password: kubectl -n $NAMESPACE get secret centaur-infra-env \\
                   -o jsonpath='{.data.IRON_CONTROL_INITIAL_USER_PASSWORD}' | base64 -d
  4. Invite the bot to a channel and say:  @Centaur reply with exactly PONG

  Config lives in $RUN_DIR (values.local.yaml is yours to edit).
  Support: https://github.com/imranye/centaur-deploy/issues   License: $LICENSE

EOF
}

main "$@"
