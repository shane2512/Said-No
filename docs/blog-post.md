# Said-No: remembering what you refused

> Draft for review. This describes the current Arc port; confirm the deployed
> version before publishing. No live transaction or memory receipt is claimed.

![Said-No product poster](../brand/png/poster-16x9.png)

Most wallets remember the sends you approved. Said-No is built around the other
side of that decision: the transfers you chose not to make, and the reason you
gave at the time.

Said-No is a personal consent checkpoint for ERC-20 USDC transfers on Arc.
Before you sign, it checks transfer context, recalls your own saved decision
memories, and presents an explainable verdict and counterfactual. You decide
what to do next.

## One app, two separate paths

Arc handles the USDC payment path. The app reads Arc transfer facts and
simulates the proposed transfer before asking the user's EVM wallet to sign.
The Arc spending key stays in the browser wallet; the server does not receive
it.

Decision memory is separate. Morse and Walrus store wallet-bound decisions
through a server-only signer. Sui infrastructure is used by this memory path,
not as the payment network. The two paths have separate credentials and
network gates.

## A decision you can inspect

The verdict engine is deterministic rather than generative. Said-No presents
the factors behind a result so a user can review the reasoning before
approving or refusing. When a refusal is saved, its reason can inform a later
check for the same wallet.

The goal is not to take control away from the wallet owner. Said-No adds a
visible pause and personal context before signing; it does not custody funds
or make the final decision.

## What is and is not verified

The Arc port's implementation notes report no live Arc transfer or Morse
receipt verified during that work. Arc execution and live memory writes are
gated off by default. Published memory data is not end-to-end encrypted from
the server operator, and app-level deletion does not guarantee removal of
already published storage.

See the [README](../README.md) for setup, configuration and the latest
verification guidance.
