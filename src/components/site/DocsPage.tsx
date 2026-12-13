"use client";

import { Corners, Display } from "../landing/Display";
import Shell from "./Shell";

export default function DocsPage() {
  return (
    <Shell>
      <div className="row">
        <div className="panel" style={{ gridColumn: "span 2", height: "220rem" }}><Display text="DOCS" className="title" /></div>
        <div className="tcell">
          <div className="bullet" style={{ fontSize: "25rem", lineHeight: "34rem" }}>Arc networks, one memory layer</div>
          <div className="sub">Select Testnet or Mainnet. Morse/Walrus stores decisions.</div>
        </div>
        <div className="tile" style={{ width: "237rem", height: "220rem" }}><canvas data-tile="star2" aria-hidden /><Corners /></div>
      </div>
      <div className="row row-line">
        <article className="doc" style={{ gridColumn: "span 4" }}>
          <section>
            <h2>What it is</h2>
            <p>Said-No is a personal consent firewall for Arc USDC transfers. Select Arc Testnet or Arc Mainnet from the shared network control. Mainnet transfers use real USDC and require a separate deployment opt-in. Before a transfer is signed, the app evaluates the recipient, exact amount, timing, history and the user's previous decisions.</p>
            <p>Arc is the payment chain. Morse/Walrus is the decision-memory layer. The Morse server signer is separate from the user's Arc wallet.</p>
          </section>
          <section>
            <h2>Network status</h2>
            <p><strong>Mainnet memory verified.</strong> Said-No saved a refusal, Walrus certified the blob, and Morse created entry <code>0</code> in the <code>decisions</code> collection. <a href="https://walruscan.com/mainnet/blob/G3mWtxWJMQ39onRblaDIpOhI1GHlv7XZVXntsGDJ3S8">View the Walrus receipt</a>.</p>
            <p>An Arc Mainnet check successfully simulated a transfer without signing or broadcasting it. Memory writes and live Arc execution are enabled independently by each deployment.</p>
            <p>The tested Testnet blob registered but did not reach certification quorum. With Testnet relay recovery configured, a pending save can resume using the same registration.</p>
          </section>
          <section>
            <h2>Architecture</h2>
            <pre>{`EVM wallet
  personal_sign -> app session
  Arc wallet -> ERC-20 USDC transfer

Arc Testnet 5042002 | Arc Mainnet 5042
  viem public RPC
  6-decimal USDC contract
  balance, history, simulation, receipt

Morse/Walrus
  server-only Morse SDK signer
  encrypted blob -> Walrus certification -> Morse entry
  per-wallet namespace and request-ID idempotency`}</pre>
          </section>
          <section>
            <h2>Verdict flow</h2>
            <ol>
              <li>Connect an EVM wallet and select Arc Testnet or Mainnet.</li>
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
                <tr><td><code>GET /api/status?network=mainnet</code></td><td>Selected network, memory backend, write gate and Arc execution gate.</td></tr>
                <tr><td><code>POST /api/session</code></td><td>Verify an EVM wallet personal-sign message and issue a session token.</td></tr>
                <tr><td><code>POST /api/check</code></td><td>Arc facts and deterministic consent verdict for the supplied network.</td></tr>
                <tr><td><code>POST /api/decide</code></td><td>Save a decision or forget a memory for the signed-in wallet and selected network. A pending save has no confirmed blob receipt.</td></tr>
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
              <li>Arc Testnet uses chain ID <code>5042002</code>. <a href="https://rpc.testnet.arc.io">RPC</a> · <a href="https://explorer.testnet.arc.io">Explorer</a></li>
              <li>Arc Mainnet uses chain ID <code>5042</code>. <a href="https://rpc.mainnet.arc.io">RPC</a> · <a href="https://explorer.arc.io">Explorer</a></li>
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
              <li>Mainnet memory uses its own Morse publication and encryption key.</li>
              <li>New Morse decision payloads use AES-256-GCM before upload. The server holds network-specific encryption keys; losing a key makes those memories unreadable.</li>
              <li>Both networks use their official Walrus upload relay by default. The signer needs SUI for gas and any relay tip, plus WAL for storage. Testnet can also use Mysten's official publisher.</li>
              <li>Older plaintext Morse records remain publicly readable on Walrus. App-level deletion does not guarantee removal of already published data.</li>
              <li>The server never holds the Arc wallet spending key.</li>
              <li>The Morse private key is server-only and must never use a <code>NEXT_PUBLIC_</code> prefix.</li>
            </ul>
          </section>
        </article>
      </div>
    </Shell>
  );
}
