import type { NotificationPayload } from './notification.types';

/**
 * The same facts as Slack blocks and as a Discord embed. Everything that comes
 * from a repository (branch, commit message, author) is escaped, so a commit
 * called "<!channel>" or "@everyone" is text, not a ping.
 */

/** https://api.slack.com/reference/surfaces/formatting#escaping */
function slackEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function discordEscape(text: string): string {
  return text.replace(/([\\*_~`|>[\]()#-])/g, '\\$1');
}

export function headline(payload: NotificationPayload): string {
  switch (payload.event) {
    case 'deployment.succeeded':
      return `${payload.project.name} is live`;
    case 'deployment.failed':
      return `${payload.project.name} failed to deploy`;
    case 'test':
      return `Test message for ${payload.project.name}`;
  }
}

export const TEST_BODY = 'This channel works. Deployments of this project will show up here.';

export function formatBuildDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  return minutes === 0 ? `${total}s` : `${minutes}m ${String(total % 60).padStart(2, '0')}s`;
}

/** "main · a1b2c3d · Fix the header · Ada", each part passed through `escape`. */
function commitLine(deployment: NonNullable<NotificationPayload['deployment']>, escape: (s: string) => string): string {
  const { branch, commit, buildDurationMs } = deployment;
  return [
    branch,
    commit?.hash.slice(0, 7),
    commit?.message,
    commit?.author,
    buildDurationMs == null ? null : `built in ${formatBuildDuration(buildDurationMs)}`,
  ]
    .filter((part): part is string => Boolean(part))
    .map(escape)
    .join(' · ');
}

export function slackMessage(payload: NotificationPayload): object {
  const title = headline(payload);
  const { deployment } = payload;
  if (!deployment) {
    return { text: title, blocks: [section(`*${slackEscape(title)}*\n${TEST_BODY}`)] };
  }
  const detail = deployment.failure?.summary ?? deployment.url ?? '';
  const buttons = [
    ...(deployment.url ? [button('Open site', deployment.url)] : []),
    button(deployment.failure ? 'View logs' : 'View deployment', deployment.logsUrl),
  ];
  return {
    // Shown in the push notification and by screen readers; blocks replace it in the channel.
    text: slackEscape(detail ? `${title}: ${detail}` : title),
    unfurl_links: false,
    blocks: [
      section(`*${slackEscape(title)}*${detail ? `\n${slackEscape(detail)}` : ''}`),
      { type: 'context', elements: [{ type: 'mrkdwn', text: commitLine(deployment, slackEscape) }] },
      { type: 'actions', elements: buttons },
    ],
  };

  function section(text: string) {
    return { type: 'section', text: { type: 'mrkdwn', text } };
  }
  function button(text: string, url: string) {
    return { type: 'button', text: { type: 'plain_text', text }, url };
  }
}

const DISCORD_COLORS = { 'deployment.succeeded': 0x43b581, 'deployment.failed': 0xf04747, test: 0x858689 } as const;

export function discordMessage(payload: NotificationPayload): object {
  const { deployment } = payload;
  const description = deployment
    ? [
        deployment.failure ? discordEscape(deployment.failure.summary) : deployment.url,
        commitLine(deployment, discordEscape),
        `[${deployment.failure ? 'View logs' : 'View deployment'}](${deployment.logsUrl})`,
      ]
        .filter(Boolean)
        .join('\n')
    : TEST_BODY;
  return {
    username: 'Dreamer',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: discordEscape(headline(payload)).slice(0, 256),
        url: deployment?.logsUrl ?? payload.project.url,
        description,
        color: DISCORD_COLORS[payload.event],
        timestamp: payload.createdAt,
      },
    ],
  };
}
