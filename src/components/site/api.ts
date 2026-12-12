import type { Decision, Features, Level, Verdict } from "@/lib/types";
import type { Weights } from "@/lib/engine";
import type { ChainFacts, RequestLogEntry } from "@/lib/chain-types";
import type { ArcNetwork } from "@/lib/arc-config";

export type Status = {
  network: ArcNetwork;
  chainId: number;
  memory: "walrus" | "local";
  executeOn: boolean;
  writesOn: boolean;
  publicView: boolean;
};

export type CheckResponse = {
  network: ArcNetwork;
  memory: "walrus" | "local";
  sender: string;
  verdict: Verdict;
  features: Features;
  facts?: ChainFacts;
  requestLog: RequestLogEntry[];
  ignoredMemories: number;
  habits: string[];
  weights: Weights;
};

export type { Decision, Features, Level };

export const LEVELS: { id: Level; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "reminder", label: "Reminder" },
  { id: "reflection", label: "Reflection" },
  { id: "hold", label: "Hold" },
];

export const short = (a: string) => (a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a);

export const blobUrl = (id?: string) =>
  id && !id.startsWith("local-") ? `https://walruscan.com/mainnet/blob/${encodeURIComponent(id)}` : undefined;

export const when = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export async function getStatus(network: ArcNetwork = "testnet"): Promise<Status | null> {
  const r = await fetch(`/api/status?network=${network}`).catch(() => null);
  return r?.ok ? r.json() : null;
}

let authToken: string | null = null;
/** The signed-in wallet's token, sent with every request so the server can find that wallet's memories. */
export const setAuthToken = (t: string | null) => { authToken = t; };
export const authHeaders = (): Record<string, string> => (authToken ? { authorization: `Bearer ${authToken}` } : {});

export async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** Writes take about 25 s on the relayer. Resolves with the blob id, or null if it never lands. */
export async function waitForBlob(jobId: string, network: ArcNetwork = "testnet", tries = 8): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}?network=${network}`, { headers: authHeaders() }).catch(() => null);
    if (res?.status === 200) return (await res.json()).blobId as string;
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}
