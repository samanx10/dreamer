# API Tokens

A token lets the CLI, a CI job or a script use Dreamer as you. It can do only what you allow when you create it.

Tokens work with your own instance only, at the address of its API: `http://localhost:8000` through the [SSH tunnel](../SELF-HOSTING.md#reaching-the-dashboard-its-not-public), or on the machine itself.

## Create a token

- **For your computer:** run `dreamer login`. It creates one after you approve it in the browser. See [CLI](./cli.md).
- **For CI and scripts:** open **Account → API tokens** and choose **Create token**.

The token is shown once. Dreamer stores only a hash of it, so nobody can look it up later. If you lose it, revoke it and create another.

## Permissions

| Scope | In the dashboard | Allows |
|---|---|---|
| `projects:read` | See projects | List projects and read their build settings |
| `deployments:read` | See deployments | Read deployments and build logs |
| `deployments:write` | Deploy | Start, stop, promote and roll back deployments |
| `env:read` | See variable names | List environment variables without their values |
| `env:reveal` | Read secret values | Read the values too. Every read is written to the audit log |

What each command needs:

| Command | Scopes |
|---|---|
| `dreamer deploy` | `projects:read`, `deployments:read`, `deployments:write` |
| `dreamer logs` | `projects:read`, `deployments:read` |
| `dreamer env pull` | `projects:read`, `env:read`, `env:reveal` |

Some things never work with a token, whatever its scopes: your account, password and sessions, the stored git token, managing tokens, and changing projects, domains or environment variables. Use the dashboard for those.

## Expiry and revoking

Choose 7 days, 30 days, 90 days, 1 year or **Never**. Revoking takes effect on the next request. You can have 20 active tokens.

Changing your password signs out your browsers but does **not** revoke tokens. If you think someone else got in, revoke them too.

## Keep it safe

- Put it in your CI's secret store, not in the repository.
- Pass it in the `DREAMER_TOKEN` environment variable or the `Authorization` header, never in a URL or on a command line.
- Use one token per place, so you can revoke one without breaking the others.
- Every token starts with `dr_`, which makes a leaked one easy to search for.
