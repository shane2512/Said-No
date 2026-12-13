"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Corners, Display } from "../landing/Display";
import { authHeaders, blobUrl, getStatus, postDecision, short, waitForBlob, when, type Decision, type Status } from "./api";
import { useSession } from "./useSession";
import { WalletChoices } from "./WalletConnect";
import Link from "next/link";
import Shell from "./Shell";
import { PROOF_ROWS } from "@/lib/proof";

const PRESETS: { label: string; reason: string; recipient: string; amount: number; kind: Decision["kind"]; features: Decision["features"] }[] = [
  { label: "Too large for a stranger", reason: "Too large for someone I have never paid.", recipient: `0x${"ab".repeat(20)}`, amount: 0.5, kind: "soft", features: { novelRecipient: true, amountRatio: 1, hour: 14, interactions: 0 } },
  { label: "Late at night", reason: "I do not make decisions like this at 2am.", recipient: `0x${"cd".repeat(20)}`, amount: 1, kind: "context", features: { novelRecipient: true, amountRatio: 1, hour: 2, interactions: 0 } },
  { label: "Rushed into it", reason: "Nobody who means well needs an answer in five minutes.", recipient: `0x${"12".repeat(20)}`, amount: 0.2, kind: "context", features: { novelRecipient: true, amountRatio: 1, hour: 11, interactions: 0 } },
  { label: "Never this address", reason: "Never send to this address again.", recipient: `0x${"34".repeat(20)}`, amount: 0.1, kind: "hard", features: { novelRecipient: true, amountRatio: 1, hour: 16, interactions: 0 } },
];

export default function LabApp() {
  return <LabInner />;
}

function LabInner() {
  const session = useSession();
  const [status, setStatus] = useState<Status | null>(null);
  const [items, setItems] = useState<Decision[] | null>(null);
  const [ignored, setIgnored] = useState(0);
  const [realCount, setRealCount] = useState(0);
  const [loadErr, setLoadErr] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const loadRequest = useRef(0);
  const pendingSaves = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    const network = session.network;
    const requestId = ++loadRequest.current;
    const r = await fetch(`/api/memories?network=${network}`, { headers: authHeaders() }).catch(() => null);
    if (requestId !== loadRequest.current) return;
    if (!r?.ok) return setLoadErr(true);
    const data = await r.json();
    if (requestId !== loadRequest.current) return;
    setLoadErr(false);
    setItems([...data.decisions].sort((a: Decision, b: Decision) => b.ts - a.ts));
    setIgnored(data.ignored);
    setRealCount(data.realCount ?? 0);
  }, [session.network]);

  useEffect(() => {
    let active = true;
    loadRequest.current += 1;
    setStatus(null);
    getStatus(session.network).then((nextStatus) => { if (active) setStatus(nextStatus); });
    setItems(null);
    setLoadErr(false);
    return () => { active = false; };
  }, [session.network]);
  useEffect(() => { if (session.signedIn) load(); else setItems(null); }, [load, session.signedIn]);

  async function write(body: Record<string, unknown>, label: string, done: string) {
    setBusy(label);
    setMsg(null);
    try {
      const { status: code, data } = await postDecision(pendingSaves.current, session.address, { ...body, network: session.network });
      if (code === 429) throw new Error("Memory is busy. Wait a moment and try again; nothing was lost.");
      if (code === 403) throw new Error(data.error);
      if (code !== 202) throw new Error(data.detail ?? data.error ?? "The memory save could not be confirmed.");
      const blob = data.blobId ?? await waitForBlob(data.jobId, session.network);
      await load();
      setMsg(blob
        ? { tone: "ok", text: `${done} Memory ${blob}.` }
        : { tone: "err", text: "The memory receipt is not available yet. Refresh Memory Lab to check its state." });
    } catch (e) {
      setMsg({ tone: "err", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  const addPreset = (p: (typeof PRESETS)[number]) =>
    write({ action: "deny", recipient: p.recipient, amount: p.amount, reason: p.reason, kind: p.kind, features: p.features, source: "demo" }, p.label, "Added.");

  const forget = (d: Decision) =>
    write({ action: "delete", recipient: d.recipient, amount: d.amount, reason: "Deleted by the user", kind: d.kind, features: d.features, source: d.source, target: d.id }, d.id, "Forgotten.");

  const deleted = new Set((items ?? []).filter((d) => d.action === "delete").map((d) => d.target));
  const rows = (items ?? []).filter((d) => d.action !== "delete");
  const live = rows.filter((d) => !deleted.has(d.id));
  const nDeny = live.filter((d) => d.action === "deny").length;
  const canWrite = status?.writesOn === true;
  const isLocal = status?.memory === "local";

  return (
    <Shell>
      <div className="row">
        <div className="panel" style={{ gridColumn: "span 2", height: "220rem" }}><Display text="MEMORY LAB" className="title" /></div>
        <div className="tcell">
          <div className="bullet" data-scramble style={{ fontSize: "25rem", lineHeight: "34rem" }}>What it remembers</div>
          <div className="sub">Arc {session.network} · Inspect, add and forget.</div>
        </div>
        <div className="tile" style={{ width: "237rem", height: "220rem", borderLeft: 0 }}><canvas data-tile="spheres" aria-hidden /><Corners /></div>
      </div>

      <div className="row row-line">
        <div className="col" style={{ zIndex: 30 }}>
          <div className="col-h">Your wallet</div>
          <p style={{ fontSize: "15.5rem", lineHeight: "24rem", color: "var(--muted)", marginBottom: "14rem" }}>
            Kept per wallet. Sign in to unlock; no funds move.
          </p>
          {session.network === "mainnet" && <p className="note warn">Mainnet memories are isolated from Testnet. Real USDC is used for any enabled mainnet sends.</p>}
          <div style={{ display: "flex", gap: "10rem", alignItems: "center", flexWrap: "wrap" }}>
            {!session.address && <button className="btn" type="button" style={{ height: "40rem", padding: "0 16rem", fontSize: "14rem" }} onClick={() => void session.connect()}>Connect EVM wallet</button>}
            {session.address && <button className="btn" type="button" style={{ height: "40rem", padding: "0 16rem", fontSize: "14rem" }} onClick={() => session.disconnect()}>Disconnect</button>}
          </div>
          {session.address && !session.signedIn && <button className="cta" style={{ marginTop: "14rem" }} onClick={() => session.signIn()} disabled={session.busy}>{session.busy ? "Waiting for your wallet…" : "Sign in to unlock"}</button>}
          {session.error && <p className="note warn" role="alert">{session.error}</p>}
          <WalletChoices />
          <div className="col-h" style={{ marginTop: "30rem" }}>Add a demo refusal</div>
          <p style={{ fontSize: "15.5rem", lineHeight: "24rem", color: "var(--muted)", marginBottom: "20rem" }}>
            {isLocal
              ? "Kept locally, not on Walrus."
              : "Saved to Walrus as demo data, about 25 s each."}
          </p>
          <div>
            {PRESETS.map((p) => (
              <button className="scen" key={p.label} onClick={() => addPreset(p)} disabled={!!busy || !canWrite || !session.signedIn}>
                <Corners />{p.label}<small>{p.amount} USDC, {p.kind} memory</small>
              </button>
            ))}
          </div>
          {!canWrite && <p className="note">Saving is off on this deployment.</p>}
          {busy && <p className="note" role="status"><i className="pending" />Saving…</p>}
          {msg && <p className={`note ${msg.tone === "err" ? "warn" : ""}`} role={msg.tone === "err" ? "alert" : "status"} style={{ wordBreak: "break-all" }}>{msg.text}</p>}
          <Link className="cta" href="/app" style={{ marginTop: "26rem" }}>Replay a send</Link>
        </div>

        <div style={{ gridColumn: "span 3", position: "relative", zIndex: 3 }}>
          <div className="tiles">
            <div className="ntile">Active refusals<Display text={String(nDeny)} reveal={false} /></div>
            <div className="ntile">Your real memories<Display text={String(realCount)} reveal={false} /></div>
            <div className="ntile">Unreadable, ignored<Display text={String(ignored)} reveal={false} /></div>
          </div>

          {loadErr && <p className="empty warn" role="alert">Memory could not be read right now. Nothing here means nothing is stored.</p>}
          {!loadErr && items === null && session.signedIn && <p className="empty"><i className="pending" />Recalling your memory…</p>}
          {!session.signedIn && (
            <>
              <p className="empty">Connect a wallet to see your own memories.</p>
              <div className="col-h" style={{ margin: "10rem 0" }}>Public proof: {PROOF_ROWS.length} mainnet writes</div>
              <p className="note" style={{ marginBottom: "14rem" }}>These historical example records may be plaintext on Walrus; new app records are encrypted before upload.</p>
              {PROOF_ROWS.map((d) => (
                <div className="mem" key={d.id}>
                  <div><span className={`badge ${d.action === "deny" ? "deny" : ""}`}>{d.action}</span><small style={{ marginTop: "8rem" }}>{d.kind}</small></div>
                  <div className="why-txt">{d.id}<small style={{ marginTop: "6rem" }}>{d.amount} USDC, reason stored by Morse</small></div>
                  <div><span className="badge">example</span></div>
                  <small><a href={blobUrl(d.blobId)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{d.blobId}</a></small>
                  <span />
                </div>
              ))}
            </>
          )}
          {!loadErr && items !== null && rows.length === 0 && (
            <p className="empty">Nothing remembered yet. Deny a send on the <Link href="/app" style={{ textDecoration: "underline" }}>check page</Link>, or add a demo refusal.</p>
          )}
          {rows.map((d) => {
            const gone = deleted.has(d.id);
            const url = blobUrl(d.blobId, session.network);
            return (
              <div className={`mem ${gone ? "gone" : ""}`} key={d.id}>
                <div>
                  <span className={`badge ${d.action === "deny" ? "deny" : ""}`}>{d.action}</span>
                  <small style={{ marginTop: "8rem" }}>{when(d.ts)}</small>
                </div>
                <div className="why-txt">{d.reason}<small style={{ marginTop: "6rem" }}>{d.amount} USDC to {short(d.recipient)}{gone ? ", forgotten" : ""}</small></div>
                <div><span className={`badge ${d.source === "real" ? "real" : ""}`}>{d.source}</span><small style={{ marginTop: "8rem" }}>{d.kind}</small></div>
                <small>{url ? <a href={url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{d.blobId}</a> : d.blobId}</small>
                {gone ? <span /> : <button className="link-btn" onClick={() => forget(d)} disabled={!!busy || !canWrite}>Forget</button>}
              </div>
            );
          })}
        </div>
      </div>
    </Shell>
  );
}
