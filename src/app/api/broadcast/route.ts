import { z } from "zod";
import { createArcPublicClient, getArcTransactionReceipt } from "@/lib/arc-client";
import { arcExecutionAllowed, arcTransactionUrl, getArcConfig } from "@/lib/arc-config";
import { createLimiter, limited } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;
const sendLimit = createLimiter({ limit: 5, windowMs: 60_000 });

const body = z.object({
  hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
});

/** Returns the on-chain receipt for a hash produced by the connected Arc wallet. */
export async function POST(req: Request) {
  const tooMany = limited(sendLimit, req);
  if (tooMany) return tooMany;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid input" }, { status: 400 });
  const network = parsed.data.network;
  if (!arcExecutionAllowed(process.env, network)) return Response.json({ error: `Sending is off on Arc ${network}.` }, { status: 403 });
  try {
    const config = getArcConfig(process.env, network);
    const receipt = await getArcTransactionReceipt(createArcPublicClient(config), parsed.data.hash as `0x${string}`);
    return Response.json({
      digest: parsed.data.hash,
      network,
      chainId: config.chainId,
      status: receipt.status,
      blockNumber: receipt.blockNumber.toString(),
      explorerUrl: arcTransactionUrl(parsed.data.hash, config),
    });
  } catch (e) {
    return Response.json({ error: "send failed", detail: String((e as Error).message).slice(0, 200) }, { status: 503 });
  }
}
