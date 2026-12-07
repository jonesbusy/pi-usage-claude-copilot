# AGENTS.md

Pi extension that shows subscription usage for Claude Code and GitHub Copilot.

## Rules

- Work on `main` unless asked otherwise. Do not push unless asked.
- Commit author: `Valentin Delaye <jonesbusy@users.noreply.github.com>` only.
- Never commit credentials. Fixtures in `test/fixtures/` must be redacted; `gitleaks` runs as a pre-commit hook and in CI.
- Claude credentials are read-only: never refresh or write `~/.claude/.credentials.json`.
- Copilot reuses pi's login in `~/.pi/agent/auth.json`; never store new credentials.
- Both usage endpoints are undocumented. Parse defensively and fail with a short inline message; never throw into pi.

## Layout

- `src/index.ts`: pi wiring (`/usage` command, footer status, events).
- `src/core.ts`: pure logic (model → provider, response → rows, formatting).
- `src/claude.ts`, `src/copilot.ts`: credential reading and HTTP fetch.
- `src/cache.ts`: per-provider TTL cache.
- `test/`: `node:test` tests run on Node's native TypeScript support.

## Validation

```sh
npm ci
npm run check   # tsc --noEmit + node --test
```

Host packages (`@earendil-works/*`) are `peerDependencies`; keep them pinned in `devDependencies` for type checking only.
Imports between source files use explicit `.ts` extensions (pi and Node load TypeScript directly, no build step).

## Pull requests

Use the repository pull request template.
