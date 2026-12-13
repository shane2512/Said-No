// Development server with the in-process memory backend, so testing never writes to Walrus mainnet.
import { spawn } from "node:child_process";

const child = spawn("pnpm", ["next", "dev", "-p", process.argv[2] ?? "3200"], {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    MEMORY_BACKEND: "local",
    ALLOW_ARC_EXECUTE: "false",
    ALLOW_ARC_MAINNET_EXECUTE: "false",
    ALLOW_MAINNET_WRITES: "false",
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
