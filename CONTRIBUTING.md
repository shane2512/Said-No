# Contributing

Thanks for helping improve Said-No. Small, focused changes with clear
verification notes are easiest to review.

## Before you start

- For significant changes, open an issue or discussion first so the intended
  behavior can be agreed on.
- Read [AGENTS.md](AGENTS.md) for safe local setup and
  [docs/HANDOFF.md](docs/HANDOFF.md) for the current architecture and
  verification boundaries.
- Check `git status` before editing and preserve any existing local changes.

## Development setup

Use Node.js 20 or later and pnpm:

```bash
pnpm install
node scripts/dev-local.mjs
```

The local launcher uses in-process memory and starts the app on port `3200` by
default. Arc checks may still make read-only requests to the configured Arc
RPC. Do not enable sending or live Morse writes for ordinary development.

## Making changes

- Keep changes focused and follow the existing TypeScript, React, and test
  patterns. The project uses strict TypeScript.
- Keep Arc USDC payment logic separate from Morse/Walrus decision-memory
  logic. The EVM wallet signs transfers; the server must not hold its
  spending key.
- Add or update focused tests for behavior changes.
- Update the README or relevant documentation when setup, configuration,
  user-visible behavior, or limitations change.
- Avoid adding dependencies unless they are needed for the change.

## Validate your work

Run the relevant tests and checks before opening a pull request:

```bash
pnpm test
pnpm typecheck
pnpm build
```

In the pull request, list the commands you ran and their results. For UI
changes, include screenshots when useful. Clearly distinguish local test
results from live Arc or Morse/Walrus verification.

## Security and external services

- Never commit `.env`, credentials, private keys, or encryption keys. Do not
  expose server-only values through `NEXT_PUBLIC_` variables, client code,
  logs, or API responses.
- Use `.env.example` for configuration names; do not copy real values into
  issues, pull requests, screenshots, or tests.
- Do not run `pnpm morse:setup`, publish to Walrus, make a live transfer, or
  deploy without explicit authorization.
- Mainnet uses real USDC and must remain disabled unless a task explicitly
  requires and authorizes a live operation.
- Report security concerns privately to the repository maintainer rather
  than publishing exploit details in an issue.

## Commits and pull requests

Use concise Conventional Commit-style subjects consistent with the repository,
for example:

```text
feat: add transfer context
fix: reject invalid USDC amounts
docs: clarify local setup
test: cover Morse timeout behavior
```

Keep pull requests focused. Include:

- what changed and why
- tests and other validation performed
- any configuration or documentation updates
- known limitations or external checks that were not performed
