import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getMemory } from "@/lib/runtime";
import { morseSaveStatus } from "@/lib/morse-recovery";
import { requestOwner } from "@/lib/session";
import { recordDecision, writesAllowed } from "@/lib/service";

import { createLimiter, limited } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
const decideLimit = createLimiter({ limit: 10, windowMs: 60_000 });

const features = z.object({
  novelRecipient: z.boolean(),
  amountRatio: z.number().finite(),
  hour: z.number().int().min(0).max(23),
  interactions: z.number().int().min(0),
});

const body = z.object({
  id: z.string().min(1).max(100).optional(),
  action: z.enum(["deny", "approve", "override", "delete"]),
  recipient: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  amount: z.number().positive().max(1e9),
  reason: z.string().max(500),
  kind: z.enum(["hard", "soft", "context"]),
  features,
  source: z.enum(["real", "seeded", "demo"]).default("demo"),
  target: z.string().optional(),
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
});

export async function POST(req: Request) {
  const tooMany = limited(decideLimit, req);
  if (tooMany) return tooMany;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid input" }, { status: 400 });
  const network = parsed.data.network;
  const owner = requestOwner(req, network);
  if (!owner) return Response.json({ error: "Sign in with your wallet to save decisions." }, { status: 401 });
  if (!writesAllowed(process.env, network)) return Response.json({ error: `Saving decisions is off on Arc ${network}.` }, { status: 403 });
  try {
    const out = await recordDecision(parsed.data, {
      mem: getMemory(owner, network),
      now: () => Math.floor(Date.now() / 1000),
      newId: () => randomUUID(),
    });
    // Morse provides a receipt immediately after confirmation. Poll the job for other backends.
    return "retry" in out ? Response.json(out, { status: 429 }) : Response.json(out, { status: 202 });
  } catch (e) {
    const recovery = morseSaveStatus(e);
    if (recovery) {
      const { status, ...body } = recovery;
      return Response.json(body, { status });
    }
    const detail = e instanceof Error ? e.message.slice(0, 200) : "Unexpected decision save failure.";
    console.error("[api/decide] Morse write failed", { network, detail });
    return Response.json({ error: "save failed", detail }, { status: 503 });
  }
}
