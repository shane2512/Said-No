import {
  AccessPolicy,
  DefaultWalrusWriteAdapter,
  HttpAggregatorReadAdapter,
  KeypairAdapter,
  NotFoundError,
  RpcPublicationReader,
  toBlobObjectId,
  toSuiAddress,
} from "@arcadiasystems/morse-sdk";
import { bcs } from "@mysten/sui/bcs";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { WalrusClient } from "@mysten/walrus";
import { describe, expect, it, vi } from "vitest";
import {
  MORSE_DECISION_SCHEMA,
  LiveMorseRepository,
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
import { loadDecisions, saveDecision } from "@/lib/memory";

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

function liveConfig(network: "testnet" | "mainnet" = "testnet", timeoutMs = 30_000) {
  return {
    ...getMorseConfig({}, network),
    enabled: true,
    timeoutMs,
    privateKey: new Ed25519Keypair().getSecretKey(),
    encryptionKey: Buffer.alloc(32, 7).toString("base64url"),
    publicationId: `0x${"1".repeat(64)}`,
    publisherCapId: `0x${"2".repeat(64)}`,
  };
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
  it.each(["testnet", "mainnet"] as const)("uses the official %s Walrus relay and a bounded tip", async (network) => {
    const fromConfig = vi.spyOn(DefaultWalrusWriteAdapter, "fromConfig");
    const upload = vi.spyOn(DefaultWalrusWriteAdapter.prototype, "startBlobUpload")
      .mockRejectedValue(new Error("diagnostic stop"));
    const repository = new LiveMorseRepository(liveConfig(network));
    vi.spyOn(repository, "list").mockResolvedValue([]);
    try {
      await expect(repository.publish(payload())).rejects.toThrow(/diagnostic stop/);
      expect(fromConfig).toHaveBeenCalledOnce();
      expect(fromConfig).toHaveBeenCalledWith(expect.objectContaining({
        network,
        uploadRelay: expect.objectContaining({
          host: `https://upload-relay.${network}.walrus.space`,
          sendTip: { max: 100_000 },
          timeout: 30_000,
        }),
      }), expect.any(Ed25519Keypair));
    } finally {
      upload.mockRestore();
      fromConfig.mockRestore();
    }
  });

  it("reports the relay upload stage and aborts its request at the overall deadline", async () => {
    vi.useFakeTimers();
    const networkFetch = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
    );
    vi.stubGlobal("fetch", networkFetch);
    const fromConfig = vi.spyOn(DefaultWalrusWriteAdapter, "fromConfig");
    const upload = vi.spyOn(DefaultWalrusWriteAdapter.prototype, "startBlobUpload")
      .mockImplementation(async () => {
        const relayFetch = fromConfig.mock.calls[0]?.[0].uploadRelay?.fetch;
        await relayFetch?.("https://upload-relay.testnet.walrus.space/v1/blob-upload-relay", { method: "POST" });
        throw new Error("relay should have timed out");
      });
    const repository = new LiveMorseRepository(liveConfig("testnet", 1_000));
    vi.spyOn(repository, "list").mockResolvedValue([]);
    try {
      const failure = expect(repository.publish(payload())).rejects.toThrow("Walrus relay upload timed out.");
      await vi.advanceTimersByTimeAsync(1_000);
      await failure;
      expect(networkFetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    } finally {
      upload.mockRestore();
      fromConfig.mockRestore();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("defaults to disabled testnet and safe server-only values", () => {
    expect(getMorseConfig({})).toEqual({
      enabled: false,
      network: "testnet",
      privateKey: "",
      encryptionKey: "",
      publicationId: "",
      publisherCapId: "",
      collectionName: "decisions",
      useTestnetPublisher: false,
      timeoutMs: 60_000,
    });
  });

  it("only opts into publisher uploads on Testnet", () => {
    const env = { MORSE_TESTNET_USE_PUBLISHER: "true" };
    expect(getMorseConfig(env, "testnet").useTestnetPublisher).toBe(true);
    expect(getMorseConfig(env, "mainnet").useTestnetPublisher).toBe(false);
  });

  it("passes an explicit Mainnet relay tip limit to the live Walrus adapter", async () => {
    const env = { MORSE_MAINNET_MAX_RELAY_TIP_MIST: "2579480" };
    const config = getMorseConfig(env, "mainnet");
    expect(getMorseConfig(env, "testnet").mainnetMaxRelayTipMist).toBeUndefined();
    expect(() => getMorseConfig({ MORSE_MAINNET_MAX_RELAY_TIP_MIST: "-1" }, "mainnet")).toThrow(/non-negative/);
    const repository = new LiveMorseRepository({ ...liveConfig("mainnet"), mainnetMaxRelayTipMist: config.mainnetMaxRelayTipMist });
    const list = vi.spyOn(repository, "list").mockResolvedValue([]);
    const create = vi.spyOn(DefaultWalrusWriteAdapter, "fromConfig").mockImplementation(() => {
      throw new Error("stop before network");
    });
    try {
      await expect(repository.publish(payload({ chainId: 5_042 }))).rejects.toThrow("stop before network");
      expect(create.mock.calls[0]?.[0].uploadRelay).toMatchObject({
        host: "https://upload-relay.mainnet.walrus.space",
        sendTip: { max: 2_579_480 },
      });
    } finally {
      list.mockRestore();
      create.mockRestore();
    }
  });

  it.each([true, false])("requires the publisher blob to be owned by the signer (owned: %s)", async (owned) => {
    const config = { ...liveConfig(), useTestnetPublisher: true };
    const signer = Ed25519Keypair.fromSecretKey(config.privateKey).toSuiAddress();
    const blobObjectId = `0x${"3".repeat(64)}`;
    const blobId = Buffer.alloc(32, 4).toString("base64url");
    const fetchPublisher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ newlyCreated: { blobObject: { id: blobObjectId, blobId } } }),
    );
    vi.stubGlobal("fetch", fetchPublisher);
    const lookup = vi.spyOn(SuiGrpcClient.prototype, "getObject").mockResolvedValue({
      object: {
        objectId: blobObjectId,
        version: "1",
        digest: "test-object-digest",
        type: "0x1::blob::Blob",
        owner: { $kind: "AddressOwner", AddressOwner: owned ? signer : config.publisherCapId },
        content: undefined,
        previousTransaction: undefined,
        objectBcs: undefined,
        json: undefined,
        display: undefined,
      },
    });
    const simulate = vi.spyOn(KeypairAdapter.prototype, "simulateTransaction")
      .mockResolvedValue([[bcs.u64().serialize(7).toBytes()]]);
    const submit = vi.spyOn(KeypairAdapter.prototype, "signAndExecuteTransaction")
      .mockResolvedValue({ digest: "test-entry-digest", gasUsedMist: 0n, createdObjects: [], deletedObjects: [] });
    const repository = new LiveMorseRepository(config);
    vi.spyOn(repository, "list").mockResolvedValue([]);
    try {
      if (owned) {
        await expect(repository.publish(payload())).resolves.toMatchObject({ entryId: 7, blobId });
        expect(submit).toHaveBeenCalledOnce();
      } else {
        await expect(repository.publish(payload())).rejects.toThrow(/did not transfer the blob object/);
        expect(submit).not.toHaveBeenCalled();
      }
      expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ objectId: blobObjectId }));
      expect(fetchPublisher).toHaveBeenCalledOnce();
      const [url, request] = fetchPublisher.mock.calls[0]!;
      const publisherUrl = new URL(String(url));
      expect(publisherUrl.origin + publisherUrl.pathname).toBe("https://publisher.walrus-testnet.walrus.space/v1/blobs");
      expect(publisherUrl.searchParams.get("send_object_to")).toBe(signer);
      expect(request?.method).toBe("PUT");
      expect(new TextDecoder().decode(request?.body as Uint8Array)).not.toContain(payload().reason);
    } finally {
      submit.mockRestore();
      simulate.mockRestore();
      lookup.mockRestore();
      vi.unstubAllGlobals();
    }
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

  it("can explicitly share only the Testnet signer with Mainnet", () => {
    const env = {
      MORSE_MAINNET_USE_TESTNET_SIGNER: "true",
      MORSE_PRIVATE_KEY: "shared-signer",
      MORSE_MAINNET_PRIVATE_KEY: "other-signer",
      MORSE_PUBLICATION_ID: "testnet-publication",
      MORSE_MAINNET_PUBLICATION_ID: "mainnet-publication",
      MORSE_PUBLISHER_CAP_ID: "testnet-cap",
      MORSE_ENCRYPTION_KEY: "testnet-encryption",
      MORSE_MAINNET_ENCRYPTION_KEY: "mainnet-encryption",
    };
    expect(getMorseConfig(env, "mainnet")).toMatchObject({
      privateKey: "shared-signer",
      signerKeyName: "MORSE_PRIVATE_KEY",
      publicationId: "mainnet-publication",
      publisherCapId: "",
      encryptionKey: "mainnet-encryption",
    });
    expect(getMorseConfig(env, "testnet").privateKey).toBe("shared-signer");
    expect(getMorseConfig({ ...env, MORSE_PRIVATE_KEY: undefined }, "mainnet").privateKey).toBe("");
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

  it("includes the operation name in timeout errors", () => {
    expect(new MorseTimeoutError("Walrus direct storage").message).toBe("Walrus direct storage timed out.");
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
  it.each([609, 610, null])("handles expired, unavailable, and readable blobs (%s)", async (endEpoch) => {
    const blobObjectId = toBlobObjectId(`0x${"3".repeat(64)}`);
    const revision = {
      id: 0,
      blobRef: { kind: "blob" as const, blobObjectId },
      contentType: "application/json",
      encrypted: false,
      accessPolicy: AccessPolicy.Public,
      sealId: null,
      author: toSuiAddress(blobObjectId),
    };
    const readBlob = vi.spyOn(HttpAggregatorReadAdapter.prototype, "readBlobRef");
    if (endEpoch === null) readBlob.mockResolvedValue(new TextEncoder().encode(JSON.stringify(payload())));
    else readBlob.mockRejectedValue(new NotFoundError("blob", blobObjectId));
    const mocks = [
      vi.spyOn(RpcPublicationReader.prototype, "listEntries").mockResolvedValue({
        results: [{ id: 1, name: "decision", publicHead: 0, draftHead: null, revisions: [revision] }],
        nextCursor: null,
      }),
      vi.spyOn(RpcPublicationReader.prototype, "getRevision").mockResolvedValue(revision),
      readBlob,
      vi.spyOn(WalrusClient.prototype, "getBlobObject").mockResolvedValue({
        storage: { end_epoch: endEpoch ?? 610 },
        blob_id: "1",
      } as Awaited<ReturnType<WalrusClient["getBlobObject"]>>),
      vi.spyOn(WalrusClient.prototype, "systemState").mockResolvedValue({
        committee: { epoch: 609 },
      } as Awaited<ReturnType<WalrusClient["systemState"]>>),
    ];
    try {
      const listing = new LiveMorseRepository(liveConfig()).list(walletA);
      if (endEpoch === null) {
        await expect(listing).resolves.toMatchObject([{
          entryId: 1,
          blobId: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          walrusReadUrl: "https://aggregator.walrus-testnet.walrus.space/v1/blobs/AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        }]);
      } else if (endEpoch === 609) await expect(listing).resolves.toEqual([]);
      else await expect(listing).rejects.toThrow(/Morse\/Walrus read failed/);
    } finally {
      for (const mock of mocks) mock.mockRestore();
    }
  });

  it("preserves the target of a forget decision and its demo source", async () => {
    const repo = createFakeMorseRepository();
    const mem = createMorseMemLike(repo, walletA);
    const decision = {
      id: "forget-arc-1",
      recipient: `0x${"c".repeat(40)}`,
      amount: 0.5,
      reason: "Forgotten by the user",
      ts: 1_700_000_000,
      features: { novelRecipient: true, amountRatio: 1, hour: 2, interactions: 0 },
      action: "delete" as const,
      source: "demo" as const,
      kind: "soft" as const,
      target: "arc-1",
    };
    expect(await saveDecision(decision, { mem })).toEqual({ jobId: decision.id, blobId: "local-morse-1" });
    const loaded = await loadDecisions({ mem });
    expect(loaded.decisions).toMatchObject([decision]);
  });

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
