# Archived spike results (2026-10-30)

> Historical Sui/Tatum integration evidence from the earlier implementation.
> It does not verify the current Arc payment path or current Morse setup. See
> the [Arc port progress log](arc-port-progress.md) and [README](../README.md).

Environment: Node v26.12.1, pnpm 11.25.0, `@mysten/sui` 2.38.0, `@mysten-incubation/memwal` 0.1.11. Scripts: `scripts/spikes/memory.ts`, `scripts/spikes/tatum.ts`. Run with `pnpm tsx --env-file=.env <script>`. No secrets are printed.

## Tatum Sui gRPC (testnet): PASS
- Chosen transport: **native gRPC** via `@protobuf-ts/grpc-transport` `GrpcTransport` + `@grpc/grpc-js` (`host: sui-testnet-grpc.gateway.tatum.io:443`, `meta: {'x-api-key'}`), passed to `new SuiGrpcClient({network, transport})`.
- The default grpc-web transport FAILS against Tatum ("unexpected response content type: application/grpc"): Tatum serves native gRPC only.
- `StateService.GetBalance` via `client.core.getBalance`: PASS (~0.4-0.7 s).
- `LedgerService.ListTransactions` with an `affectedAddress` filter: PASS. It is a server stream; each frame carries ONE `transaction` plus `watermark`/`end`. After the self-send it returned 3 transactions including the executed digest.
- `SimulateTransaction` (dry-run of a 0.001 SUI self-send) via `client.core.simulateTransaction`: PASS, `success=true`.
- `ExecuteTransaction` via `client.core.signAndExecuteTransaction` (testnet self-send): PASS, digest `AVTQfSbFHqRXwUq5ZExH68e2ybK6Dnu8q7mA7F9aDntP`.
- Free plan rate limit is real: five calls in under a second returned HTTP 429. The client needs a limiter (>= ~400 ms spacing, retry with backoff, fail closed).

## Walrus Memory: PARTIAL
- Staging relayer `https://relayer-staging.memory.walrus.xyz` is DEAD: certificate mismatch (SEC_E_WRONG_PRINCIPAL) and, ignoring TLS, `404 Application not found` (the hostname CNAMEs to a removed Railway app). There is no working testnet Memory.
- Mainnet relayer `https://relayer.memory.walrus.xyz`: health OK (`write_ready: true`), and a READ-ONLY `recall` authenticated successfully with the delegate key and account ID in `.env` (`recall total=0`). So the account is usable on the mainnet relayer.
- NOT yet done: a Memory write + read-back round trip (needs a decision, see below). `rememberAndWait` returns `{blob_id, namespace, ...}`; `recall({query, limit, namespace})` is confirmed in the installed type definitions.

## Plan implications
- Tatum chain work (reads, dry-run, execute) can be developed on testnet; Memory must use the mainnet relayer, so writes are real mainnet memories.
- Native gRPC from Vercel serverless is UNTESTED; keep the Fly/Docker escape hatch.

## Update: Memory write round trip on the mainnet relayer: PASS
- `rememberAndWait` took ~25.7 s (blob_id `boiRl-wozKKKODrlbN2b3hPCM0RcHF6u7EZ3Mx_r22M`, namespace `spike`); `recall` took ~2.6 s and returned the memory (`total=1`, fields `blob_id,text,distance,created_at`, cosine `distance` ~0.30 for an exact-text query).
- No funds were needed from the owner wallet: writes are HTTP requests signed with the delegate key (headers `x-public-key`, `x-signature`, `x-timestamp`, `x-nonce`); the relayer pays storage.
- Implication: writes are slow. The UI must save a decision asynchronously (return a pending state, poll the job) and the demo must default to the baked replay.

## Integration test through the app (2026-10-30): PASS
Server: real Walrus Memory on the mainnet relayer, Tatum on testnet, sending enabled (`scripts/dev-testnet-send.mjs`).
- Baseline: empty memory, verdict `normal`.
- One memory saved through `/api/decide`, labelled `demo`: blob `eutRS0w3RLXgPFFuGHPK5BcsCzr_Vs7PDP7PUaLQV0k`, about 25 s, and recall found it on the next check.
- Same send flipped from `normal` to `reflection`. `/app` showed the banner, the quote, a working Walruscan link and the counterfactual.
- `/api/send` refused bad input (400), 0.2 SUI over the cap (400) and an unacknowledged send (409). An acknowledged 0.01 test SUI send executed through Tatum: digest `BB3vxaoX2AsfnoeDoHkddFZ6emrmTXi1XHDDubxXq1Po`.
- History then read it back: median 0.01 SUI, 1 prior send, recipient known, balance reduced.
- Bug found and fixed: stored ratios were frozen at save time, so a later 0.5 SUI send scored 0.70 against a 0.5 SUI denial while 0.01 SUI scored 1.00. Amounts are now compared on one baseline at check time.
- Not exercised: the Deny form and the Proceed button on `/app` against real Memory (each writes more memories). Those paths ran against the local backend only.

## Vercel deployment (2026-10-30): PASS
Production at https://said-no.vercel.app (Node 26 runtime, region bom1), env: `NETWORK=testnet`, `ALLOW_EXECUTE=false`, `ALLOW_WRITES=false`.
- **Native gRPC to Tatum works from Vercel serverless**: `/api/check` returned live balance, outgoing history and a dry-run (calls 17-97 ms) and recalled the stored Walrus memory. The Fly/Docker fallback is not needed.
- Public pages `/`, `/app`, `/lab`, `/docs` return 200; unknown paths 404.
- Saving and sending are refused on the public deployment (`/api/decide` and `/api/send` return the "off on this deployment" errors).
- Public `/api/check` took 4.7-5.6 s (calls are paced to stay under 3 rps, plus the Memory recall).
- KNOWN RISK: `/api/memories` and the matches inside `/api/check` expose the stored decisions, including typed reasons, to anyone. See the privacy note in the hackathon notes.

## Privacy fix (2026-10-30)
A public deployment now ignores and hides every memory labelled `real` (`publicView`, on in production unless `EXPOSE_PRIVATE=true`). `/api/memories` returns only non-real entries plus a count; `/api/check` and `/api/send` compute verdicts from non-real entries only, so no typed reason, recipient or blob id of a real memory can appear. Verified end to end against a local production build: with one real ("TOP-SECRET") and one demo decision saved, a stranger saw only the demo entry, the real count (1), and no secret text anywhere in either route.

## Rate limit and recorded run (2026-10-30)
- Per-visitor limits: check 10/min, send 5/min, decide 10/min, memories 20/min (HTTP 429 with `retry-after`). Verified on a local production build: 20 allowed, then 429. The counter is per server instance, so on serverless it is best-effort.
- `/app` now has a recorded run built from `fixtures/replay.json` (real data from the integration test). `runReplay` re-runs the real engine over it, and `tests/replay.test.ts` checks every recorded verdict and similarity, including the 0.70 seen live.

## 2026-10-30 Mainnet memory run (12 writes)

Written with `scripts/seed-mainnet.ts --label=real --write` through the mainnet relayer, signed by the delegate key. Recall returned 12/12, 0 unreadable.
Label `real` was chosen by the account owner. The reasons were drafted by the assistant as example decisions (not typed by the owner while deciding a live send); disclose this in the README and submission.

| id | blob id |
|---|---|
| mainnet-01 | ybIaw2ZXRsEHcJzWvBna-j3K7fsfcGoJL7uo0IBcf0Y |
| mainnet-02 | OxQbNb0UJ3v82LocWUumD7R9TYxt7L5x0dXQpV9-acI |
| mainnet-03 | HvvyYDikARil0S5U81hnYKAFvMzs1ntCRNnqiq9Wnyw |
| mainnet-04 | a42nGp1RgdLv5bSYX0rs_Uk0IZ48d0vgoVDH0kqczSA |
| mainnet-05 | CDidQc6C3sjZXXlur2UYScztwEYUxlZRNKo1YPsmG_E |
| mainnet-06 | orq4vy9PmWXemMcyKiVKpEWWvStfOQ9dEVObGbjVpBw |
| mainnet-07 | MbJSvApnqBAena960rT0uOUk5EysaEunKcW0dNAS4Yw |
| mainnet-08 | jDJMFl5P_v-ss4-D31qrW_kGt2xxpRbtDHdL1Kfcv94 |
| mainnet-09 | ktRPVNYOr4HcuoUWPSAF6uErNa-YKHvajyWTcBXyZCw |
| mainnet-10 | qZCafu7p7nMGTvpmeBBeHcBt6AxgiDL0Oz6WynDse7I |
| mainnet-11 | I9PI0ts-e3CVv2XV2FIGX2-DlpKefRkYSs5ZlWr_RYk |
| mainnet-12 | WokGBWkO1fQuz17MkscRPUOHbPLMhqifca1-IABhlas (delete of mainnet-04) |

## 2026-10-31 Wallet flow on the live site
- Visitors connect their own wallet. `/api/build` (re-checks, builds an unsigned transfer) → wallet signs → `/api/broadcast` (Tatum ExecuteTransaction). Live testnet run with a key standing in for the wallet: digest `ARM89U3zryGyfMXNUMkeNkZF12aE4m4Cy4aAPquN9yRf`.
- Per-wallet memory with signed sign-in. A live two-wallet test against real Walrus caught a namespace leak (explicit `decisions` namespace overrode the wallet's own); fixed in `88212a4`, then 9/9 isolation checks passed live. One test memory ("wallet A private reason") remains in the shared `decisions` namespace from that run.

## 2026-10-31 Mainnet audit
- Config: Tatum gRPC `sui-mainnet-grpc.gateway.tatum.io`, mainnet key used when the network is mainnet; Memory always on the mainnet relayer. No secrets tracked in git; `.env` ignored.
- Live site `/api/status`: network mainnet, memory walrus.
- Live mainnet `/api/check` with a public funded address (a stranger's, read-only, never signed): balance read correctly, dry run ok, calls 18-143 ms.
- Live mainnet `/api/build` (unsigned): returned a transaction. 5 SUI request refused by the 0.1 SUI cap. Garbage `/api/broadcast` refused by the node. Nothing was signed or broadcast.
- History on mainnet: `listOutgoing` parsed 20 plain transfers for a real sender. An address that only makes contract calls correctly shows none.
- Walrus: all 12 mainnet-01..12 blobs, plus the demo blob, answer 200 on the mainnet aggregator.
- NOT done: a mainnet send (needs the user's own wallet with real SUI).

## 2026-11-03 First real mainnet send
- Sent by the owner from `said-no.live/app` (toggle MAINNET): 0.0000001 SUI. Digest `2xVuyxj3L4YGVxKVbaVrfkwGJNrDww61GFtd7ondLDGy`.
- Read through Tatum mainnet gRPC: status success. Recipient `0xef4918…24e7` +100 MIST (exactly the amount). Sender `0xef8d4d…8f17` −1,088,199 MIST.
- Fee breakdown: computation 100,000 + storage 1,976,000 − storage rebate 987,901 ≈ 1,088,099 MIST (about 0.0011 SUI) plus the 100 MIST sent. The wallet's Activity screen shows the total debit, hence 0.0011.
- Finding: the sender address equals the address of the old server `DEMO_WALLET_KEY`, which is no longer used by the app but is still in the Vercel env. See HANDOFF P0 item 0.
