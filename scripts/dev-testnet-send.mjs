// Wallet-signed Arc Testnet transfers with live Morse or local demo memory.
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const localMemory = args.includes("--local-memory");
const portArgs = args.filter((arg) => arg !== "--local-memory");
const port = portArgs[0] ?? "3202";
if (portArgs.length > 1 || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65_535) {
  console.error("Usage: node scripts/dev-testnet-send.mjs [--local-memory] [port]");
  process.exit(1);
}

const child = spawn("pnpm", ["next", "dev", "-p", port], {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    MEMORY_BACKEND: localMemory ? "local" : "walrus",
    MORSE_NETWORK: "testnet",
    MORSE_ENABLED: localMemory ? "false" : "true",
    MORSE_TESTNET_RECOVERY_DIR: process.env.MORSE_TESTNET_RECOVERY_DIR ?? ".said-no-morse-recovery",
    ALLOW_WRITES: "true",
    ALLOW_ARC_EXECUTE: "true",
    MORSE_MAINNET_ENABLED: "false",
    ALLOW_MAINNET_WRITES: "false",
    ALLOW_ARC_MAINNET_EXECUTE: "false",
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
