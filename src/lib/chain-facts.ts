import type { ChainFacts, ChainSource, RequestLogEntry, Timing, Unavailable } from "./chain-types";

const HISTORY_CAP = 50;

const isRateLimit = (e: unknown) =>
  (e as { status?: number })?.status === 429 ||
  /429|RESOURCE_EXHAUSTED|too many requests/i.test(String((e as Error)?.message ?? e));

const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Reads the facts needed for one pending send. Any required read failure fails closed. */
export async function getChainFacts(
  sender: string,
  recipient: string,
  amount: number,
  source: ChainSource,
  timing: Timing = {},
): Promise<ChainFacts | Unavailable> {
  const now = timing.now ?? Date.now;
  const sleep = timing.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const minInterval = timing.minIntervalMs ?? 400;
  const retries = timing.retries ?? 2;
  const requestLog: RequestLogEntry[] = [];
  let lastStart = Number.NEGATIVE_INFINITY;

  async function call<T>(method: string, fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const wait = lastStart + minInterval - now();
      if (wait > 0) await sleep(wait);
      lastStart = now();
      try {
        const out = await fn();
        requestLog.push({ method, ms: now() - lastStart, ok: true });
        return out;
      } catch (e) {
        requestLog.push({ method, ms: now() - lastStart, ok: false });
        if (isRateLimit(e) && attempt < retries) {
          await sleep(minInterval * 2 ** attempt);
          continue;
        }
        throw Object.assign(
          new Error(isRateLimit(e) ? `Chain rate limit (${method})` : `Chain error (${method}): ${(e as Error)?.message}`),
          { rateLimited: isRateLimit(e) },
        );
      }
    }
  }

  try {
    const balance = await call("getBalance", () => source.getBalance(sender));
    const history = await call("listOutgoing", () => source.listOutgoing(sender, HISTORY_CAP));
    const dryRunOk = await call("dryRun", () => source.dryRun(sender, recipient, amount));
    let screen: ChainFacts["screen"] = { status: "unscreened" };
    if (source.screen) {
      try {
        const result = await call("screen", () => source.screen!(recipient));
        screen = result.flagged ? { status: "flagged", why: result.why } : { status: "clear" };
      } catch {
        // Address screening is optional and does not replace the required chain facts.
      }
    }
    return {
      balance,
      medianAmount: median(history.map((h) => h.amount)),
      priorTxCount: history.length,
      priorToRecipient: history.filter((h) => h.recipient === recipient).length,
      recentSends: history.filter((h) => h.ts <= now() / 1000 && h.ts >= now() / 1000 - 3600).length,
      screen,
      dryRunOk,
      requestLog,
    };
  } catch (e) {
    return { unavailable: true, reason: (e as Error).message, requestLog };
  }
}
