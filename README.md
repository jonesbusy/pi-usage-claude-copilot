# pi-usage-claude-copilot

A [pi](https://github.com/earendil-works/pi) extension that shows subscription usage for:

- **Claude Code** (`claude-cli`, `claude-bridge` providers): 5-hour and 7-day windows, extra usage.
- **GitHub Copilot** (`github-copilot` provider): monthly premium requests / AI credits.

## Features

- A compact status in pi's footer for the current model's provider, colored green/yellow/red (≥70%, ≥90%). Hidden for other providers.
  - Claude: `Claude 5h ▓░░░░ 7% 7d ▓░░░░ 14%`
  - Copilot: `Copilot █░░░░ 25%`
- `/usage` prints a report for both providers (plan, bars, reset times, inline errors).
- Results are cached for 60 seconds.

## Install

```sh
pi install git:github.com/jonesbusy/pi-usage-claude-copilot@v0.1.0
```

For development, install from a local checkout (loaded in place):

```sh
pi install ./pi-usage-claude-copilot
```

## Credentials

The extension stores no credentials.

- **Claude**: reads `~/.claude/.credentials.json` (written by Claude Code). The token is never refreshed; if it has expired, run Claude Code once to renew it.
- **Copilot**: reads pi's GitHub Copilot login from `~/.pi/agent/auth.json` (`/login` in pi).

## Caveats

Both usage endpoints (`api.anthropic.com/api/oauth/usage` and `api.github.com/copilot_internal/user`) are undocumented and may change. Errors are shown inline and never break pi.

## Development

```sh
npm ci
npm run check
```

## License

MIT
