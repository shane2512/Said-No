import { z } from "zod";
import { createArcPublicClient, getArcTransactionReceipt } from "@/lib/arc-client";
import { arcExecutionAllowed, arcTransactionUrl } from "@/lib/arc-config";
import { createLimiter, limited } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
const sendLimit = createLimiter({ limit: 5, windowMs: 60_000 });

const body = z.object({
  hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
});

/** Returns the on-chain receipt for a hash produced by the connected Arc wallet. */
export async function POST(req: Request) {
  const tooMany = limited(sendLimit, req);
  if (tooMany) return tooMany;
  if (!arcExecutionAllowed(process.env)) return Response.json({ error: "Sending is off on this deployment." }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid input" }, { status: 400 });
  try {
    const receipt = await getArcTransactionReceipt(createArcPublicClient(), parsed.data.hash as `0x${string}`);
    return Response.json({
      digest: parsed.data.hash,
      network: "arc-testnet",
      chainId: 5042002,
      status: receipt.status,
      blockNumber: receipt.blockNumber.toString(),
      explorerUrl: arcTransactionUrl(parsed.data.hash),
    });
  } catch (e) {
    return Response.json({ error: "send failed", detail: String((e as Error).message).slice(0, 200) }, { status: 503 });
  }
}
