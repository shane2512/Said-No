import { describe, it, expect, beforeEach, vi } from "vitest";
import { getArcRuntime, getMemory, getRuntime } from "@/lib/runtime";

beforeEach(() => {
  delete (globalThis as { __saidNoRuntime?: unknown }).__saidNoRuntime;
  process.env.MEMORY_BACKEND = "local";
  process.env.TATUM_API_KEY = "t";
  process.env.TATUM_API_KEY_MAINNET = "m";
  process.env.NETWORK = "testnet";
});

describe("getRuntime per network", () => {
  it("uses the configured network when none is asked for", () => {
    expect(getRuntime().network).toBe("testnet");
  });
  it("returns a separate chain client for each network but one shared memory", () => {
    const t = getRuntime("testnet");
    const m = getRuntime("mainnet");
    expect(t.network).toBe("testnet");
    expect(m.network).toBe("mainnet");
    expect(m.client).not.toBe(t.client);
  });
  it("caches each network", () => {
    expect(getRuntime("mainnet")).toBe(getRuntime("mainnet"));
  });
});

describe("getMemory per wallet", () => {
  it("keeps Arc memory local even when both Morse networks are enabled", async () => {
    vi.stubEnv("MORSE_ENABLED", "true");
    vi.stubEnv("MORSE_MAINNET_ENABLED", "true");
    vi.stubEnv("MORSE_TIMEOUT_MS", "invalid");
    try {
      for (const network of ["testnet", "mainnet"] as const) {
        expect(getArcRuntime(network).memory).toBe("local");
        const memory = getMemory("0xa", network);
        const job = await memory.remember("local diagnostic");
        expect(await memory.waitForRememberJob(job.job_id)).toEqual({ blob_id: "local-1" });
        const result = await memory.recall({ query: "local diagnostic", namespace: "default", limit: 10 });
        expect(result.total).toBe(1);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("gives each wallet its own memory and the same wallet the same one", () => {
    const a = getMemory("0xa");
    expect(getMemory("0xa")).toBe(a);
    expect(getMemory("0xb")).not.toBe(a);
  });

  it("keeps the same wallet's Testnet and Mainnet memories isolated", () => {
    const testnet = getMemory("0xa", "testnet");
    const mainnet = getMemory("0xa", "mainnet");
    expect(mainnet).not.toBe(testnet);
    expect(getMemory("0xa", "mainnet")).toBe(mainnet);
  });
});
