# Notifications

Dreamer tells you when a deployment goes live or fails. The bell in the top
bar always does. To hear about it elsewhere, open a project, go to
**Notifications** and add a channel:

| Channel | Where it goes | What you need |
|---|---|---|
| Slack | One Slack channel | An incoming webhook URL (`https://hooks.slack.com/services/…`) |
| Discord | One Discord channel | A webhook URL (`https://discord.com/api/webhooks/…`) |
| Webhook | Your own server | A public `https://` URL |

A project can have up to 20 channels. Dreamer doesn't send email.

- - **Slack:** add the Incoming Webhooks app to a channel and copy its webhook URL.
- - **Discord:** open **Channel settings → Integrations → Webhooks** and copy the webhook URL.

Nothing needs to be set on the server. Messages go out from `api-server`, so it needs outbound internet access, but it doesn't need a public address.

Each channel has its own switches for **Deployment goes live** and
**Deployment fails**. **Send test** sends a message right away and tells you
whether it arrived.

URLs are encrypted when they are saved, and only the host and the last four
characters are shown afterwards.

## What counts as an event

- `deployment.succeeded`: a build finished and is serving traffic. Promoting
  or rolling back to an earlier deployment doesn't send anything.
- `deployment.failed`: a deployment ended in an error. Stopping or cancelling
  one yourself doesn't send anything.
- `test`: you pressed **Send test**.

Each event is sent once per channel. If a channel is slow or down, the
deployment itself is never held up.

## Webhook requests

A webhook is a `POST` with a JSON body:

```json
{
  "id": "348c7e85-e16e-42f2-9456-d401be487800",
  "event": "deployment.failed",
  "createdAt": "2026-12-25T09:41:03.633Z",
  "project": {
    "id": "01512ab6-aca1-43ca-8b17-8b33a94e9ddd",
    "name": "Shop",
    "slug": "shop",
    "url": "http://localhost:3000/project/01512ab6-…"
  },
  "deployment": {
    "id": "9006e807-e529-4e88-b216-a3fd8f59f37e",
    "slug": "amber-fox-21",
    "environment": "production",
    "triggeredBy": "webhook",
    "branch": "main",
    "commit": { "hash": "a1b2c3d4…", "message": "Fix the header", "author": "Ada" },
    "url": null,
    "logsUrl": "http://localhost:3000/project/01512ab6-…/deployments/9006e807-…",
    "buildDurationMs": 41200,
    "failure": {
      "code": "BUILD_FAILED",
      "step": "build",
      "summary": "package.json has no \"build\" script."
    }
  }
}
```

`deployment` is `null` for a test, `failure` is `null` for a success, and
`url` is `null` for a failure. The log itself is never sent, because it can
hold secrets: `summary` is one sentence, and `logsUrl` leads to the rest. New
fields may be added, so ignore the ones you don't know.

Links to the dashboard start with `FRONTEND_URL` from `api-server/.env`, which is
`http://localhost:3000` by default. They open only where the dashboard does,
for example on a computer with the SSH tunnel running.

| Header | Value |
|---|---|
| `X-Dreamer-Event` | The event name |
| `X-Dreamer-Delivery` | An id that stays the same when this delivery is retried or redelivered |
| `X-Dreamer-Signature` | `t=<unix seconds>,v1=<signature>` |

## Verify a webhook

Anyone who learns your URL can post to it, so check the signature. It is an
HMAC-SHA256 of the timestamp, a dot and the **raw** request body, with your
signing secret as the key (all of it, including `whsec_`).

```js
import crypto from "node:crypto";
import express from "express";

const app = express();
const secret = process.env.DREAMER_WEBHOOK_SECRET;

function verify(header, rawBody) {
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!match) return false;
  const [, timestamp, signature] = match;

  // Refuse anything older than five minutes, so a captured request can't be replayed.
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

// express.raw keeps the exact bytes. Parsing first and re-serialising changes them.
app.post("/hooks/dreamer", express.raw({ type: "application/json" }), (req, res) => {
  if (!verify(req.get("X-Dreamer-Signature"), req.body)) return res.sendStatus(401);
  const { event, project } = JSON.parse(req.body);
  console.log(event, project.name);
  res.sendStatus(204);
});

app.listen(3000);
```

The signing secret is shown once, when you add the webhook. If you lose it,
choose **Rotate signing secret** in the channel's menu. The old one stops
working right away, and deliveries that are still being retried are signed
with the new one.

## Answers, retries and redelivery

Answer with any `2xx` status within 10 seconds, and do slow work afterwards.

- **`5xx`, `408`, `425`, `429`, a timeout or a connection error** is tried
  again: after 10 seconds, 1 minute, 5 minutes, 30 minutes and 2 hours, six
  tries in all. `Retry-After` is respected, up to an hour.
- **Any other status** fails at once, since the next answer would be the same.
  Redirects aren't followed: enter the final URL.

In rare cases (Dreamer restarting in the middle of a request) you may get the
same delivery twice. Keep the `X-Dreamer-Delivery` ids you've handled if that
matters to you.

The delivery log on the Notifications page shows every attempt with its
status, the start of the response and the error. **Redeliver** sends the same
content again with the same id. The log goes back 90 days.

## Which addresses are allowed

Webhook URLs must use `https://` and point to a public address. Private,
loopback, link-local and cloud metadata addresses are refused, both when you
save the URL and again on every connection.

`NOTIFICATIONS_ALLOW_PRIVATE_TARGETS=true` in `api-server/.env` lifts this, for
testing against a receiver on your own machine while you work on Dreamer. It is
ignored when `NODE_ENV` is `production`, which is what `install.sh` and
`dreamer-local` write, so a normal install can't send to a private address.
