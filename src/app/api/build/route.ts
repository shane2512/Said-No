import { z } from "zod";
import { emptyMemory, getArcRuntime, getMemory } from "@/lib/runtime";
import { requestOwner } from "@/lib/session";
import { checkSend, sendGate } from "@/lib/service";
import { arcExecutionAllowed } from "@/lib/arc-config";
import { parseUsdcAmount } from "@/lib/arc-amount";
import { createLimiter, limited } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
const buildLimit = createLimiter({ limit: 5, windowMs: 60_000 });

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const body = z.object({
  sender: address,
  recipient: address,
  amount: z.union([z.number().positive().max(1e9), z.string().regex(/^(0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$/)]),
  acknowledged: z.boolean().default(false),
  hour: z.number().int().min(0).max(23).optional(),
  network: z.enum(["testnet", "mainnet"]).optional(),
});

/** Re-checks the send, then builds an unsigned transfer for the visitor's own wallet to sign. No key is held here. */
export async function POST(req: Request) {
  const tooMany = limited(buildLimit, req);
  if (tooMany) return tooMany;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid input" }, { status: 400 });
  const network = parsed.data.network ?? "testnet";
  const executeOn = arcExecutionAllowed(process.env, network);
  if (!executeOn) return Response.json({ error: `Sending is off on Arc ${network}.` }, { status: 403 });
  const { sender, recipient, amount, acknowledged, hour } = parsed.data;
  try {
    const displayAmount = typeof amount === "number" ? amount.toString() : amount;
    const units = parseUsdcAmount(displayAmount);
    const numericAmount = Number(displayAmount);
    const owner = requestOwner(req, network);
    const rt = getArcRuntime(network);
    // The browser's earlier verdict is not trusted: check again before offering anything to sign.
    const check = await checkSend(
      { sender, recipient, amount: numericAmount },
      { source: rt.source, mem: owner ? getMemory(owner, network) : emptyMemory(), hour: () => hour ?? new Date().getUTCHours(), publicView: false },
    );
    const gate = sendGate({ level: check.verdict.level, amount: numericAmount, acknowledged, executeOn, dryRunOk: check.facts?.dryRunOk ?? false });
    if (!gate.ok) return Response.json({ error: gate.reason, level: check.verdict.level }, { status: gate.status });
    return Response.json({ recipient, amountDisplay: displayAmount, amountAtomic: units.toString(), chainId: rt.chainId, network: rt.network });
  } catch (e) {
    return Response.json({ error: "build failed", detail: String((e as Error).message).slice(0, 200) }, { status: 503 });
  }
}
