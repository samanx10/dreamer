# CLI

`dreamer` deploys from your terminal: start a build, follow its logs, get the URL.

It needs Node 20.12 or newer and has no dependencies.

This is not `dreamer-local`, the launcher in `cli/` that starts and stops Dreamer itself (see [Local setup](../LOCAL-MODE.md)).

## Install

The CLI isn't on npm. Install it from the repository, on the computer you work on:

```bash
git clone https://github.com/samanx10/dreamer
npm install -g ./dreamer/dreamer-cli
dreamer --help
```

## Sign in

```bash
dreamer login --api-url http://localhost:8000
```

`--api-url` is the address of your instance's API. The API isn't public, so on a VPS open the [SSH tunnel](../SELF-HOSTING.md#reaching-the-dashboard-its-not-public) first and keep it open while you use the CLI. The address is saved with the sign-in, so later commands don't need the flag. `DREAMER_API_URL` does the same as the flag. There is no default address. Plain `http://` is accepted only for localhost and private network addresses.

It prints a code and opens Dreamer in your browser. Sign in if asked, type the code, choose what the CLI may do, and approve. The code works for 10 minutes. On a machine without a browser, add `--no-browser` and open the address on a computer that can reach the dashboard.

Only enter a code you just got from your own terminal. If someone sends you one, they are trying to sign in as you.

To use a token you already have, run `dreamer login --with-token --api-url http://localhost:8000` and paste it. It stays hidden.

`dreamer whoami` shows the account and permissions. `dreamer logout` forgets the token on this computer; revoke it in **Account → API tokens** to end it everywhere.

## Deploy

```bash
cd my-project
dreamer deploy
```

This builds **the newest commit of your production branch on GitHub**. Your local files aren't uploaded. If you have uncommitted changes, unpushed commits or another branch checked out, the CLI tells you and asks before it goes on. `--yes` skips the question.

The project is found from the repository's GitHub remote. If several projects use the same repository, choose one with `dreamer link`. That writes `.dreamer/project.json`, which is safe to commit. `--project <slug>` picks one for a single command.

`--no-wait` starts the deployment and returns without following it.

Build logs go to stderr and only the URL goes to stdout:

```bash
URL=$(dreamer deploy)
```

Ctrl+C stops following. The deployment itself continues.

## Logs

```bash
dreamer logs                 # the latest deployment
dreamer logs -f              # keep going until it finishes
dreamer logs quick-amber-fox # one you name
```

If the connection drops, `-f` reconnects and continues after the last line it printed.

These are build logs. What a running app prints is on the project's **Runtime logs** page.

## Environment variables

```bash
dreamer env pull                     # development variables into .env.local
dreamer env pull .env -e production
dreamer env pull --only DATABASE_URL,API_KEY
```

This needs the **Read secret values** permission, which is off unless you turn it on. The file is readable only by you. An existing file is never replaced without asking, or `--force`. The CLI warns you if git would commit it.

Dreamer reveals at most 30 secrets per project every 15 minutes.

## In CI

Create a token in **Account → API tokens**, store it as a secret, and set two variables. No sign-in is needed.

The job must be able to reach the API, which listens only on the machine Dreamer runs on. A GitHub-hosted runner can't. Use a self-hosted runner on that machine:

```yaml
- run: |
    git clone --depth 1 https://github.com/samanx10/dreamer "$RUNNER_TEMP/dreamer"
    node "$RUNNER_TEMP/dreamer/dreamer-cli/bin/dreamer.js" deploy --project my-project-a1b2c3
  env:
    DREAMER_TOKEN: ${{ secrets.DREAMER_TOKEN }}
    DREAMER_API_URL: http://localhost:8000
```

To deploy on every push you don't need CI: turn on [push-to-deploy](../SELF-HOSTING.md#optional-push-to-deploy-on-git-push).

## Exit codes and JSON

| Code | Meaning |
|---|---|
| 0 | It worked |
| 1 | It failed, including a failed build |
| 2 | The command was used wrongly |
| 3 | Not signed in, or the token lacks a permission |
| 130 | Stopped with Ctrl+C |

Add `--json` to any command for machine-readable output. `dreamer logs --json` prints one JSON object per line.
