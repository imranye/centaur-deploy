# Centaur Deploy (commercial distribution of Centaur)

Everything outside upstream Centaur lives here. That keeps `git merge upstream/main` conflict-free.

- [`BUSINESS.md`](BUSINESS.md): pricing model, unit economics, go-to-market, launch checklist
- [`installer/install.sh`](installer/install.sh): customer installer
- [`site/`](site/): storefront and licensing Worker

## Installer

```bash
# Preview what would be deployed, without touching a cluster:
CDEPLOY_STATE_DIR=/tmp/pd bash commercial/installer/install.sh \
  --license CDP-TEST-AAAA-BBBB-CCCC --domain agents.example.com --tls-email ops@example.com --dry-run
# -> /tmp/pd/centaur/{values.yaml,rendered.yaml,heartbeat.yaml}

# Real install on a fresh Linux VM (DNS for the domain and console.<domain> pointed at it):
export SLACK_BOT_TOKEN=xoxb-... SLACK_SIGNING_SECRET=... ANTHROPIC_API_KEY=sk-ant-...
bash commercial/installer/install.sh --license CDP-... --domain agents.acme.com --tls-email ops@acme.com --k3s
```

Overrides: `CDEPLOY_API`, `CDEPLOY_CHART_REPO`, `CDEPLOY_CHART_REF`, `CDEPLOY_IMAGE_REGISTRY`, `CDEPLOY_IMAGE_TAG`.
Customer-specific Helm overrides go in `~/.centaur-deploy/<release>/values.local.yaml`. Re-runs keep that file.

## Site

```bash
cd commercial/site
npm install
npm test               # 19 tests
npm run typecheck
npm run preview -- out # static click-through: out/index.html -> onboard-*.html
npm run dev            # local Worker (needs a local D1: wrangler d1 execute centaur-deploy --local --file schema.sql)
```

Routes: `/`, `POST /checkout`, `/onboard?session_id=`, `/onboard/:license`, `/api/slack-manifest`,
`POST /api/stripe/webhook`, `POST /api/license/activate`, `POST /api/license/heartbeat`,
`POST /api/managed/request`, `/install.sh`, `/healthz`.
