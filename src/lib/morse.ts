import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import {
  DefaultWalrusWriteAdapter,
  HttpAggregatorReadAdapter,
  KeypairAdapter,
  RpcPublicationReader,
  StorageMode,
  addEntryFromBytes,
  createCollection,
  createPublication,
  morseConfig,
  toPublicationId,
  toPublisherCapId,
} from "@arcadiasystems/morse-sdk";
import { parseUsdcAmount } from "./arc-amount";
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
  constructor() {
    super("Morse/Walrus operation timed out.");
    this.name = "MorseTimeoutError";
  }
}

export type MorseConfig = {
  enabled: boolean;
  network: "testnet" | "mainnet";
  privateKey: string;
  encryptionKey: string;
  publicationId: string;
  publisherCapId: string;
  collectionName: string;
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
  return {
    enabled: env[`${prefix}_ENABLED`] === "true",
    network: selectedNetwork,
    privateKey: (env[`${prefix}_PRIVATE_KEY`] ?? "").trim(),
    encryptionKey: (env[`${prefix}_ENCRYPTION_KEY`] ?? "").trim(),
    publicationId: (env[`${prefix}_PUBLICATION_ID`] ?? "").trim(),
    publisherCapId: (env[`${prefix}_PUBLISHER_CAP_ID`] ?? "").trim(),
    collectionName: (env[`${prefix}_COLLECTION_NAME`] ?? "decisions").trim() || "decisions",
    timeoutMs,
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

async function withMorseTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MorseTimeoutError()), timeoutMs);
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
  private readonly walrusWriter: DefaultWalrusWriteAdapter;
  private readonly byRequest = new Map<string, MorseReceipt>();

  constructor(config: MorseConfig) {
    if (!config.enabled) throw new Error("Morse live integration is disabled.");
    if (!config.privateKey) throw new Error(`${config.network === "mainnet" ? "MORSE_MAINNET_PRIVATE_KEY" : "MORSE_PRIVATE_KEY"} is required for live Morse writes.`);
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
    this.walrusWriter = DefaultWalrusWriteAdapter.fromConfig(
      { network: config.network, suiClient: this.client },
      this.keypair,
    );
  }

  async publish(payload: MorseDecisionPayload): Promise<MorseReceipt> {
    const valid = validateMorseDecision(payload);
    const key = `${valid.applicationWalletAddress}:${valid.requestId}`;
    const existing = this.byRequest.get(key);
    if (existing) return existing;

    const liveEntries = await this.list(valid.applicationWalletAddress);
    const duplicate = liveEntries.find((entry) => entry.payload.requestId === valid.requestId);
    if (duplicate) {
      this.byRequest.set(key, duplicate);
      return duplicate;
    }

    const publicationId = toPublicationId(this.config.publicationId);
    const publisherCapId = toPublisherCapId(this.config.publisherCapId);
    try {
      const entry = await withMorseTimeout(
        addEntryFromBytes(this.adapter, this.morse, {
          walrus: this.walrusWriter,
          publicationId,
          publisherCapId,
          collectionName: this.config.collectionName,
          name: "said-no-decision",
          bytes: new TextEncoder().encode(encryptMorseDecision(valid, this.config.encryptionKey, this.config.network)),
          contentType: "application/json",
          upload: { epochs: 3, deletable: true },
        }),
        this.config.timeoutMs,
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

  async list(applicationWalletAddress: string): Promise<MorseStoredEntry[]> {
    const normalized = applicationWalletAddress.toLowerCase();
    const publicationId = toPublicationId(this.config.publicationId);
    try {
      const entries = await withMorseTimeout(
        this.reader.listEntries(publicationId, this.config.collectionName, { limit: 100 }),
        this.config.timeoutMs,
      );
      const stored: MorseStoredEntry[] = [];
      for (const entry of entries.results) {
        const revisionId = entry.publicHead ?? entry.revisions.at(-1)?.id;
        if (revisionId === undefined) continue;
        const revision = await withMorseTimeout(
          this.reader.getRevision(publicationId, this.config.collectionName, entry.id, revisionId),
          this.config.timeoutMs,
        );
        const bytes = await withMorseTimeout(
          this.walrusReader.readBlobRef(revision.blobRef),
          this.config.timeoutMs,
        );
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
          const object = await withMorseTimeout(
            this.client.getObject({
              objectId: revision.blobRef.blobObjectId,
              include: { json: true },
            }),
            this.config.timeoutMs,
          );
          const json = object.object.json;
          if (typeof json === "object" && json !== null && "blob_id" in json) {
            const resolved = json.blob_id;
            if (typeof resolved === "string") blobId = resolved;
          }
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
    );
  }
}

export type MorseMemLike = {
  remember(text: string, namespace?: string): Promise<{ job_id: string; status?: string }>;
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
      source: "real",
      kind: payload.kind ?? "soft",
      blobId: entry.blobId || undefined,
    };
  }

  return {
    async remember(text: string): Promise<{ job_id: string; status?: string }> {
      const line = text.split("\n").find((part) => part.startsWith(PREFIX));
      if (!line) throw new Error("Invalid decision text.");
      const legacy = JSON.parse(line.slice(PREFIX.length)) as Partial<Decision>;
      if (typeof legacy.id !== "string") throw new Error("Invalid decision id.");
      const payload = payloadFromLegacy(text, legacy.id);
      await repository.publish(payload);
      return { job_id: legacy.id, status: "pending" };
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
