import { getArcRuntime } from "@/lib/runtime";
import { publicView, writesAllowed } from "@/lib/service";
import { arcExecutionAllowed } from "@/lib/arc-config";

export const runtime = "nodejs";

/** What this deployment can do, so the UI states it instead of failing later. No secrets. */
export async function GET(req: Request) {
  const requested = new URL(req.url).searchParams.get("network");
  if (requested && requested !== "testnet" && requested !== "mainnet") {
    return Response.json({ error: "invalid network" }, { status: 400 });
  }
  const network = requested === "mainnet" ? "mainnet" : "testnet";
  try {
    const rt = getArcRuntime(network);
    return Response.json({
      network: rt.network,
      chainId: rt.chainId,
      memory: rt.memory,
      executeOn: arcExecutionAllowed(process.env, network),
      writesOn: writesAllowed(process.env, network),
      publicView: publicView(process.env),
    });
  } catch {
    return Response.json({ error: "not configured" }, { status: 503 });
  }
}
