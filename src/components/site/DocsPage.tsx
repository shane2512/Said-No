"use client";

import Link from "next/link";
import { Children, isValidElement, useEffect, useState, type ReactNode } from "react";
import Shell from "./Shell";
import "./docs.css";

const repo = "https://github.com/shane2512/Said-No";
const receipt = "https://walruscan.com/mainnet/blob/G3mWtxWJMQ39onRblaDIpOhI1GHlv7XZVXntsGDJ3S8";

type Topic = { id: string; title: string; body: ReactNode; topics?: Topic[] };

const guides: Topic[] = [
  {
    id: "overview", title: "Overview",
    body: <p>Said-No helps you review Arc USDC transfers before signing them. Arc supplies balances, history and simulation. Morse and Walrus store your decisions so previous refusals can inform the next check.</p>,
    topics: [{
      id: "network-status", title: "Network status",
      body: <>
        <p><strong>Mainnet memory verified.</strong> A refusal saved from Said-No was certified on Walrus Mainnet and matched to Morse entry <code>0</code> in the <code>decisions</code> collection. <a href={receipt}>View the verified Walrus receipt</a>.</p>
        <p>An Arc Mainnet transfer was simulated without signing or broadcasting. Each deployment controls memory writes and live execution independently.</p>
        <p>The tested Testnet blob registered but did not reach certification quorum. With Testnet relay recovery configured, a pending save can resume from its existing registration.</p>
      </>,
    }],
  },
  {
    id: "prerequisites", title: "Prerequisites",
    body: <ul>
      <li>For a check, provide sender and recipient EVM addresses and a positive USDC amount with up to six decimal places.</li>
      <li>To save or recall decisions, connect an EVM wallet and sign in on the selected Arc network.</li>
      <li>To run your own instance, install Node.js 20 or later and pnpm. Live storage requires a Morse signer, publication, publisher cap and encryption key for the selected network.</li>
    </ul>,
  },
  {
    id: "usage", title: "Using Said-No",
    body: <ol>
      <li>Open <Link href="/app">Check a send</Link> and select Arc Testnet or Arc Mainnet.</li>
      <li>Enter an EVM recipient and an amount, such as <code>0.01</code> USDC. Run the check to review the verdict, reasons and simulation.</li>
      <li>To record a refusal, sign in, choose <strong>Save refusal</strong>, and enter your reason.</li>
      <li>Open <Link href="/lab">Memory Lab</Link> on the same network. A confirmed live save includes a Walrus blob ID.</li>
    </ol>,
    topics: [{
      id: "transfer-review", title: "Reviewing a transfer",
      body: <p>When execution is enabled, Said-No rechecks the proposed send before asking your wallet to sign. Confirm the recipient, amount and network in your wallet. Arc Mainnet sends use real USDC. You can run checks and record refusals with execution disabled.</p>,
    }],
  },
  {
    id: "configuration", title: "Configuration",
    body: <>
      <p>Start with local memory while setting up your instance.</p>
      <pre><code>{"pnpm install\nnode scripts/dev-local.mjs"}</code></pre>
      <p>Use <code>.env.example</code> for live setup. Keep signer and encryption keys server-side.</p>
    </>,
    topics: [
      {
        id: "mainnet-settings", title: "Mainnet memory settings",
        body: <>
          <div className="docs-table" role="region" aria-label="Mainnet settings table" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Setting</th><th scope="col">Purpose</th></tr></thead>
              <tbody>
                <tr><td><code>MEMORY_BACKEND=walrus</code></td><td>Use live Morse memory where enabled.</td></tr>
                <tr><td><code>MORSE_MAINNET_ENABLED=true</code></td><td>Enable the Mainnet Morse backend.</td></tr>
                <tr><td><code>ALLOW_MAINNET_WRITES=true</code></td><td>Allow signed-in users to submit server-funded memory writes.</td></tr>
                <tr><td><code>MORSE_MAINNET_PUBLICATION_ID</code> and <code>MORSE_MAINNET_PUBLISHER_CAP_ID</code></td><td>Select the Mainnet publication and its matching publisher cap.</td></tr>
                <tr><td><code>MORSE_MAINNET_PRIVATE_KEY</code></td><td>Configure the signer that holds the cap. To use <code>MORSE_PRIVATE_KEY</code> explicitly, set <code>MORSE_MAINNET_USE_TESTNET_SIGNER=true</code>.</td></tr>
                <tr><td><code>MORSE_MAINNET_ENCRYPTION_KEY</code></td><td>Use a separate 32-byte base64url key. Preserve the key used for existing records.</td></tr>
                <tr><td><code>MORSE_MAINNET_MAX_RELAY_TIP_MIST</code></td><td>Cap the relay tip per upload. Defaults to 100,000 MIST.</td></tr>
                <tr><td><code>ALLOW_ARC_MAINNET_EXECUTE=false</code></td><td>Keep real USDC sends disabled for a memory-only deployment.</td></tr>
              </tbody>
            </table>
          </div>
          <p>The Sui signer needs SUI for gas and any relay tip, plus WAL for storage. On Vercel, set the Production variables and deploy the updated build before testing.</p>
        </>,
      },
      {
        id: "network-reference", title: "Network reference",
        body: <ul>
          <li>Arc Testnet uses chain ID <code>5042002</code>. <a href="https://rpc.testnet.arc.io">Testnet RPC</a> · <a href="https://explorer.testnet.arc.io">Testnet explorer</a></li>
          <li>Arc Mainnet uses chain ID <code>5042</code>. <a href="https://rpc.mainnet.arc.io">Mainnet RPC</a> · <a href="https://explorer.arc.io">Mainnet explorer</a></li>
          <li>USDC uses <code>0x3600000000000000000000000000000000000000</code> with six decimal places.</li>
          <li><a href="https://docs.morsecms.xyz/quick-start-sdk.html">Morse SDK quick start</a> · <a href="https://docs.morsecms.xyz/quick-start-cli.html">Morse CLI setup</a></li>
        </ul>,
      },
    ],
  },
  {
    id: "api", title: "API reference",
    body: <>
      <p>Check the configuration of your running local instance:</p>
      <pre><code>{'curl "http://localhost:3200/api/status?network=mainnet"'}</code></pre>
      <div className="docs-table" role="region" aria-label="API routes table" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Route</th><th scope="col">Purpose</th></tr></thead>
          <tbody>
            <tr><td><code>GET /api/status</code></td><td>Read the selected network, memory backend and gates.</td></tr>
            <tr><td><code>POST /api/session</code></td><td>Verify sign-in and issue a network-scoped wallet token.</td></tr>
            <tr><td><code>POST /api/check</code></td><td>Return Arc facts, simulation and a consent verdict.</td></tr>
            <tr><td><code>POST /api/decide</code></td><td>Save or forget a decision. A pending save has no confirmed blob receipt.</td></tr>
            <tr><td><code>POST /api/build</code></td><td>Recheck and gate a proposed Arc transfer before wallet signing.</td></tr>
            <tr><td><code>POST /api/broadcast</code></td><td>Look up a wallet-produced transaction hash and return its explorer link.</td></tr>
            <tr><td><code>GET /api/memories</code></td><td>Read the signed-in wallet's memories on the selected network.</td></tr>
            <tr><td><code>GET /api/jobs/:id</code></td><td>Look up a memory save receipt by job ID.</td></tr>
          </tbody>
        </table>
      </div>
    </>,
  },
  {
    id: "troubleshooting", title: "Troubleshooting",
    body: null,
    topics: [
      {
        id: "local-memory", title: "Memory says Local (not published)",
        body: <p>Check the selected network, <code>MEMORY_BACKEND</code> and the Morse enable flag. Restart the local server after changing its environment. In production, deploy the updated settings and confirm the status endpoint reports <code>memory: "walrus"</code> and <code>writesOn: true</code>.</p>,
      },
      {
        id: "pending-save", title: "A Walrus save is pending",
        body: <p>Look for a certified blob and matching Morse entry. With Testnet relay recovery configured, retry the same save in the same tab to reuse its registration. If the Mainnet relay quotes a tip above your cap, review the quote before changing the <a href="#mainnet-settings">Mainnet tip setting</a>.</p>,
      },
      {
        id: "check-errors", title: "The check rejects an amount or returns 429",
        body: <p>Enter a positive amount with no more than six decimal places, such as <code>0.000001</code> USDC. If you hit the request limit, wait for the retry interval shown by the app.</p>,
      },
    ],
  },
  {
    id: "privacy", title: "Privacy and limits",
    body: <ul>
      <li>New decision payloads are encrypted using AES-256-GCM. Mainnet and Testnet use separate publications and encryption keys.</li>
      <li>The application server holds the memory encryption keys and Morse signer. The connected wallet holds the Arc spending key.</li>
      <li>Older plaintext records can remain publicly readable. Forgetting an entry in the app does not guarantee removal from Walrus.</li>
      <li>Keep secrets server-side and out of variables prefixed with <code>NEXT_PUBLIC_</code>.</li>
    </ul>,
  },
];

function contentText(node: ReactNode): string {
  return Children.toArray(node).map((child) => {
    if (typeof child === "string" || typeof child === "number") return String(child);
    return isValidElement<{ children?: ReactNode }>(child) ? contentText(child.props.children) : "";
  }).join(" ");
}

const searchIndex = guides.flatMap((guide) => [guide, ...(guide.topics ?? [])].map((topic) => ({
  id: topic.id,
  title: topic.title,
  group: guide.title,
  text: [guide.title, topic.title, contentText(topic.body)].join(" ").toLowerCase(),
})));

export default function DocsPage({ version }: { version: string }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(guides[0].id);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = terms.length ? searchIndex.filter((topic) => terms.every((term) => topic.text.includes(term))) : [];
  const activeIndex = guides.findIndex((guide) => guide.id === active);
  const previous = guides[activeIndex - 1];
  const next = guides[activeIndex + 1];

  useEffect(() => {
    let frame = 0;
    const sections = guides.map(({ id }) => document.getElementById(id)).reverse();
    function trackPosition() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const activeSection = sections.find((section) => section && section.getBoundingClientRect().top <= window.innerHeight * 0.3);
        setActive(activeSection?.id ?? guides[0].id);
      });
    }
    function selectHash() {
      const id = window.location.hash.slice(1);
      const guide = guides.find((item) => item.id === id || item.topics?.some((topic) => topic.id === id));
      setActive(guide?.id ?? guides[0].id);
    }
    selectHash();
    window.addEventListener("hashchange", selectHash);
    window.addEventListener("scroll", trackPosition, { passive: true });
    return () => {
      window.removeEventListener("hashchange", selectHash);
      window.removeEventListener("scroll", trackPosition);
      cancelAnimationFrame(frame);
    };
  }, []);

  function closeSearch(id: string) {
    setQuery("");
    requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }));
  }

  const search = (
    <div className="docs-tools">
      <nav aria-label="Documentation shortcuts">
        <Link href="/app">Check a send</Link>
        <Link href="/lab">Memory Lab</Link>
      </nav>
      <form className="docs-search" role="search" aria-label="Search documentation" onSubmit={(event) => {
        event.preventDefault();
        if (!results[0]) return;
        window.location.hash = results[0].id;
        closeSearch(results[0].id);
      }}>
        <label htmlFor="docs-search-input">Search docs</label>
        <input
          id="docs-search-input"
          type="search"
          placeholder="Try Mainnet or relay tip"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape") setQuery(""); }}
        />
        {terms.length > 0 && (
          <div className="docs-results">
            <p role="status">{results.length ? results.length + (results.length === 1 ? " matching topic" : " matching topics") : "No matching topics. Try a shorter search."}</p>
            <ul>
              {results.map((result) => <li key={result.id}>
                <a href={"#" + result.id} onClick={() => closeSearch(result.id)}>
                  {result.title}
                  {result.group !== result.title && <small>{result.group}</small>}
                </a>
              </li>)}
            </ul>
          </div>
        )}
      </form>
    </div>
  );

  return (
    <Shell headerTools={search}>
      <a className="docs-skip" href="#docs-content">Skip to documentation</a>
      <div className="docs-layout">
        <nav className="docs-sidebar" aria-label="Documentation topics">
          <p className="docs-nav-title">Documentation</p>
          <button className="docs-topics-toggle" type="button" aria-expanded={topicsOpen} aria-controls="docs-topic-list" onClick={() => setTopicsOpen(!topicsOpen)}>Browse documentation topics</button>
          <ul id="docs-topic-list" data-expanded={topicsOpen}>
            {guides.map((guide) => <li key={guide.id}>
              <a href={"#" + guide.id} aria-current={active === guide.id ? "location" : undefined}>{guide.title}</a>
              {guide.topics && <ul>
                {guide.topics.map((topic) => <li key={topic.id}><a href={"#" + topic.id}>{topic.title}</a></li>)}
              </ul>}
            </li>)}
          </ul>
        </nav>
        <nav className="docs-toc" aria-label="On this page">
          <p className="docs-nav-title">On this page</p>
          <ul>{guides.map((guide) => <li key={guide.id}>
            <a href={"#" + guide.id} aria-current={active === guide.id ? "location" : undefined}>{guide.title}</a>
          </li>)}</ul>
        </nav>
        <article className="docs-content" id="docs-content" tabIndex={-1}>
          <h1>Said-No documentation</h1>
          {guides.map((guide) => <section key={guide.id} id={guide.id} tabIndex={-1} aria-labelledby={guide.id + "-heading"}>
            <h2 id={guide.id + "-heading"}>{guide.title}</h2>
            {guide.body}
            {guide.topics?.map((topic) => <section key={topic.id} id={topic.id} tabIndex={-1} aria-labelledby={topic.id + "-heading"}>
              <h3 id={topic.id + "-heading"}>{topic.title}</h3>
              {topic.body}
            </section>)}
          </section>)}
          <footer className="docs-footer">
            <nav aria-label="Adjacent documentation topics" className="docs-pagination">
              {previous && <a href={"#" + previous.id}><small>Previous topic</small>{previous.title}</a>}
              {next && <a href={"#" + next.id}><small>Next topic</small>{next.title}</a>}
            </nav>
            <div className="docs-footer-links">
              <span>Said-No v{version}</span>
              <a href={repo + "/edit/main/src/components/site/DocsPage.tsx"}>Edit this page</a>
              <a href={repo + "/issues/new"}>Send feedback</a>
              <a href={repo + "/blob/main/LICENSE"}>MIT license</a>
            </div>
          </footer>
        </article>
      </div>
    </Shell>
  );
}
