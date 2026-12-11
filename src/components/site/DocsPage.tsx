"use client";

import { Corners, Display } from "../landing/Display";
import Shell from "./Shell";

export default function DocsPage() {
  return (
    <Shell>
      <div className="row">
        <div className="panel" style={{ gridColumn: "span 2", height: "220rem" }}><Display text="DOCS" className="title" /></div>
        <div className="tcell">
          <div className="bullet" style={{ fontSize: "25rem", lineHeight: "34rem" }}>Dual-chain architecture</div>
          <div className="sub">Arc for USDC. Morse/Walrus for decisions.</div>
        </div>
        <div className="tile" style={{ width: "237rem", height: "220rem" }}><canvas data-tile="star2" aria-hidden /><Corners /></div>
      </div>
      <div className="row row-line">
        <article className="doc" style={{ gridColumn: "span 4" }}>
          <section>
            <h2>What it is</h2>
            <p>Said-No is a personal consent firewall for Arc Testnet USDC transfers. Before a transfer is signed, it evaluates the recipient, exact USDC amount, timing, history and the user's previous decisions.</p>
            <p>Arc is the payment chain. Morse/Walrus is the decision-memory chain. The Morse server signer is a separate Sui keypair; it is never the Arc wallet.</p>
          </section>
          <section>
            <h2>Architecture</h2>
            <pre>{`EVM wallet
  personal_sign -> app session
  Arc wallet -> ERC-20 USDC transfer

Arc Testnet 5042002
  viem public RPC
  6-decimal USDC contract
  balance, history, simulation, receipt

Morse/Walrus
  server-only Sui KeypairAdapter
  addEntryFromBytes + HttpAggregatorReadAdapter
  per-wallet namespace and request-ID idempotency`}</pre>
          </section>
          <section>
            <h2>Verdict flow</h2>
            <ol>
              <li>Connect an EVM wallet and confirm Arc Testnet.</li>
              <li>Enter an EVM recipient and USDC amount.</li>
              <li>Read Arc facts and recall Morse memories for that wallet.</li>
              <li>Receive a deterministic normal/reminder/reflection/hold verdict.</li>
              <li>Store a denial through Morse/Walrus or explicitly acknowledge a warning.</li>
              <li>Approved transfers are simulated, signed by the Arc wallet, broadcast, and polled for a receipt.</li>
            </ol>
            <p>A missing chain fact, unreadable memory, failed simulation or invalid payload fails closed.</p>
          </section>
          <section>
            <h2>API</h2>
            <table>
              <thead><tr><th>Route</th><th>Purpose</th></tr></thead>
              <tbody>
                <tr><td><code>GET /api/status</code></td><td>Arc and Morse execution state; no secrets.</td></tr>
                <tr><td><code>POST /api/session</code></td><td>Verify an EVM wallet personal-sign message and issue a session token.</td></tr>
                <tr><td><code>POST /api/check</code></td><td>Arc facts and deterministic consent verdict.</td></tr>
                <tr><td><code>POST /api/decide</code></td><td>Store or forget a per-wallet Morse/Walrus decision.</td></tr>
                <tr><td><code>POST /api/build</code></td><td>Recheck and gate an Arc USDC transfer.</td></tr>
                <tr><td><code>POST /api/broadcast</code></td><td>Return a receipt/Arc explorer link for a wallet-produced transaction hash.</td></tr>
                <tr><td><code>GET /api/memories</code></td><td>Read only the signed-in wallet's Morse memories.</td></tr>
                <tr><td><code>GET /api/jobs/:id</code></td><td>Resolve a Morse write receipt.</td></tr>
              </tbody>
            </table>
          </section>
          <section>
            <h2>Official configuration</h2>
            <ul>
              <li>Arc chain ID: <code>5042002</code></li>
              <li>Arc RPC: <a href="https://rpc.testnet.arc.io">https://rpc.testnet.arc.io</a></li>
              <li>Arc explorer: <a href="https://explorer.testnet.arc.io">https://explorer.testnet.arc.io</a></li>
              <li>USDC interface: <code>0x3600000000000000000000000000000000000000</code></li>
              <li>Morse SDK: <a href="https://docs.morsecms.xyz/quick-start-sdk.html">official quick start</a></li>
              <li>Morse CLI: <a href="https://docs.morsecms.xyz/quick-start-cli.html">official CLI setup</a></li>
            </ul>
          </section>
          <section>
            <h2>Limits</h2>
            <ul>
              <li>USDC ERC-20 uses 6 decimals; this is distinct from Arc native-gas precision.</li>
              <li>Morse/Walrus testnet data and object IDs can reset.</li>
              <li>The server never holds the Arc wallet spending key.</li>
              <li>The Morse private key is server-only and must never use a <code>NEXT_PUBLIC_</code> prefix.</li>
              <li>Live wallet transactions and live Morse writes require credentials/faucet availability.</li>
            </ul>
          </section>
        </article>
      </div>
    </Shell>
  );
}
