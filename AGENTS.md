# Agent setup and local testing

## Project overview

- Arc is the USDC payment network. Testnet is the default; Mainnet uses real
  USDC and is separately gated.
- The connected EVM wallet signs transfers. The server must never receive the
  wallet's spending key.
- Morse/Walrus is a separate decision-memory path. It uses server-only
  credentials and the Sui infrastructure for memory storage, not for Arc
  payments.
- Read [README.md](README.md) for user-facing setup and [docs/HANDOFF.md](docs/HANDOFF.md)
  for current architecture and safety boundaries. Treat `docs/archive/` as
  historical, not as current setup instructions.

## Local setup

Use Node.js 20 or later and pnpm:

```bash
pnpm install
node scripts/dev-local.mjs
```

The local launcher starts Next.js on port `3200` by default and sets
`MEMORY_BACKEND=local`, so decision-memory writes stay in process and do not
go to Walrus. An optional first argument selects a different port.

Arc checks can still make **read-only requests to the configured Arc RPC**.
Keep all send and Morse write gates off for ordinary local testing. Use a
disposable wallet and never approve a real transfer as part of a routine test.

## Validation

Run the focused tests for the changed behavior, then the project checks as
appropriate:

```bash
pnpm test
pnpm typecheck
pnpm build
```

Do not treat passing local tests or a local UI walkthrough as proof that a live
Arc transaction or Morse/Walrus write succeeded. State clearly which checks
were run and whether any external integration was actually verified.

## Credentials and live operations

- Do not read, print, copy, or commit `.env` values. `.env` is ignored by Git;
  use `.env.example` to understand the available configuration.
- Never expose Morse signing or encryption keys to browser code, logs, API
  responses, or `NEXT_PUBLIC_` variables.
- Do not enable `ALLOW_ARC_EXECUTE`, `ALLOW_ARC_MAINNET_EXECUTE`,
  `ALLOW_WRITES`, or `ALLOW_MAINNET_WRITES` for routine local testing.
- Do not run `pnpm morse:setup`, publish to Walrus, make a live transfer,
  deploy, commit, or push unless the user explicitly asks for that action.
- If credentials or an external service are unavailable, use the local memory
  backend and report the limitation; never invent credentials or claim live
  verification.

## Change safety

- Inspect `git status` before editing and preserve existing user changes.
- Keep Arc payment behavior separate from Morse/Walrus memory behavior.
- Follow the repository's existing TypeScript, React, and test patterns. Avoid
  unrelated refactors and dependency changes.
