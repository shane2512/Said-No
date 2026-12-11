export type RequestLogEntry = { method: string; ms: number; ok: boolean };

/** The chain facts and operations required by the consent service. */
export type ChainSource = {
  getBalance(owner: string): Promise<number>;
  listOutgoing(sender: string, max: number): Promise<{ recipient: string; amount: number; ts: number }[]>;
  dryRun(sender: string, recipient: string, amount: number): Promise<boolean>;
  /** Address screening is optional; a source without it leaves the address unscreened. */
  screen?(address: string): Promise<{ flagged: boolean; why?: string }>;
};

export type ChainFacts = {
  balance: number;
  medianAmount: number;
  priorTxCount: number;
  priorToRecipient: number;
  /** Sends in the last hour, for spotting a rapid burst. */
  recentSends: number;
  screen: { status: "clear" | "flagged" | "unscreened"; why?: string };
  dryRunOk: boolean;
  requestLog: RequestLogEntry[];
};

export type Unavailable = { unavailable: true; reason: string; requestLog: RequestLogEntry[] };

export type Timing = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  minIntervalMs?: number;
  retries?: number;
};
