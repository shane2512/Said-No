import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccessPolicy, KeypairAdapter, RpcPublicationReader, morseConfig, toBlobObjectId, toPublicationId, toPublisherCapId, toSuiAddress } from "@arcadiasystems/morse-sdk";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { WalrusClient, type WriteBlobFlow } from "@mysten/walrus";
import { expect, it, vi } from "vitest";
import { encryptMorseDecision, getMorseConfig, LiveMorseRepository, type MorseDecisionPayload } from "@/lib/morse";
import { prepareMorseEntry } from "@/lib/morse-entry-transaction.mjs";
import { MorseSavePendingError, morseSaveStatus, withMorseCheckpoint } from "@/lib/morse-recovery";

const objectId = (digit: string) => `0x${digit.repeat(64)}`;

it("recognizes a pending save from a cached repository after a route reload", () => {
  const cachedError = new Error("Walrus upload is still pending.");
  cachedError.name = "MorseSavePendingError";
  expect(morseSaveStatus(cachedError)).toEqual({
    status: 202, pending: true, detail: "Walrus upload is still pending.",
  });
  expect(morseSaveStatus(new Error("Walrus upload is still pending."))).toBeUndefined();
});

it("prepares the real SDK entry transaction only after a successful simulation", async () => {
  const args = {
    publicationId: toPublicationId(objectId("1")),
    publisherCapId: toPublisherCapId(objectId("2")),
    blobObjectId: toBlobObjectId(objectId("3")),
    collectionName: "decisions",
    name: "said-no-decision",
    contentType: "application/json",
  };
  const address = toSuiAddress(objectId("4"));
  const simulateTransaction = vi.fn().mockResolvedValue([[new Uint8Array(8)]]);
  const tx = await prepareMorseEntry({ address, simulateTransaction }, morseConfig({ network: "testnet" }), args);
  expect(simulateTransaction).toHaveBeenCalledWith(tx, undefined);
  expect(tx.getData().commands).toHaveLength(1);
  simulateTransaction.mockRejectedValueOnce(new Error("simulation rejected"));
  await expect(prepareMorseEntry({ address, simulateTransaction }, morseConfig({ network: "testnet" }), args))
    .rejects.toThrow("simulation rejected");
});

it("keeps the same encrypted bytes and Walrus registration after a relay failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "said-no-morse-"));
  const signer = new Ed25519Keypair();
  const config = {
    ...getMorseConfig({}, "testnet"),
    enabled: true,
    privateKey: signer.getSecretKey(),
    encryptionKey: Buffer.alloc(32, 1).toString("base64url"),
    publicationId: objectId("1"),
    publisherCapId: objectId("2"),
    testnetRecoveryDir: directory,
  };
  const payload: MorseDecisionPayload = {
    schemaVersion: 1, applicationWalletAddress: `0x${"a".repeat(40)}`, chainId: 5_042_002,
    decision: "deny", reason: "Example diagnostic reason", recipient: `0x${"b".repeat(40)}`,
    amountAtomic: "1", displayAmount: "0.000001", timestamp: 1, verdictLevel: "normal",
    score: 0, requestId: "retry-id",
  };
  const encrypted = encryptMorseDecision(payload, config.encryptionKey, "testnet");
  const registered = {
    step: "registered" as const, blobId: "diagnostic-blob", blobObjectId: objectId("3"),
    txDigest: "diagnostic-digest", nonce: "diagnostic-nonce",
  };
  try {
    const scope = [signer.toSuiAddress(), config.publicationId, config.collectionName, payload.applicationWalletAddress, payload.requestId];
    await withMorseCheckpoint(directory, scope, async (_, save) => save({ encrypted, registered }));
    const [checkpoint] = await readdir(directory);
    const raw = await readFile(join(directory, checkpoint), "utf8");
    expect(raw).not.toContain(payload.reason);
    vi.spyOn(WalrusClient.prototype, "getBlobObject").mockResolvedValue({
      certified_epoch: null, storage: { end_epoch: 5 },
    } as Awaited<ReturnType<WalrusClient["getBlobObject"]>>);
    vi.spyOn(WalrusClient.prototype, "systemState").mockResolvedValue({
      committee: { epoch: 4 },
    } as Awaited<ReturnType<WalrusClient["systemState"]>>);
    const upload = vi.fn().mockRejectedValue(new Error("relay unavailable"));
    const flow = vi.spyOn(WalrusClient.prototype, "writeBlobFlow").mockReturnValue({
      encode: vi.fn(), upload,
    } as unknown as WriteBlobFlow);
    await expect(new LiveMorseRepository(config).publish(payload)).rejects.toBeInstanceOf(MorseSavePendingError);
    await expect(new LiveMorseRepository(config).publish({ ...payload, timestamp: 2 }))
      .rejects.toThrow("Walrus relay upload");
    expect(flow.mock.calls).toEqual([
      [{ blob: new TextEncoder().encode(encrypted), resume: registered }],
      [{ blob: new TextEncoder().encode(encrypted), resume: registered }],
    ]);
    expect(await readFile(join(directory, checkpoint), "utf8")).toBe(raw);

    const uploaded = {
      step: "uploaded", blobId: registered.blobId, blobObjectId: registered.blobObjectId,
      txDigest: registered.txDigest, certificate: "diagnostic-certificate",
    };
    upload.mockResolvedValueOnce(uploaded);
    flow.mockImplementation(({ resume }) => (resume?.step === "uploaded" ? {
      async *run() {
        yield { step: "certified", blobObject: { certified_epoch: 4 } };
      },
    } : { encode: vi.fn(), upload }) as unknown as WriteBlobFlow);
    const frozen = new Transaction();
    frozen.setSender(signer.toSuiAddress());
    frozen.setGasPrice(1);
    frozen.setGasBudget(100);
    frozen.setGasPayment([{ objectId: objectId("4"), version: "1", digest: "1".repeat(32) }]);
    const bytes = await frozen.build();
    vi.spyOn(Transaction.prototype, "build").mockResolvedValue(bytes);
    vi.spyOn(KeypairAdapter.prototype, "simulateTransaction").mockResolvedValue([[new Uint8Array(8)]]);
    const lookup = vi.spyOn(SuiGrpcClient.prototype, "getTransaction").mockResolvedValue({
      $kind: "Transaction", Transaction: { digest: await frozen.getDigest() },
    } as Awaited<ReturnType<SuiGrpcClient["getTransaction"]>>);
    const submit = vi.spyOn(SuiGrpcClient.prototype, "signAndExecuteTransaction");
    const scan = vi.spyOn(RpcPublicationReader.prototype, "scanEntries").mockImplementationOnce(async function* () {});
    await expect(new LiveMorseRepository(config).publish(payload)).rejects.toThrow("Morse entry confirmation");
    scan.mockImplementationOnce(async function* () {
      yield {
        id: 12, name: "said-no-decision", publicHead: 0, draftHead: null,
        revisions: [{
          id: 0, blobRef: { kind: "blob", blobObjectId: toBlobObjectId(registered.blobObjectId) },
          contentType: "application/json", encrypted: false, accessPolicy: AccessPolicy.Public,
          sealId: null, author: toSuiAddress(signer.toSuiAddress()),
        }],
      };
    });
    await expect(new LiveMorseRepository(config).publish(payload)).resolves.toMatchObject({
      entryId: 12, blobId: registered.blobId,
    });
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(3);
  } finally {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  }
});
