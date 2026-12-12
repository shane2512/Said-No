# Arc + Morse/Walrus port progress

> Implementation log, not a live-service verification record. Current
> configuration and safety boundaries are documented in the [README](../README.md).

## Baseline and Phase 1

Inspected the existing README, package scripts, environment template, app/API
routes, tests, and Sui/Walrus integration modules before editing.

Baseline on the cloned repository:

- `pnpm test`: passed, 17 test files and 109 tests.
- `pnpm typecheck`: passed.
- `pnpm build`: passed on a sequential rerun. The first concurrent run hit a
  Windows `EPERM` while pnpm linked dependencies; the rerun compiled and built
  successfully. Next.js could not reach `fonts.googleapis.com`, but this did
  not prevent the build.
- Dependencies were not initially installed; pnpm installed the lockfile
  dependencies during the baseline checks.

The deterministic verdict engine in `src/lib/engine.ts` already consumes
generic features and decisions and has no chain SDK dependency. Transaction
construction lives in the Sui adapter, while the shared service previously
imported chain facts and contracts from a Tatum-named module. Phase 1 moves the
facts implementation and shared contracts to chain-neutral modules, leaving a
compatibility re-export for existing imports. Verdict weights and payment
behavior are unchanged.

## Remaining work

### Phase 2: Arc/EVM adapter

Implemented a typed Arc Testnet config, EIP-55 address normalization, strict
integer-only 6-decimal USDC parsing/formatting, ERC-20 decimals and balance
reads, transfer simulation, wallet chain switching/addition, browser-wallet
signing and broadcast, receipt retrieval/polling, and explorer URL creation.
The adapter verifies the RPC/wallet chain ID and USDC decimals, pins the token
interface to the configured Arc Testnet address, and leaves Arc execution
disabled unless `ALLOW_ARC_EXECUTE=true`. Native gas-token precision is kept
separate from ERC-20 USDC decimals.

Focused tests cover the Arc chain/token guards, addresses, exact amounts, and
default execution-off behavior. No live RPC, wallet, or transfer verification
has been performed.

### Remaining work

### Phase 3: Morse/Walrus repository

Installed the official `@arcadiasystems/morse-sdk` 0.11.0 and added a
server-only Morse repository. The live adapter uses `SuiGrpcClient`,
`KeypairAdapter`, `RpcPublicationReader`, `DefaultWalrusWriteAdapter`,
`HttpAggregatorReadAdapter`, `createPublication`, `createCollection`, and
`addEntryFromBytes`. It keeps the Sui signer separate from the Arc/EVM wallet,
validates strict JSON payloads, namespaces reads and writes by application
wallet address, applies explicit timeouts, and rejects live write failures
without echoing credentials.

Added a fake repository and 11 focused tests for payload validation,
per-wallet isolation, idempotent request IDs, outage/failure behavior,
timeouts, and secret leakage.

Live setup:

```bash
pnpm morse:setup
```

Set `MORSE_PRIVATE_KEY`, `MORSE_NETWORK`, and optionally publication/collection
values before running it. `MORSE_PRIVATE_KEY` is server-only and must never use
a `NEXT_PUBLIC_` prefix. Morse live writes remain disabled until
`MORSE_ENABLED=true` and the publication/cap values are configured.

No live Morse publication, collection, entry, or blob has been claimed.

### Remaining work

### Phase 4: consent flow and API

Updated wallet authentication from Sui personal-message verification to EVM
`personal_sign` verification through viem. `/api/check` and `/api/build` now
validate 40-character Arc/EVM addresses and exact USDC decimal-string amounts.
The `/app` check action now displays USDC/Arc wording and connects an EVM wallet
for signing. Approved transfers are prepared by the server, simulated and
signed/broadcast by the browser wallet, then polled for a receipt; the server
never holds the Arc spending key.

No live Arc transaction or Morse receipt has been created.

### Phase 5: UI and documentation

Updated `/app`, `/lab`, landing copy, and docs to describe Arc Testnet USDC
transfers and Morse/Walrus memories instead of Sui/Tatum payment behavior.
Visible integration evidence now identifies Arc chain 5042002, the 6-decimal
USDC interface, the Arc explorer/RPC, Morse entry setup, and Walrus reset
limitations. The README and `.env.example` now define the dual-chain setup and
server-only Morse key. Historical replay fixtures are labelled as not live.
