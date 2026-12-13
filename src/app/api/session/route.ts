import { z } from "zod";
import { verifySignIn, sessionSecret } from "@/lib/session";
import { createArcPublicClient } from "@/lib/arc-client";
import { getArcConfig } from "@/lib/arc-config";
import { createLimiter, limited } from "@/lib/ratelimit";

export const runtime = "nodejs";
const limit = createLimiter({ limit: 10, windowMs: 60_000 });

const body = z.object({
  address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  expires: z.number().int(),
  signature: z.string().regex(/^0x(?:[0-9a-fA-F]{2})+$/).max(2_000),
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
});

/** Trades a signed sign-in message for a token that unlocks this wallet's own memories. */
export async function POST(req: Request) {
  const tooMany = limited(limit, req);
  if (tooMany) return tooMany;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid input" }, { status: 400 });
  const { network, ...signIn } = parsed.data;
  const out = await verifySignIn(
    { ...signIn, network },
    {
      secret: sessionSecret(),
      now: Date.now,
      verifyContractSignature: async ({ address, message, signature, network: selectedNetwork }) => {
        const client = createArcPublicClient(getArcConfig({}, selectedNetwork));
        return client.verifyMessage({ address, message, signature });
      },
    },
  );
  if ("token" in out) return Response.json(out);
  return Response.json(out, { status: out.error === "signature verification unavailable" ? 503 : 401 });
}
