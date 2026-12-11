import { getArcRuntime } from "@/lib/runtime";
import { publicView, writesAllowed } from "@/lib/service";
import { arcExecutionAllowed } from "@/lib/arc-config";

export const runtime = "nodejs";

/** What this deployment can do, so the UI states it instead of failing later. No secrets. */
export async function GET(req: Request) {
  try {
    const rt = getArcRuntime();
    return Response.json({
      network: rt.network,
      memory: rt.memory,
      executeOn: arcExecutionAllowed(process.env),
      writesOn: writesAllowed(process.env),
      publicView: publicView(process.env),
    });
  } catch {
    return Response.json({ error: "not configured" }, { status: 503 });
  }
}
