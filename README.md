<div align="center">

<img src="brand/logo-mark.svg" alt="Said-No mark" width="96" height="96">

# Said-No

**A personal consent firewall for Arc USDC. It checks a proposed transfer against your context and previous decisions, then lets your EVM wallet sign only after you review the result.**

[Live demo](https://said-no.live) · [Memory Lab](https://said-no.live/lab) · [Docs](https://said-no.live/docs) · [Blog post](docs/blog-post.md)

![Tests](https://img.shields.io/badge/tests-186%20passing-2ea44f) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6) ![Network](https://img.shields.io/badge/Arc-Testnet%20%2B%20gated%20Mainnet-4DA2FF) ![License](https://img.shields.io/badge/license-MIT-lightgrey)

</div>

<p align="center"><img src="brand/png/poster-16x9.png" alt="Said-No: remember what you refused" width="900"></p>

Said-No checks **Arc USDC transfers** and stores decision memories through
**Morse and Walrus**. Arc is the payment network; Sui infrastructure is used
only by the separate memory path.

---

## Contents

- [The problem](#the-problem)
- [The solution](#the-solution)
- [Features](#features)
- [How it works](#how-it-works)
- [User flow](#user-flow)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Walrus Memory writes on mainnet](#walrus-memory-writes-on-mainnet)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [API](#api)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Security and privacy](#security-and-privacy)
- [Honest limits](#honest-limits)
- [Roadmap](#roadmap)
- [License and acknowledgements](#license-and-acknowledgements)

---

## The problem

Wallets remember what you **approved**: contracts you allowed and addresses you
paid. They rarely remember what you **refused**, even though those refusals
often capture your judgment.

On-chain transfers are irreversible, and mistakes can repeat: a large amount
to a new recipient, a rushed transfer, or an address copied from a conversation
that felt wrong. Generic warnings do not know what *you* have already decided.

## The solution

Said-No is a consent checkpoint for Arc USDC transfers that brings your own
past decisions back into view.

1. **You say no, and say why.** Deny a proposed transfer and record your reason.
2. **It recognises the pattern.** Said-No compares the recipient, amount, time
   and transfer history with your previous decisions.
3. **It answers in your words.** A matching memory and an explainable verdict
   add context before you sign.
4. **You stay in control.** Review the result, deny the transfer, or approve it
   explicitly with your EVM wallet.

Arc supplies the payment facts. Morse and Walrus are used separately to store
and recall your decision memories.

## Features

| | |
|---|---|
| **Your reasons, recalled** | Decision memories are associated with your application wallet and can be recalled during a later check. |
| **Four friction levels** | `normal` → `reminder` → `reflection` → `hold`, chosen by a deterministic score. |
| **Counterfactual proof** | Each verdict shows how the result changes without the matching memory. |
| **Arc transfer facts** | Read USDC balance and transfer history, validate the token, and simulate a proposed transfer. |
| **Your own wallet** | Connect an EVM wallet. The server never receives its Arc spending key. |
| **Per-wallet memory** | Sign a message to unlock the memories in your own application-wallet namespace. |
| **Forget or override** | Review, delete or override decisions while remaining in control. |
| **Fails closed** | Missing chain facts or memory do not produce a quiet `normal` verdict. |
| **Memory Lab** | Inspect, add and forget decisions at `/lab`. |
| **Testnet and gated Mainnet** | Arc Mainnet uses real USDC and stays disabled unless separately enabled. |

## How it works

No model sits in the verdict loop. Each remembered decision is compared to the
proposed transfer using deterministic signals:

| Signal | Weight |
|---|---|
| Same recipient | 0.35 |
| Similar amount | 0.30 |
| Similar hour of day | 0.20 |
| Similar prior-interaction history | 0.15 |

The best match picks the level:

| Similarity | Level |
|---|---|
| below 0.40 | `normal` |
| 0.40 to 0.69 | `reminder` |
| 0.70 to 0.84 | `reflection` |
| a "never this address" memory, or two matching refusals at 0.85 or higher | `hold` |

Approvals count as evidence too: approving a kind of transfer more often than
you refused it reduces friction. The same inputs produce the same verdict.

Amounts are handled as integer USDC units using the token's **6 decimals**.
Arc's native gas precision is separate and is never used for ERC-20 amount
parsing.

## User flow

<p align="center"><img src="brand/png/user-flow.png" alt="User flow: connect, sign in, enter a transfer, gather evidence, review the verdict, deny or approve" width="900"></p>

1. **Connect** your EVM wallet.
2. **Sign in** with a message. It moves no funds; it unlocks your memories.
3. **Enter a transfer.** Choose Arc Testnet or Arc Mainnet, then enter a
   recipient and USDC amount. Nothing is sent yet.
4. **Gather evidence.** Arc provides transfer facts; Morse/Walrus recalls your
   past decisions.
5. **Review the verdict** and its reasoning and counterfactual.
6. **Deny** and optionally save why, or **approve** and let your wallet sign
   the transfer.

The next similar check can recall what you saved.

## Architecture

```
                         ┌──────────────────────────────┐
  Browser                │  Next.js 15 (App Router)     │
  ┌──────────────┐       │                              │
  │ EVM wallet   │ sign  │  /api/session   sign-in      │
  │ (your keys)  │◄─────►│  /api/check     verdict      │
  └──────┬───────┘       │  /api/decide    save memory  │
         │ approve       │  /api/build     send gate    │
         │               │  /api/broadcast receipt     │
         │               └───────┬──────────────┬───────┘
         │                       │              │
         │                 ┌─────▼─────┐   ┌────▼────────────┐
         │                 │ Arc RPC   │   │ Morse / Walrus  │
         │                 │ USDC      │   │ decision memory│
         │                 │ history   │   │ wallet namespace│
         │                 │ simulate  │   │ encrypted data  │
         │                 └───────────┘   └─────────────────┘
         │
         └── engine: transfer facts + memories → verdict + counterfactual
```

- The **engine** is deterministic TypeScript, so its verdicts are reproducible
  and tested.
- The **server never holds the Arc spending key.** Your connected EVM wallet
  signs the transfer.
- **Memory is wallet-bound** at the application layer; a request cannot read
  another wallet's memories.
- Sui gRPC, SUI gas and WAL storage belong to the separate Morse/Walrus memory
  infrastructure, not to Arc USDC execution.

## Tech stack

<p align="center"><img src="brand/png/tech-stack.png" alt="Tech stack: Arc, viem, Morse, Walrus, Next.js, React, TypeScript, GSAP, three.js, Vitest, Zod, Node.js, pnpm, Vercel, GitHub" width="900"></p>

| Layer | Technology |
|---|---|
| Payment and chain facts | **Arc** Testnet/Mainnet, USDC, viem |
| Memory | **Morse SDK** and Walrus; server-side Sui gRPC signer |
| Wallet | EVM wallet connected through viem |
| App | Next.js 15, React 19, TypeScript |
| Validation | Zod |
| Front-end motion | GSAP + ScrollTrigger, Lenis, three.js |
| Tests | Vitest |
| Tooling and hosting | pnpm, Node.js, Vercel, GitHub |

## Walrus Memory writes on mainnet

**Mainnet refusal storage is verified.** A refusal saved from Said-No on
December 13, 2026 was certified on Walrus Mainnet and matched to Morse entry
`0` in the `decisions` collection. The [Walrus receipt](https://walruscan.com/mainnet/blob/G3mWtxWJMQ39onRblaDIpOhI1GHlv7XZVXntsGDJ3S8)
identifies the stored blob.

An Arc Mainnet check returned a successful unsigned simulation. A live Arc
USDC transfer was outside that verification. Arc execution and Mainnet memory
writes have independent opt-in gates.

Testnet registration succeeded, but the tested blob remained uncertified.
The Testnet relay can resume an existing registration when a recovery directory
is configured. The app reports a pending save until certification and Morse
entry creation are confirmed.

For production, use the same Mainnet encryption key as the existing collection
and a server-side signer that holds its publisher cap. Set
`MORSE_MAINNET_ENABLED=true` and `ALLOW_MAINNET_WRITES=true` when you intend to
enable server-funded Mainnet memory writes. Configure a relay tip limit suitable
for your deployment and deploy the updated code after changing Production
environment variables. Keep `ALLOW_ARC_MAINNET_EXECUTE=false` for a memory-only
deployment.

## Getting started

**Prerequisites:** Node.js 20 or later, pnpm, an EVM wallet, and a Morse signer
and publication if you want to use live Walrus memory.

For AI agents setting up or testing the project locally, see
[AGENTS.md](AGENTS.md).

```bash
git clone https://github.com/shane2512/Said-No.git
cd Said-No
pnpm install
cp .env.example .env     # fill in only the integrations you need
pnpm dev                 # http://localhost:3000
```

**No keys yet?** Run it against an in-memory backend so nothing touches Walrus:

```bash
node scripts/dev-local.mjs
```

Other commands:

```bash
pnpm test
pnpm typecheck
pnpm build
```

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `ARC_RPC_URL` | no | Arc Testnet RPC. Defaults to the public endpoint. |
| `ARC_CHAIN_ID` | no | Must be `5042002` for Arc Testnet. |
| `ARC_USDC_ADDRESS` | no | Arc USDC interface; uses 6 decimals. |
| `ALLOW_ARC_EXECUTE` | no | Enables Arc Testnet sending. Defaults off. |
| `ARC_MAINNET_RPC_URL` | no | Arc Mainnet RPC. |
| `ARC_MAINNET_CHAIN_ID` | no | Must be `5042` for Arc Mainnet. |
| `ALLOW_ARC_MAINNET_EXECUTE` | no | Enables real-asset Mainnet sending. Defaults off. |
| `ALLOW_WRITES` | no | Enables production decision writes. Defaults off. |
| `ALLOW_MAINNET_WRITES` | no | Separately enables Mainnet memory writes. Defaults off. |
| `MORSE_NETWORK` | no | Morse network selection: `testnet` or `mainnet`. |
| `MORSE_PRIVATE_KEY` | for Testnet writes | Server-only Testnet Morse signer key. |
| `MORSE_PUBLICATION_ID` | for Testnet writes | Testnet Morse publication. |
| `MORSE_PUBLISHER_CAP_ID` | for Testnet writes | Testnet publication capability. |
| `MORSE_ENABLED` | no | Enables the Testnet Morse backend. Defaults off. |
| `MORSE_ENCRYPTION_KEY` | for Testnet writes | Independent 32-byte base64url encryption key. |
| `MORSE_MAINNET_PRIVATE_KEY` | for Mainnet writes by default | Server-only Mainnet Morse signer key. |
| `MORSE_MAINNET_USE_TESTNET_SIGNER` | no | Explicitly selects `MORSE_PRIVATE_KEY` as the Mainnet signer. Defaults off. |
| `MORSE_MAINNET_PUBLICATION_ID` | for Mainnet writes | Mainnet Morse publication. |
| `MORSE_MAINNET_PUBLISHER_CAP_ID` | for Mainnet writes | Mainnet publication capability. |
| `MORSE_MAINNET_ENABLED` | no | Enables the Mainnet Morse backend. Defaults off. |
| `MORSE_MAINNET_ENCRYPTION_KEY` | for Mainnet writes | Separate 32-byte base64url encryption key. |
| `MORSE_MAINNET_MAX_RELAY_TIP_MIST` | no | Per-upload Mainnet relay tip cap in MIST. Defaults to `100000`. |
| `MORSE_TESTNET_RECOVERY_DIR` | no | Persistent checkpoint directory for the single-server Testnet relay flow. The Testnet launcher supplies a local default. |
| `MORSE_TESTNET_USE_PUBLISHER` | no | Opts into Mysten's Testnet publisher instead of the relay. Defaults off. |
| `MORSE_TIMEOUT_MS` | no | Morse operation timeout. Defaults to `60000`. |
| `SESSION_SECRET` | production | HMAC secret for wallet sessions. |
| `MEMORY_BACKEND` | no | `local` keeps decisions in process instead of Walrus. |

Copy `.env.example` and fill only the integrations you need. Never prefix a
Morse key or encryption key with `NEXT_PUBLIC_`, commit it, log it or return it
in an API response. Never reuse the Testnet encryption key for Mainnet.
Testnet and Mainnet writes use their respective official Walrus upload relays.
The signer needs SUI for gas and any relay tip, plus WAL for storage.
Set `MORSE_TESTNET_USE_PUBLISHER=true` to use Mysten's official Testnet publisher
for blob certification. The Morse signer still pays Sui gas to create the entry.

## API

| Route | Purpose | Auth |
|---|---|---|
| `POST /api/session` | Trade a signed EVM sign-in message for a short-lived token | Wallet signature |
| `POST /api/check` | Transfer facts, verdict, matching memories and counterfactual | Optional token |
| `POST /api/decide` | Save a decision to the wallet's memory | Token |
| `GET /api/jobs/:id` | Memory receipt once a save lands; pending while it is processing | Token |
| `GET /api/memories` | Read the signed-in wallet's own decisions | Token |
| `POST /api/build` | Re-check the transfer and enforce the send gate | None (gated server-side) |
| `POST /api/broadcast` | Check the receipt for a hash produced by the connected Arc wallet | None (gated server-side) |
| `GET /api/status` | Report enabled network and integration status without secrets | None |

Routes are rate-limited. Full product details are at [`/docs`](https://said-no.live/docs).

## Project structure

```
src/
  lib/            engine, Arc/USDC, Morse memory, sessions, runtime, rate limit
  app/api/        route handlers (check, decide, build, broadcast, session, ...)
  app/            pages: landing, /app, /lab, /docs
  components/     landing (GSAP + three.js) and site (check, lab, docs, wallet)
tests/            Vitest, one file per module
scripts/          local development, Morse setup, brand build
fixtures/         recorded end-to-end examples
docs/             current handoff, implementation notes, blog post, archive
brand/            logos, posters, user flow, tech stack and brand board
```

## Testing

154 tests cover:

- exact USDC parsing, EVM addresses and Arc chain/token guards
- deterministic verdicts and counterfactuals
- Morse payload validation, encryption, per-wallet isolation and idempotency
- wallet sessions, send/write gates, rate limits and privacy
- timeout and failure behavior for external integrations

Run the checks with:

```bash
pnpm test
pnpm typecheck
pnpm build
```

## Security and privacy

- **No server-held spending key.** Your EVM wallet signs the Arc transfer.
- **Network gates are separate.** Arc Mainnet execution and Morse Mainnet
  writes default off and require explicit configuration.
- **Memory is encrypted before upload.** Testnet and Mainnet use separate
  AES-256-GCM keys. Back them up securely; losing a key makes those memories
  unreadable.
- **Not end-to-end encryption.** The server decrypts memories for authorized
  reads. Previously published plaintext records remain public, and app-level
  deletion does not guarantee their removal.
- **Fails closed.** Missing chain facts or memory do not produce a quiet
  `normal` verdict.
- **Sign-in tokens** are HMAC-signed, expire and are bound to one wallet and network.
- **Rate limiting** applies to API routes.
- **Secrets** stay server-side and are never printed by setup scripts.

## Honest limits

- Arc Mainnet uses real USDC. Keep sending disabled until you have deliberately
  configured and tested the required gates with a disposable wallet.
- Live Mainnet memory storage was verified from the local app. Production
  availability depends on its deployed build and environment configuration.
- Testnet data can reset. Mainnet memories use a separate publication and
  encryption key.
- Said-No adds context and friction. It cannot stop a determined user and is
  not financial advice.
- App-level memory deletion does not guarantee removal of data already
  published to Walrus.

## Roadmap

Ideas, not promises:

- Verify a live Arc Mainnet transfer with a dedicated wallet.
- Add safe export and import for a wallet's decision memories.
- Improve memory key rotation and migration guidance.

## License and acknowledgements

MIT. See [LICENSE](LICENSE).

For contribution guidelines, see [CONTRIBUTING.md](CONTRIBUTING.md).

Logos, posters and the brand board are in [`brand/`](brand/). Third-party logos
are trademarks of their owners and are shown only to identify the technologies
used.

Thanks to the Arc, Morse and Walrus teams and to Mysten Labs for the
infrastructure and SDKs used by this project.
