# Said-No: Current Project Handoff

This handoff reflects the Arc port. The [README](../README.md) is the source of
truth for setup, configuration, the consent flow and current limitations.

## Product and architecture

Said-No is a personal consent checkpoint for ERC-20 USDC transfers:

- **Arc** is the payment network: Testnet chain ID `5042002` and Mainnet chain
  ID `5042`. ERC-20 USDC uses 6 decimals.
- **Morse/Walrus** is a separate decision-memory path. Sui gRPC, SUI gas and
  WAL storage belong to that infrastructure, not to USDC payment execution.
- The user's EVM wallet signs the Arc transfer. The server does not hold the
  Arc spending key.
- Morse uses separate server-only credentials. New memory payloads are
  encrypted before upload; this is not end-to-end encryption from the server
  operator.

The Arc execution and Morse write gates are independent. Morse uses separate
publications and encryption keys by network. Mainnet can explicitly use the
Testnet signer key if that same Sui address holds the Mainnet publisher cap.

## Live verification

- Mainnet memory was verified from the local app against Sui Mainnet and
  Walrus Mainnet. The saved refusal matched Morse entry `0` in `decisions`.
  [Walrus receipt](https://walruscan.com/mainnet/blob/G3mWtxWJMQ39onRblaDIpOhI1GHlv7XZVXntsGDJ3S8).
- Arc Mainnet returned a successful unsigned simulation. No live transfer was
  verified in this test.
- Testnet registered the tested blob, but the blob remained uncertified.
  Read-only committee checks observed signed confirmations covering 509–526
  of the 667 required shards. Testnet recovery can resume a saved registration
  on a single server with a persistent checkpoint directory.
- Production setup is documented in the README. Verify the deployed status
  and a receipt separately from the local Mainnet run.

## Local development and checks

```bash
pnpm install
cp .env.example .env
pnpm dev
```

For local development without live Morse writes:

```text
MEMORY_BACKEND=local
```

Run the checks before handing off changes:

```bash
pnpm test
pnpm typecheck
pnpm build
```

## Safety boundaries

- Arc execution and Morse writes are disabled by default; keep the gates off
  unless live operations are intentionally configured.
- Never expose Morse private keys or encryption keys to browser code, logs,
  committed files or API responses.
- Use a disposable wallet and obtain owner approval before any live transfer,
  Morse write, credential change or deployment operation.
- Do not claim a live Arc transfer, Morse publication or memory receipt unless
  it has been run and independently verified.

## Current documentation

- [README](../README.md): current product, setup, network configuration and
  verification guidance.
- [Arc port progress](arc-port-progress.md): implementation log; it records
  that live Arc transactions and Morse receipts were not verified during that
  port work.
- [Archived submission and spike records](archive/): historical Sui/Tatum
  evidence, not current product documentation.
