// Builds the Slack app manifest a customer pastes (or one-click opens) to
// create *their own* Slack app pointed at *their own* Centaur deployment.
// Scopes mirror what services/slackbotv2 calls: chat, reactions, files, users,
// conversations (join/info/history), and assistant threads.

export interface ManifestOptions {
  domain: string;
  botName?: string;
}

export function buildSlackManifest({ domain, botName = "Centaur" }: ManifestOptions) {
  const url = `https://${domain}/api/webhooks/slack`;
  return {
    display_information: {
      name: botName,
      description: "Your team's shared AI agent, running on your own infrastructure.",
      background_color: "#1d1c1a",
    },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: botName.toLowerCase().replace(/[^a-z0-9._-]/g, "-"), always_online: true },
    },
    oauth_config: {
      scopes: {
        bot: [
          "app_mentions:read",
          "assistant:write",
          "channels:history",
          "channels:join",
          "channels:read",
          "chat:write",
          "files:read",
          "files:write",
          "groups:history",
          "groups:read",
          "im:history",
          "im:read",
          "im:write",
          "reactions:read",
          "reactions:write",
          "users:read",
        ],
      },
    },
    settings: {
      event_subscriptions: {
        request_url: url,
        bot_events: ["app_mention", "message.channels", "message.groups", "message.im"],
      },
      interactivity: { is_enabled: true, request_url: url },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
      token_rotation_enabled: false,
    },
  };
}

/** Slack's "Create New App -> From a manifest" deep link, pre-filled. */
export function slackCreateAppUrl(opts: ManifestOptions): string {
  return "https://api.slack.com/apps?new_app=1&manifest_json=" + encodeURIComponent(JSON.stringify(buildSlackManifest(opts)));
}
