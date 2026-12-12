# Said-No

Said-No is a personal consent firewall for USDC transfers on **Arc Testnet**,
with separately gated **Arc Mainnet** support.
Before an ERC-20 USDC transfer is signed, the app evaluates the recipient,
amount, timing, history, and the user's previous decisions. Refusals are stored
through **Morse** on Walrus; approvals are signed and broadcast by the user's
EVM wallet.

This is a dual-chain application:

- **Arc Testnet (chain 5042002)** is the payment chain.
- **Morse/Walrus** stores decision memories through a separate server-side Morse signer.
- The browser wallet never gives its Arc private key to the server.

## Product visuals

The diagrams use the original Said-No brand layout and 2x render quality. Arc
handles USDC execution; Sui infrastructure is used only by the separate
Morse/Walrus memory path.

![Said-No product poster: Arc USDC consent checkpoint with separate Morse/Walrus decision memory](brand/png/poster-16x9.png)

![Said-No user flow: connect an EVM wallet, review transfer context, then deny or approve](brand/png/user-flow.png)

![Said-No technology stack: Arc payment path and separate Morse/Walrus memory path](brand/png/tech-stack.png)

## Official links

- [Arc Testnet RPC](https://rpc.testnet.arc.io)
- [Arc Testnet Explorer](https://explorer.testnet.arc.io)
- [Arc Testnet Faucet](https://faucet.circle.com)
- [USDC contract/interface](https://explorer.testnet.arc.io/address/0x3600000000000000000000000000000000000000)
- [Morse SDK quick start](https://docs.morsecms.xyz/quick-start-sdk.html)
- [Morse CLI quick start](https://docs.morsecms.xyz/quick-start-cli.html)

Arc native gas uses USDC, but the ERC-20 USDC interface at
`0x3600000000000000000000000000000000000000` uses **6 decimals**. Native gas
precision and ERC-20 amount precision are never mixed. Amount parsing uses
integer arithmetic only.

## Run locally

```bash
pnpm install
cp .env.example .env
pnpm dev
```

To keep the app local and avoid live Morse writes:

```bash
MEMORY_BACKEND=local pnpm dev
```

Or use the existing local development script:

```bash
node scripts/dev-local.mjs
```

## Configuration

Copy `.env.example` and fill only the integrations you need. Empty values and
feature gates keep live writes and Arc execution disabled.

```text
ARC_RPC_URL=https://rpc.testnet.arc.io
ARC_CHAIN_ID=5042002
ARC_USDC_ADDRESS=0x3600000000000000000000000000000000000000
ARC_EXPLORER_URL=https://explorer.testnet.arc.io
ALLOW_ARC_EXECUTE=false
ARC_MAINNET_RPC_URL=https://rpc.mainnet.arc.io
ARC_MAINNET_CHAIN_ID=5042
ARC_MAINNET_EXPLORER_URL=https://explorer.arc.io
ALLOW_ARC_MAINNET_EXECUTE=false
ALLOW_MAINNET_WRITES=false

MORSE_NETWORK=testnet
MORSE_PRIVATE_KEY=
MORSE_PUBLICATION_ID=
MORSE_PUBLISHER_CAP_ID=
MORSE_COLLECTION_NAME=decisions
MORSE_ENABLED=false
MORSE_MAINNET_PRIVATE_KEY=
MORSE_MAINNET_PUBLICATION_ID=
MORSE_MAINNET_PUBLISHER_CAP_ID=
MORSE_MAINNET_COLLECTION_NAME=decisions
MORSE_MAINNET_ENABLED=false
MORSE_TIMEOUT_MS=60000
```

The app's network selector is shared across Check and Memory Lab. Mainnet uses
real USDC; its sending and memory-write gates are separate and default off.
Mainnet memories also require their own Morse publication and server-only
credentials. They never fall back to Testnet memories. Never add a
`NEXT_PUBLIC_` prefix to a Morse key, commit it, log it, or return it in an API
response.

New Morse decision payloads are encrypted with AES-256-GCM before upload, using
separate server-only keys for Testnet and Mainnet. Back up these keys securely:
losing a key makes its memories unreadable. Previously published plaintext
payloads remain public, and app-level deletion does not guarantee their removal.
Set `MORSE_ENCRYPTION_KEY` and `MORSE_MAINNET_ENCRYPTION_KEY` to independent
random 32-byte base64url values before enabling the corresponding Morse backend.
The server decrypts records for signed-in memory reads; this is encryption from
public readers, not end-to-end encryption from the server operator.

## Morse publication setup

1. Fund a dedicated Morse signer with the required SUI gas token and WAL storage token on the chosen Morse network.
2. Set the Testnet `MORSE_PRIVATE_KEY`, or for Mainnet set `MORSE_MAINNET_PRIVATE_KEY`; select the matching `MORSE_NETWORK`.
3. Run `pnpm morse:setup`.
4. Copy the printed network-prefixed publication and publisher-cap IDs into `.env`.
5. Enable only the matching memory backend (`MORSE_ENABLED` or `MORSE_MAINNET_ENABLED`). Mainnet writes additionally require `ALLOW_MAINNET_WRITES=true`.

The setup script creates a publication and collection when publication IDs are
missing. Existing publications are checked for the configured collection.
Morse/Walrus testnet data can reset.

## Consent flow

1. Connect an EVM wallet.
2. Select Arc Testnet or Arc Mainnet. Mainnet uses real USDC and remains gated unless explicitly enabled.
3. Enter an EVM recipient and decimal USDC amount.
4. Read Arc facts and recall Morse memories for the application wallet.
5. See a deterministic verdict and counterfactual.
6. Deny with a reason, storing the decision through Morse/Walrus.
7. Approve explicitly and let the EVM wallet sign the USDC transfer.
8. Poll and display the Arc transaction receipt and explorer URL.

## Memory isolation

Morse entries include an application wallet address. Application-level
authorization requires that address match the signed-in wallet namespace.
The repository rejects reads or writes for another wallet, and the live
Morse signer remains project-controlled rather than wallet-controlled.

## Test and build

```bash
pnpm test
pnpm typecheck
pnpm build
```

Tests cover exact USDC parsing, EVM addresses, Arc chain/token guards,
deterministic verdicts, Morse payload validation, per-wallet isolation,
idempotency, timeout/failure behavior, wallet sessions, rate limits, and
privacy.

## Live verification

Live integration should be performed only with a faucet-funded disposable
Arc wallet and a funded separate Morse signer (SUI for gas, WAL for storage).

1. Get Arc Testnet USDC from the [Circle faucet](https://faucet.circle.com).
2. Fund the Morse signer with SUI and WAL.
3. Create/configure the Morse publication and collection.
4. Deny a test transfer and read the Morse entry/Walrus blob.
5. Approve a very small USDC transfer to a disposable recipient.
6. Verify the transaction hash on the official Arc explorer.

No live hash, entry ID, blob ID, or deployment URL is claimed without
credentials and verified public evidence.
