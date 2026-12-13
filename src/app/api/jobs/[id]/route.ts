import { finishDecision } from "@/lib/memory";
import { getMemory } from "@/lib/runtime";
import { requestOwner } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const requested = new URL(req.url).searchParams.get("network");
  if (requested && requested !== "testnet" && requested !== "mainnet") {
    return Response.json({ error: "invalid network" }, { status: 400 });
  }
  const network = requested === "mainnet" ? "mainnet" : "testnet";
  const owner = requestOwner(req, network);
  if (!owner) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    return Response.json(await finishDecision(id, { mem: getMemory(owner, network) }));
  } catch (e) {
    return Response.json({ error: "job not ready", detail: String((e as Error).message).slice(0, 200) }, { status: 202 });
  }
}
