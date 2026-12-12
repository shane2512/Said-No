import { describe, expect, it } from "vitest";
import {
  MORSE_DECISION_SCHEMA,
  MorseTimeoutError,
  createFakeMorseRepository,
  createMorseMemLike,
  decodeMorseDecisionRecord,
  decryptMorseDecision,
  encryptMorseDecision,
  getMorseConfig,
  validateMorseDecision,
  type MorseDecisionPayload,
} from "@/lib/morse";
import { loadDecisions } from "@/lib/memory";

const walletA = `0x${"a".repeat(40)}`;
const walletB = `0x${"b".repeat(40)}`;

function payload(over: Partial<MorseDecisionPayload> = {}): MorseDecisionPayload {
  return validateMorseDecision({
    schemaVersion: MORSE_DECISION_SCHEMA,
    applicationWalletAddress: walletA,
    chainId: 5_042_002,
    decision: "deny",
    reason: "Too large for a new recipient.",
    recipient: `0x${"c".repeat(40)}`,
    amountAtomic: "123456",
    displayAmount: "0.123456",
    timestamp: 1_700_000_000,
    verdictLevel: "reflection",
    score: 0.75,
    requestId: "request-1",
    ...over,
  });
}

describe("Morse decision payload", () => {
  it("validates the minimum Arc decision record", () => {
    expect(payload()).toMatchObject({
      schemaVersion: 1,
      applicationWalletAddress: walletA,
      chainId: 5_042_002,
      amountAtomic: "123456",
      displayAmount: "0.123456",
      verdictLevel: "reflection",
    });
  });

  it("rejects malformed, wrong-chain, float, and secret-bearing payloads", () => {
    expect(() => validateMorseDecision({ ...payload(), chainId: 1 })).toThrow(/Invalid Morse/);
    expect(() => validateMorseDecision({ ...payload(), amountAtomic: "1.5" })).toThrow(/Invalid Morse/);
    expect(() => validateMorseDecision({ ...payload(), applicationWalletAddress: "0xbad" })).toThrow(/Invalid Morse/);
    expect(() => validateMorseDecision({ ...payload(), privateKey: "suiprivkey1secret" })).toThrow(/Invalid Morse/);
  });

  it("accepts a mainnet-scoped decision record", () => {
    expect(payload({ chainId: 5_042 })).toMatchObject({ chainId: 5_042 });
  });

  it("encrypts records with authenticated network scope and hides decision details", () => {
    const key = Buffer.alloc(32, 7).toString("base64url");
    const encrypted = encryptMorseDecision(payload(), key, "testnet");
    expect(encrypted).not.toContain(walletA);
    expect(encrypted).not.toContain("Too large for a new recipient.");
    expect(decryptMorseDecision(JSON.parse(encrypted), key, "testnet")).toEqual(payload());
    expect(() => decryptMorseDecision(JSON.parse(encrypted), key, "mainnet")).toThrow();

    const tampered = JSON.parse(encrypted) as { ciphertext: string };
    tampered.ciphertext = `${tampered.ciphertext[0] === "A" ? "B" : "A"}${tampered.ciphertext.slice(1)}`;
    expect(() => decryptMorseDecision(tampered, key, "testnet")).toThrow();
  });

  it("continues to read pre-encryption plaintext records", () => {
    expect(decodeMorseDecisionRecord(payload(), "", "testnet")).toEqual(payload());
  });

  it("rejects invalid Arc transaction hashes", () => {
    expect(() => validateMorseDecision({ ...payload(), arcTransactionHash: "0x1234" })).toThrow(/Invalid Morse/);
  });

  it("accepts older records without optional decision details", () => {
    const { features: _features, kind: _kind, ...older } = payload({
      features: { novelRecipient: true, amountRatio: 1, hour: 2, interactions: 0 },
      kind: "hard",
    });
    expect(validateMorseDecision(older)).toMatchObject({
      schemaVersion: 1,
      requestId: "request-1",
    });
  });
});

describe("Morse configuration", () => {
  it("defaults to disabled testnet and safe server-only values", () => {
    expect(getMorseConfig({})).toEqual({
      enabled: false,
      network: "testnet",
      privateKey: "",
      encryptionKey: "",
      publicationId: "",
      publisherCapId: "",
      collectionName: "decisions",
      timeoutMs: 60_000,
    });
  });

  it("rejects unsupported networks and unsafe timeout values", () => {
    expect(() => getMorseConfig({ MORSE_NETWORK: "devnet" })).toThrow(/MORSE_NETWORK/);
    expect(() => getMorseConfig({ MORSE_TIMEOUT_MS: "100" })).toThrow(/MORSE_TIMEOUT_MS/);
  });

  it("uses separate mainnet credentials and never falls back to testnet publication data", () => {
    expect(getMorseConfig({
      MORSE_ENABLED: "true",
      MORSE_PRIVATE_KEY: "testnet-key",
      MORSE_PUBLICATION_ID: "testnet-publication",
      MORSE_MAINNET_ENABLED: "true",
      MORSE_ENCRYPTION_KEY: "testnet-encryption-key",
    }, "mainnet")).toMatchObject({
      enabled: true,
      network: "mainnet",
      privateKey: "",
      encryptionKey: "",
      publicationId: "",
      publisherCapId: "",
    });
  });

  it("selects a dedicated encryption key for each Morse network", () => {
    expect(getMorseConfig({
      MORSE_ENCRYPTION_KEY: "testnet-key",
      MORSE_MAINNET_ENCRYPTION_KEY: "mainnet-key",
    }, "mainnet").encryptionKey).toBe("mainnet-key");
    expect(getMorseConfig({
      MORSE_ENCRYPTION_KEY: "testnet-key",
      MORSE_MAINNET_ENCRYPTION_KEY: "mainnet-key",
    }, "testnet").encryptionKey).toBe("testnet-key");
  });
});

describe("fake Morse repository", () => {
  it("isolates one wallet from another wallet", async () => {
    const repo = createFakeMorseRepository();
    await repo.publish(payload());
    await repo.publish(payload({ applicationWalletAddress: walletB, requestId: "request-b", recipient: `0x${"d".repeat(40)}` }));
    expect((await repo.list(walletA)).map((entry) => entry.payload.requestId)).toEqual(["request-1"]);
    expect((await repo.list(walletB)).map((entry) => entry.payload.requestId)).toEqual(["request-b"]);
    await expect(repo.read(walletA, 1)).rejects.toThrow(/not owned|not found/i);
  });

  it("returns the same receipt for an identical request id", async () => {
    const repo = createFakeMorseRepository();
    const first = await repo.publish(payload());
    const second = await repo.publish(payload());
    expect(second).toEqual(first);
    expect(repo.entries).toHaveLength(1);
  });

  it("fails explicitly on publish and read outages", async () => {
    await expect(createFakeMorseRepository({ failPublish: true }).publish(payload())).rejects.toThrow(/write unavailable/i);
    await expect(createFakeMorseRepository({ failRead: true }).list(walletA)).rejects.toThrow(/read unavailable/i);
  });

  it("returns an explicit timeout failure", async () => {
    await expect(createFakeMorseRepository({ timeoutMs: 0 }).publish(payload())).rejects.toBeInstanceOf(MorseTimeoutError);
  });

  it("never includes private-key fields in stored payloads or receipts", async () => {
    const repo = createFakeMorseRepository();
    const saved = await repo.publish(payload());
    const text = JSON.stringify({ ...saved, entries: repo.entries });
    expect(text).not.toContain("privateKey");
    expect(text).not.toContain("suiprivkey");
  });
});

describe("Morse Memory adapter", () => {
  it("stores and recalls the same wallet decisions without leaking across wallets", async () => {
    const repo = createFakeMorseRepository();
    const memA = createMorseMemLike(repo, walletA);
    const memB = createMorseMemLike(repo, walletB);
    const decision = {
      id: "arc-1",
      recipient: `0x${"c".repeat(40)}`,
      amount: 0.123456,
      reason: "Too large",
      ts: 1_700_000_000,
      features: { novelRecipient: true, amountRatio: 1, hour: 2, interactions: 0 },
      action: "deny" as const,
      source: "real" as const,
      kind: "soft" as const,
    };
    await memA.remember(`deny 0.123456 to ${decision.recipient}: Too large\nDECISION_JSON:${JSON.stringify(decision)}`);
    const loaded = await loadDecisions({ mem: memA });
    expect(loaded.decisions).toMatchObject([{
      id: "arc-1",
      kind: "soft",
      features: decision.features,
    }]);
    expect((await memB.recall({ query: "said-no decision" })).results).toHaveLength(0);
  });

  it("preserves the hard-denial kind when stored and recalled", async () => {
    const repo = createFakeMorseRepository();
    const mem = createMorseMemLike(repo, walletA);
    const decision = {
      id: "hard-arc",
      recipient: `0x${"d".repeat(40)}`,
      amount: 0.5,
      reason: "Never send to this address",
      ts: 1_700_000_000,
      features: { novelRecipient: true, amountRatio: 1, hour: 2, interactions: 0 },
      action: "deny" as const,
      source: "real" as const,
      kind: "hard" as const,
    };

    await mem.remember(`deny ${decision.amount} to ${decision.recipient}: ${decision.reason}\nDECISION_JSON:${JSON.stringify(decision)}`);

    const loaded = await loadDecisions({ mem });
    expect(loaded.decisions[0]).toMatchObject({ kind: "hard", features: decision.features });
  });
});
