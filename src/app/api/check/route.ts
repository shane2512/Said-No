import { z } from "zod";
import { emptyMemory, getArcRuntime, getMemory } from "@/lib/runtime";
import { requestOwner } from "@/lib/session";
import { checkSend } from "@/lib/service";

import { createLimiter, limited } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
const checkLimit = createLimiter({ limit: 10, windowMs: 60_000 });

const body = z.object({
  sender: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  recipient: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  amount: z.union([z.number().positive().max(1e9), z.string().regex(/^(0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$/)]),
  hour: z.number().int().min(0).max(23).optional(),
  network: z.enum(["testnet", "mainnet"]).optional(),
  note: z.string().max(200).optional(),
});

export async function POST(req: Request) {
  const tooMany = limited(checkLimit, req);
  if (tooMany) return tooMany;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid input" }, { status: 400 });
  const { sender, recipient, amount, hour, note } = parsed.data;
  const network = parsed.data.network ?? "testnet";
  try {
    const displayAmount = typeof amount === "number" ? amount.toString() : amount;
    const { parseUsdcAmount } = await import("@/lib/arc-amount");
    const units = parseUsdcAmount(displayAmount);
    const numericAmount = Number(displayAmount);
    if (!Number.isFinite(numericAmount)) return Response.json({ error: "invalid USDC amount" }, { status: 400 });
    const owner = requestOwner(req);
    const rt = getArcRuntime(network);
    const result = await checkSend(
      { sender, recipient, amount: numericAmount, note },
      { source: rt.source, mem: owner ? getMemory(owner, network) : emptyMemory(), hour: () => hour ?? new Date().getUTCHours(), publicView: false },
    );
    return Response.json({ network: rt.network, chainId: rt.chainId, memory: rt.memory, sender, amountAtomic: units.toString(), ...result });
  } catch (e) {
    return Response.json({ error: "check failed", detail: String((e as Error).message).slice(0, 200) }, { status: 503 });
  }
}
