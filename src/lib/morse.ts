import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { TransactionError } from "@mysten/sui/client";
import { blobIdFromInt, WalrusClient } from "@mysten/walrus";
import {
  DefaultWalrusWriteAdapter,
  HttpAggregatorReadAdapter,
  HttpPublisherWriteAdapter,
  KeypairAdapter,
  NotFoundError,
  RpcPublicationReader,
  StorageMode,
  addEntry,
  addEntryFromBytes,
  createCollection,
  createPublication,
  morseConfig,
  toPublicationId,
  toPublisherCapId,
  toBlobObjectId,
} from "@arcadiasystems/morse-sdk";
import { parseUsdcAmount } from "./arc-amount";
import { prepareMorseEntry } from "./morse-entry-transaction.mjs";
import { morseSignerKeyName } from "./morse-signer-config.mjs";
import { MorseSaveExpiredError, MorseSavePendingError, withMorseCheckpoint } from "./morse-recovery";
import type { ArcNetwork } from "./arc-config";
import type { Decision } from "./types";

export const MORSE_DECISION_SCHEMA = 1;
const MORSE_ENCRYPTION_FORMAT = "said-no-encrypted";
const morseEncryptedRecordSchema = z.object({
  format: z.literal(MORSE_ENCRYPTION_FORMAT),
  version: z.literal(1),
  algorithm: z.literal("AES-256-GCM"),
  iv: z.string().min(1),
  authTag: z.string().min(1),
  ciphertext: z.string().min(1),
}).strict();

export const morseDecisionSchema = z.object({
  schemaVersion: z.literal(MORSE_DECISION_SCHEMA),
  applicationWalletAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  chainId: z.union([z.literal(5_042_002), z.literal(5_042)]),
  decision: z.enum(["deny", "approve", "override", "delete"]),
  reason: z.string().min(1).max(500),
  recipient: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  amountAtomic: z.string().regex(/^[0-9]+$/).refine((value) => /^[0-9]+$/.test(value) && BigInt(value) > 0n),
  displayAmount: z.string().regex(/^(0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$/),
  timestamp: z.number().int().positive(),
  verdictLevel: z.enum(["normal", "reminder", "reflection", "hold"]),
  score: z.number().finite().min(0).max(1),
  features: z.object({
    novelRecipient: z.boolean(),
    amountRatio: z.number().finite(),
    hour: z.number().int().min(0).max(23),
    interactions: z.number().int().min(0),
  }).optional(),
  kind: z.enum(["hard", "soft", "context"]).optional(),
  source: z.enum(["real", "seeded", "demo"]).optional(),
  target: z.string().min(1).max(100).optional(),
  arcTransactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional(),
  requestId: z.string().min(1).max(100),
}).strict();

export type MorseDecisionPayload = z.infer<typeof morseDecisionSchema>;

export type MorseReceipt = {
  entryId: number;
  blobId: string;
  publicationId: string;
  collectionName: string;
  walrusReadUrl: string;
};

export type MorseStoredEntry = MorseReceipt & { payload: MorseDecisionPayload };

export interface MorseRepository {
  publish(payload: MorseDecisionPayload): Promise<MorseReceipt>;
  list(applicationWalletAddress: string): Promise<MorseStoredEntry[]>;
  read(applicationWalletAddress: string, entryId: number): Promise<MorseStoredEntry>;
}

export class MorseTimeoutError extends Error {
  constructor(operation = "Morse/Walrus operation") {
    super(`${operation} timed out.`);
    this.name = "MorseTimeoutError";
  }
}

export type MorseConfig = {
  enabled: boolean;
  network: "testnet" | "mainnet";
  privateKey: string;
  signerKeyName?: "MORSE_PRIVATE_KEY" | "MORSE_MAINNET_PRIVATE_KEY";
  encryptionKey: string;
  publicationId: string;
  publisherCapId: string;
  collectionName: string;
  useTestnetPublisher: boolean;
  testnetRecoveryDir?: string;
  mainnetMaxRelayTipMist?: number;
  timeoutMs: number;
};

export function getMorseConfig(
  env: Record<string, string | undefined> = process.env,
  network?: ArcNetwork,
): MorseConfig {
  const configuredNetwork = env.MORSE_NETWORK?.trim();
  if (!network && configuredNetwork && configuredNetwork !== "testnet" && configuredNetwork !== "mainnet") {
    throw new Error("MORSE_NETWORK must be testnet or mainnet.");
  }
  const selectedNetwork = network ?? (configuredNetwork === "mainnet" ? "mainnet" : "testnet");
  const timeout = env.MORSE_TIMEOUT_MS?.trim();
  const timeoutMs = timeout ? Number(timeout) : 60_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 300_000) {
    throw new Error("MORSE_TIMEOUT_MS must be an integer from 1000 to 300000.");
  }
  const prefix = selectedNetwork === "mainnet" ? "MORSE_MAINNET" : "MORSE";
  const signerKeyName = morseSignerKeyName(env, selectedNetwork);
  const relayTip = selectedNetwork === "mainnet" ? env.MORSE_MAINNET_MAX_RELAY_TIP_MIST?.trim() : undefined;
  const mainnetMaxRelayTipMist = relayTip ? Number(relayTip) : undefined;
  if (relayTip && (!/^\d+$/.test(relayTip) || !Number.isSafeInteger(mainnetMaxRelayTipMist))) {
    throw new Error("MORSE_MAINNET_MAX_RELAY_TIP_MIST must be a non-negative safe integer in MIST.");
  }
  return {
    enabled: env[`${prefix}_ENABLED`] === "true",
    network: selectedNetwork,
    privateKey: (env[signerKeyName] ?? "").trim(),
    ...(selectedNetwork === "mainnet" && signerKeyName === "MORSE_PRIVATE_KEY" ? { signerKeyName } : {}),
    encryptionKey: (env[`${prefix}_ENCRYPTION_KEY`] ?? "").trim(),
    publicationId: (env[`${prefix}_PUBLICATION_ID`] ?? "").trim(),
    publisherCapId: (env[`${prefix}_PUBLISHER_CAP_ID`] ?? "").trim(),
    collectionName: (env[`${prefix}_COLLECTION_NAME`] ?? "decisions").trim() || "decisions",
    useTestnetPublisher: selectedNetwork === "testnet" && env.MORSE_TESTNET_USE_PUBLISHER === "true",
    ...(selectedNetwork === "testnet" && env.MORSE_TESTNET_RECOVERY_DIR?.trim()
      ? { testnetRecoveryDir: env.MORSE_TESTNET_RECOVERY_DIR.trim() }
      : {}),
    ...(mainnetMaxRelayTipMist !== undefined ? { mainnetMaxRelayTipMist } : {}),
    timeoutMs,
  };
}

function getMorseUploadRelayConfig(network: ArcNetwork, timeoutMs: number, maxTipMist = 100_000) {
  return {
    host: `https://upload-relay.${network}.walrus.space`,
    sendTip: { max: maxTipMist },
    timeout: timeoutMs,
  };
}

export function validateMorseDecision(payload: unknown): MorseDecisionPayload {
  const parsed = morseDecisionSchema.safeParse(payload);
  if (!parsed.success) throw new Error("Invalid Morse decision payload.");
  return parsed.data;
}

function morseEncryptionKeyBytes(value: string): Buffer {
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== value) {
    throw new Error("Morse encryption keys must be 32 bytes encoded as base64url.");
  }
  return key;
}

export function isEncryptedMorseRecord(value: unknown): boolean {
  return typeof value === "object" && value !== null && "format" in value &&
    value.format === MORSE_ENCRYPTION_FORMAT;
}

export function encryptMorseDecision(
  payload: MorseDecisionPayload,
  encryptionKey: string,
  network: ArcNetwork,
): string {
  const valid = validateMorseDecision(payload);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", morseEncryptionKeyBytes(encryptionKey), iv);
  cipher.setAAD(Buffer.from(`said-no:morse:v1:${network}`));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(valid), "utf8"),
    cipher.final(),
  ]);
  return JSON.stringify({
    format: MORSE_ENCRYPTION_FORMAT,
    version: 1,
    algorithm: "AES-256-GCM",
    iv: iv.toString("base64url"),
    authTag: cipher.getAuthTag().toString("base64url"),
    ciphertext: encrypted.toString("base64url"),
  });
}

export function decryptMorseDecision(
  record: unknown,
  encryptionKey: string,
  network: ArcNetwork,
): MorseDecisionPayload {
  const parsed = morseEncryptedRecordSchema.safeParse(record);
  if (!parsed.success) throw new Error("Invalid encrypted Morse decision record.");
  const iv = Buffer.from(parsed.data.iv, "base64url");
  const authTag = Buffer.from(parsed.data.authTag, "base64url");
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid encrypted Morse decision parameters.");
  }
  const decipher = createDecipheriv("aes-256-gcm", morseEncryptionKeyBytes(encryptionKey), iv);
  decipher.setAAD(Buffer.from(`said-no:morse:v1:${network}`));
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(parsed.data.ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return validateMorseDecision(JSON.parse(plaintext));
}

export function decodeMorseDecisionRecord(
  record: unknown,
  encryptionKey: string,
  network: ArcNetwork,
): MorseDecisionPayload {
  return isEncryptedMorseRecord(record)
    ? decryptMorseDecision(record, encryptionKey, network)
    : validateMorseDecision(record);
}

function walrusReadUrl(network: "testnet" | "mainnet", blobId: string): string {
  return network === "testnet"
    ? `https://aggregator.walrus-testnet.walrus.space/v1/blobs/${encodeURIComponent(blobId)}`
    : `https://aggregator.walrus-mainnet.walrus.space/v1/blobs/${encodeURIComponent(blobId)}`;
}

async function withMorseTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operation: string | (() => string) = "Morse/Walrus operation",
  controller?: AbortController,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new MorseTimeoutError(typeof operation === "function" ? operation() : operation);
      reject(error);
      controller?.abort(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function safeMorseError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/suiprivkey1[0-9a-z]+/gi, "[redacted Sui key]").slice(0, 200);
}

export function createFakeMorseRepository(options: { failPublish?: boolean; failRead?: boolean; timeoutMs?: number } = {}): MorseRepository & { entries: MorseStoredEntry[] } {
  const entries: MorseStoredEntry[] = [];
  const byRequest = new Map<string, MorseReceipt>();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const fake = {
    entries,
    async publish(payload: MorseDecisionPayload): Promise<MorseReceipt> {
      const valid = validateMorseDecision(payload);
      if (options.failPublish) throw new Error("Morse write unavailable.");
      const key = `${valid.applicationWalletAddress}:${valid.requestId}`;
      const existing = byRequest.get(key);
      if (existing) return existing;
      if (timeoutMs === 0) throw new MorseTimeoutError();
      const entryId = entries.length;
      const blobId = `local-morse-${entryId + 1}`;
      const receipt: MorseReceipt = {
        entryId,
        blobId,
        publicationId: "local-publication",
        collectionName: "decisions",
        walrusReadUrl: `local://blob/${blobId}`,
      };
      entries.push({ ...receipt, payload: valid });
      byRequest.set(key, receipt);
      return receipt;
    },
    async list(applicationWalletAddress: string): Promise<MorseStoredEntry[]> {
      if (options.failRead) throw new Error("Morse read unavailable.");
      if (timeoutMs === 0) throw new MorseTimeoutError();
      return entries
        .filter((entry) => entry.payload.applicationWalletAddress.toLowerCase() === applicationWalletAddress.toLowerCase())
        .map((entry) => ({ ...entry }));
    },
    async read(applicationWalletAddress: string, entryId: number): Promise<MorseStoredEntry> {
      const entry = (await fake.list(applicationWalletAddress)).find((item) => item.entryId === entryId);
      if (!entry) throw new Error("Morse entry not found or not owned by this wallet.");
      return entry;
    },
  };
  return fake;
}

export class LiveMorseRepository implements MorseRepository {
  private readonly config: MorseConfig;
  private readonly client: SuiGrpcClient;
  private readonly keypair: Ed25519Keypair;
  private readonly adapter: KeypairAdapter;
  private readonly morse: ReturnType<typeof morseConfig>;
  private readonly reader: RpcPublicationReader;
  private readonly walrusReader: HttpAggregatorReadAdapter;
  private readonly walrusState: WalrusClient;
  private readonly byRequest = new Map<string, MorseReceipt>();

  constructor(config: MorseConfig) {
    if (!config.enabled) throw new Error("Morse live integration is disabled.");
    const signerKeyName = config.signerKeyName ?? morseSignerKeyName({}, config.network);
    if (!config.privateKey) throw new Error(`${signerKeyName} is required for live Morse writes.`);
    const encryptionKeyName = config.network === "mainnet" ? "MORSE_MAINNET_ENCRYPTION_KEY" : "MORSE_ENCRYPTION_KEY";
    if (!config.encryptionKey) throw new Error(`${encryptionKeyName} is required for encrypted Morse storage.`);
    morseEncryptionKeyBytes(config.encryptionKey);
    if (!config.publicationId || !config.publisherCapId) {
      const prefix = config.network === "mainnet" ? "MORSE_MAINNET" : "MORSE";
      throw new Error(`${prefix}_PUBLICATION_ID and ${prefix}_PUBLISHER_CAP_ID are required for live Morse writes.`);
    }
    this.config = config;
    this.morse = morseConfig({ network: config.network });
    this.client = new SuiGrpcClient({ network: config.network, baseUrl: this.morse.rpcUrl });
    this.keypair = Ed25519Keypair.fromSecretKey(config.privateKey);
    this.adapter = KeypairAdapter.fromSecretKey(config.privateKey, this.client);
    this.reader = RpcPublicationReader.fromMorseConfig(this.morse, this.client);
    this.walrusReader = HttpAggregatorReadAdapter.fromMorseConfig(this.morse, this.client);
    this.walrusState = new WalrusClient({ network: config.network, suiClient: this.client });
  }

  async publish(payload: MorseDecisionPayload): Promise<MorseReceipt> {
    const valid = validateMorseDecision(payload);
    if (this.config.network === "testnet" && this.config.testnetRecoveryDir && !this.config.useTestnetPublisher) {
      return this.resumeTestnetSave(valid, this.config.testnetRecoveryDir);
    }
    const key = `${valid.applicationWalletAddress}:${valid.requestId}`;
    const existing = this.byRequest.get(key);
    if (existing) return existing;

    const liveEntries = await this.list(valid.applicationWalletAddress);
    const duplicate = liveEntries.find((entry) => entry.payload.requestId === valid.requestId);
    if (duplicate) {
      this.byRequest.set(key, duplicate);
      return duplicate;
    }

    try {
      const controller = new AbortController();
      let stage = "Walrus blob preparation";
      const bytes = new TextEncoder().encode(
        encryptMorseDecision(valid, this.config.encryptionKey, this.config.network),
      );
      const entry = await withMorseTimeout(
        this.uploadAndAddEntry(bytes, controller.signal, (operation) => { stage = operation; }),
        this.config.timeoutMs,
        () => stage,
        controller,
      );
      const receipt: MorseReceipt = {
        entryId: entry.entryId,
        blobId: entry.blobId,
        publicationId: this.config.publicationId,
        collectionName: this.config.collectionName,
        walrusReadUrl: walrusReadUrl(this.config.network, entry.blobId),
      };
      this.byRequest.set(key, receipt);
      return receipt;
    } catch (error) {
      if (error instanceof MorseTimeoutError) throw error;
      throw new Error(`Morse/Walrus write failed: ${safeMorseError(error)}`);
    }
  }

  private async resumeTestnetSave(payload: MorseDecisionPayload, directory: string): Promise<MorseReceipt> {
    const controller = new AbortController();
    const { signal } = controller;
    const publicationId = toPublicationId(this.config.publicationId);
    const collectionName = this.config.collectionName;
    const owner = this.keypair.toSuiAddress();
    const scope = [owner, publicationId, collectionName, payload.applicationWalletAddress.toLowerCase(), payload.requestId];
    let stage = "checkpoint lookup";
    let relayAttempt: { headersReceived: boolean; status?: number } | undefined;
    const work = withMorseCheckpoint(directory, scope, async (previous, save) => {
      signal.throwIfAborted();
      const state = previous ?? { encrypted: encryptMorseDecision(payload, this.config.encryptionKey, "testnet") };
      if (previous) {
        const original = decryptMorseDecision(JSON.parse(state.encrypted), this.config.encryptionKey, "testnet");
        if (original.decision !== payload.decision || original.reason !== payload.reason ||
            original.recipient !== payload.recipient || original.amountAtomic !== payload.amountAtomic ||
            original.target !== payload.target || original.arcTransactionHash !== payload.arcTransactionHash) {
          throw new Error("This save ID belongs to a different decision.");
        }
      }
      const walrus = new WalrusClient({
        network: "testnet", suiClient: this.client,
        uploadRelay: {
          ...getMorseUploadRelayConfig("testnet", this.config.timeoutMs),
          fetch: async (input, init) => {
            const upload = init?.method === "POST" ? { headersReceived: false, status: undefined as number | undefined } : undefined;
            if (upload) relayAttempt = upload;
            const response = await fetch(input, {
              ...init,
              signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal,
            });
            if (upload) {
              upload.headersReceived = true;
              upload.status = response.status;
            }
            return response;
          },
        },
      });
      const blob = new TextEncoder().encode(state.encrypted);
      const registrationOptions = { epochs: 3, deletable: true, owner };
      if (!state.registered) {
        if (!state.registration) {
          stage = "Walrus registration preparation";
          const flow = walrus.writeBlobFlow({ blob });
          const encoded = await flow.encode();
          const tx = flow.register(registrationOptions);
          state.registration = {
            transaction: await this.prepareTransaction(tx, signal),
            blobId: encoded.blobId,
            nonce: encoded.nonce,
          };
          await save(state);
        }
        stage = "Walrus registration";
        const registration = state.registration;
        const result = await this.sendPreparedTransaction(registration.transaction, signal);
        if (result.$kind === "FailedTransaction") {
          delete state.registration;
          await save(state);
          stage = "registration rejected";
          throw new Error("Walrus registration failed on Sui Testnet.");
        }
        const created = result.Transaction.effects.changedObjects
          .filter((change) => change.idOperation === "Created")
          .map((change) => change.objectId);
        const [blobType, { objects }] = await Promise.all([
          walrus.getBlobType(),
          this.client.core.getObjects({ objectIds: created, signal }),
        ]);
        const object = objects.find((item) => !(item instanceof Error) && item.type === blobType);
        if (!object || object instanceof Error) throw new MorseSavePendingError(stage);
        state.registered = {
          step: "registered",
          blobId: registration.blobId,
          nonce: registration.nonce,
          blobObjectId: object.objectId,
          txDigest: result.Transaction.digest,
        };
        delete state.registration;
        await save(state);
      }
      const { blobId, blobObjectId } = state.registered;
      const receipt = (entryId: number): MorseReceipt => ({
        entryId, blobId, publicationId, collectionName, walrusReadUrl: walrusReadUrl("testnet", blobId),
      });
      if (state.entryId !== undefined) return receipt(state.entryId);

      if (!state.entryTransaction) {
        stage = "Walrus certification lookup";
        const [object, system] = await Promise.all([walrus.getBlobObject(blobObjectId), walrus.systemState()]);
        if (object.storage.end_epoch <= system.committee.epoch) {
          throw new MorseSaveExpiredError();
        }
        if (object.certified_epoch === null) {
          if (!state.uploaded) {
            stage = "Walrus relay upload";
            const flow = walrus.writeBlobFlow({ blob, resume: state.registered });
            await flow.encode();
            signal.throwIfAborted();
            state.uploaded = await flow.upload({ deletable: true, signal });
            await save(state);
          }
          stage = "Walrus certification";
          const flow = walrus.writeBlobFlow({ blob, resume: state.uploaded });
          signal.throwIfAborted();
          for await (const step of flow.run({ ...registrationOptions, signer: this.keypair, signal })) {
            if (step.step !== "certified" || step.blobObject.certified_epoch === null) {
              throw new MorseSavePendingError(stage);
            }
          }
        }
        stage = "Morse entry simulation";
        signal.throwIfAborted();
        const tx = await prepareMorseEntry(this.adapter, this.morse, {
          publicationId,
          publisherCapId: toPublisherCapId(this.config.publisherCapId),
          collectionName,
          name: "said-no-decision",
          contentType: "application/json",
          blobObjectId: toBlobObjectId(blobObjectId),
          signal,
        });
        state.entryTransaction = await this.prepareTransaction(tx, signal);
        await save(state);
      }

      stage = "Morse entry transaction";
      const result = await this.sendPreparedTransaction(state.entryTransaction, signal);
      if (result.$kind === "FailedTransaction") {
        delete state.entryTransaction;
        await save(state);
        stage = "entry rejected";
        throw new Error("Morse entry transaction failed on Sui Testnet.");
      }
      // The SDK's simulated entry ID can differ from the ID actually assigned by Move.
      stage = "Morse entry confirmation";
      for await (const entry of this.reader.scanEntries(publicationId, collectionName, { signal })) {
        const revision = entry.revisions.find((item) => item.id === entry.publicHead);
        if (revision?.blobRef.kind === "blob" && revision.blobRef.blobObjectId === blobObjectId) {
          state.entryId = entry.id;
          delete state.entryTransaction;
          delete state.uploaded;
          await save(state);
          return receipt(entry.id);
        }
      }
      throw new MorseSavePendingError(stage);
    });
    try {
      return await withMorseTimeout(work, Math.min(this.config.timeoutMs, 50_000), () => stage, controller);
    } catch (error) {
      if (error instanceof MorseTimeoutError ||
          ["Walrus registration", "Walrus relay upload", "Walrus certification", "Morse entry transaction", "Morse entry confirmation"].includes(stage)) {
        const detail = stage !== "Walrus relay upload" ? "" : relayAttempt?.headersReceived
          ? `The official relay responded with HTTP ${relayAttempt.status} before certification.`
          : relayAttempt
            ? "The official relay did not return an HTTP response."
            : "The upload stopped before the request reached the relay.";
        throw new MorseSavePendingError(stage, detail);
      }
      if (error instanceof MorseSavePendingError || error instanceof MorseSaveExpiredError) throw error;
      throw new Error(`Morse/Walrus write failed: ${safeMorseError(error)}`);
    }
  }

  private async prepareTransaction(tx: Transaction, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    const bytes = await tx.build({ client: this.client });
    signal.throwIfAborted();
    return Buffer.from(bytes).toString("base64");
  }

  private async sendPreparedTransaction(transaction: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const bytes = Buffer.from(transaction, "base64");
    const digest = await Transaction.from(bytes).getDigest();
    try {
      return await this.client.getTransaction({ digest, include: { effects: true }, signal });
    } catch (error) {
      if (!(error instanceof TransactionError) || error.reason !== "notFound") throw error;
    }
    signal.throwIfAborted();
    // Reusing the fully built transaction preserves its digest if submission was ambiguous.
    const result = await this.client.signAndExecuteTransaction({
      transaction: bytes, signer: this.keypair, include: { effects: true }, signal,
    });
    if (result.$kind === "FailedTransaction") return result;
    return this.client.waitForTransaction({ result, include: { effects: true }, signal });
  }

  private async uploadAndAddEntry(bytes: Uint8Array, signal: AbortSignal, setStage: (operation: string) => void) {
    const entryArgs = {
      publicationId: toPublicationId(this.config.publicationId),
      publisherCapId: toPublisherCapId(this.config.publisherCapId),
      collectionName: this.config.collectionName,
      name: "said-no-decision",
      contentType: "application/json",
      signal,
    };
    const upload = { epochs: 3, deletable: true, signal };
    if (this.config.network === "testnet" && this.config.useTestnetPublisher) {
      setStage("Walrus Testnet publisher upload and certification");
      const publisher = HttpPublisherWriteAdapter.fromConfig({
        publisherUrl: "https://publisher.walrus-testnet.walrus.space",
        ownerAddress: this.adapter.address,
      });
      const blob = await publisher.uploadBlob(bytes, upload);
      setStage("Sui blob ownership lookup");
      const { object } = await this.client.getObject({ objectId: blob.blobObjectId, signal });
      if (object.owner.$kind !== "AddressOwner" || object.owner.AddressOwner !== this.adapter.address) {
        throw new Error("Walrus Testnet publisher did not transfer the blob object to the Morse signer.");
      }
      signal.throwIfAborted();
      setStage("Morse entry transaction");
      const entry = await addEntry(this.adapter, this.morse, { ...entryArgs, blobObjectId: blob.blobObjectId });
      return { entryId: entry.entryId, blobId: blob.blobId };
    }

    setStage("Walrus blob preparation or Sui registration");
    const walrus = DefaultWalrusWriteAdapter.fromConfig({
      network: this.config.network,
      suiClient: this.client,
      uploadRelay: {
        ...getMorseUploadRelayConfig(
          this.config.network, this.config.timeoutMs,
          this.config.network === "mainnet" ? this.config.mainnetMaxRelayTipMist : undefined,
        ),
        fetch: async (input, init) => {
          const isUpload = init?.method === "POST";
          setStage(isUpload ? "Walrus relay upload" : "Walrus relay tip lookup");
          const response = await fetch(input, {
            ...init,
            signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal,
          });
          if (!isUpload && response.ok) setStage("Walrus blob Sui registration");
          return response;
        },
      },
    }, this.keypair);
    return addEntryFromBytes(this.adapter, this.morse, {
      ...entryArgs,
      walrus,
      bytes,
      upload,
      onProgress: ({ phase }) => {
        if (phase === "submitting") {
          signal.throwIfAborted();
          setStage("Walrus certification and Morse entry transaction");
        }
      },
    });
  }

  async list(applicationWalletAddress: string): Promise<MorseStoredEntry[]> {
    const normalized = applicationWalletAddress.toLowerCase();
    const publicationId = toPublicationId(this.config.publicationId);
    try {
      const entries = await withMorseTimeout(
        this.reader.listEntries(publicationId, this.config.collectionName, { limit: 100 }),
        this.config.timeoutMs,
        "Morse entry listing",
      );
      const stored: MorseStoredEntry[] = [];
      for (const entry of entries.results) {
        const revisionId = entry.publicHead ?? entry.revisions.at(-1)?.id;
        if (revisionId === undefined) continue;
        const revision = await withMorseTimeout(
          this.reader.getRevision(publicationId, this.config.collectionName, entry.id, revisionId),
          this.config.timeoutMs,
          "Morse entry revision lookup",
        );
        let bytes: Uint8Array;
        try {
          bytes = await withMorseTimeout(
            this.walrusReader.readBlobRef(revision.blobRef),
            this.config.timeoutMs,
            "Walrus blob download",
          );
        } catch (error) {
          if (!(error instanceof NotFoundError) || revision.blobRef.kind !== "blob") throw error;
          const [blob, state] = await withMorseTimeout(
            Promise.all([
              this.walrusState.getBlobObject(revision.blobRef.blobObjectId),
              this.walrusState.systemState(),
            ]),
            this.config.timeoutMs,
            "Walrus blob expiration check",
          );
          if (blob && blob.storage.end_epoch <= state.committee.epoch) continue;
          throw error;
        }
        let record: unknown;
        try {
          record = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        } catch {
          continue;
        }
        let payload: MorseDecisionPayload;
        if (isEncryptedMorseRecord(record)) {
          try {
            payload = decryptMorseDecision(record, this.config.encryptionKey, this.config.network);
          } catch {
            throw new Error("Could not decrypt an encrypted Morse decision. Check the network encryption key.");
          }
        } else {
          const legacy = morseDecisionSchema.safeParse(record);
          if (!legacy.success) continue;
          payload = legacy.data;
        }
        if (payload.applicationWalletAddress.toLowerCase() !== normalized) continue;
        let blobId = "";
        if (revision.blobRef.kind === "blob") {
          const blob = await withMorseTimeout(
            this.walrusState.getBlobObject(revision.blobRef.blobObjectId),
            this.config.timeoutMs,
            "Sui blob object lookup",
          );
          if (blob) blobId = blobIdFromInt(BigInt(blob.blob_id));
        }
        stored.push({
          entryId: entry.id,
          blobId,
          publicationId: this.config.publicationId,
          collectionName: this.config.collectionName,
          walrusReadUrl: blobId ? walrusReadUrl(this.config.network, blobId) : "",
          payload,
        });
      }
      return stored;
    } catch (error) {
      if (error instanceof MorseTimeoutError) throw error;
      throw new Error(`Morse/Walrus read failed: ${safeMorseError(error)}`);
    }
  }

  async read(applicationWalletAddress: string, entryId: number): Promise<MorseStoredEntry> {
    const entry = (await this.list(applicationWalletAddress)).find((item) => item.entryId === entryId);
    if (!entry) throw new Error("Morse entry not found or not owned by this wallet.");
    return entry;
  }

  async ensureCollection(): Promise<void> {
    const publicationId = toPublicationId(this.config.publicationId);
    const publisherCapId = toPublisherCapId(this.config.publisherCapId);
    await withMorseTimeout(
      (async () => {
        const publication = await this.reader.getPublication(publicationId);
        if (publication.collections.some((collection) => collection.name === this.config.collectionName)) return;
        await createCollection(this.adapter, this.morse, {
          publicationId,
          publisherCapId,
          name: this.config.collectionName,
          storageMode: StorageMode.Blob,
        });
      })(),
      this.config.timeoutMs,
      "Morse collection setup",
    );
  }
}

export type MorseMemLike = {
  remember(text: string, namespace?: string): Promise<{ job_id: string; status?: string; blob_id?: string }>;
  waitForRememberJob(jobId: string): Promise<{ blob_id: string }>;
  recall(params: {
    query: string;
    limit?: number;
    namespace?: string;
  }): Promise<{ results: { blob_id: string; text: string; distance: number; created_at?: string }[]; total: number }>;
};

export function createMorseMemLike(repository: MorseRepository, owner: string, chainId: 5_042 | 5_042_002 = 5_042_002): MorseMemLike {
  const PREFIX = "DECISION_JSON:";

  function payloadFromLegacy(text: string, requestId: string): MorseDecisionPayload {
    const line = text.split("\n").find((part) => part.startsWith(PREFIX));
    if (!line) throw new Error("Invalid decision text.");
    const decision = JSON.parse(line.slice(PREFIX.length)) as Partial<Decision>;
    if (
      typeof decision.reason !== "string" ||
      typeof decision.recipient !== "string" ||
      typeof decision.amount !== "number" ||
      typeof decision.ts !== "number" ||
      !decision.action ||
      typeof decision.features !== "object"
    ) throw new Error("Invalid legacy decision payload.");
    if (!/^0x[0-9a-fA-F]{40}$/.test(decision.recipient)) {
      throw new Error("Morse currently requires a 40-character hexadecimal Arc recipient.");
    }
    const displayAmount = decision.amount.toString();
    const amountAtomic = parseUsdcAmount(displayAmount).toString();
    return validateMorseDecision({
      schemaVersion: MORSE_DECISION_SCHEMA,
      applicationWalletAddress: owner,
      chainId,
      decision: decision.action,
      reason: decision.reason,
      recipient: decision.recipient,
      amountAtomic,
      displayAmount,
      timestamp: decision.ts,
      verdictLevel: "normal",
      score: 0,
      features: decision.features,
      kind: decision.kind,
      source: decision.source,
      target: decision.target,
      arcTransactionHash: undefined,
      requestId,
    });
  }

  function decisionFromPayload(entry: MorseStoredEntry): Decision {
    const payload = entry.payload;
    return {
      id: payload.requestId,
      recipient: payload.recipient,
      amount: Number(payload.displayAmount),
      reason: payload.reason,
      ts: payload.timestamp,
      features: payload.features ?? {
        novelRecipient: true,
        amountRatio: 1,
        hour: new Date(payload.timestamp * 1000).getUTCHours(),
        interactions: 0,
      },
      action: payload.decision,
      source: payload.source ?? "real",
      kind: payload.kind ?? "soft",
      target: payload.target,
      blobId: entry.blobId || undefined,
    };
  }

  return {
    async remember(text: string) {
      const line = text.split("\n").find((part) => part.startsWith(PREFIX));
      if (!line) throw new Error("Invalid decision text.");
      const legacy = JSON.parse(line.slice(PREFIX.length)) as Partial<Decision>;
      if (typeof legacy.id !== "string") throw new Error("Invalid decision id.");
      const payload = payloadFromLegacy(text, legacy.id);
      const receipt = await repository.publish(payload);
      return { job_id: legacy.id, status: "complete", blob_id: receipt.blobId };
    },
    async waitForRememberJob(jobId: string): Promise<{ blob_id: string }> {
      const entries = await repository.list(owner);
      const entry = entries.find((item) => item.payload.requestId === jobId);
      if (!entry) throw new Error("Morse entry is not ready yet.");
      return { blob_id: entry.blobId };
    },
    async recall(): Promise<{ results: { blob_id: string; text: string; distance: number; created_at?: string }[]; total: number }> {
      const entries = await repository.list(owner);
      const results = entries.map((entry) => {
        const decision = decisionFromPayload(entry);
        return {
          blob_id: entry.blobId,
          text: `${decision.action} ${decision.amount} to ${decision.recipient}: ${decision.reason}\n${PREFIX}${JSON.stringify(decision)}`,
          distance: 0.1,
          created_at: new Date(decision.ts * 1000).toISOString(),
        };
      });
      return { results, total: results.length };
    },
  };
}
