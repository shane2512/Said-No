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
import type { Decision } from "./types";

export const MORSE_DECISION_SCHEMA = 1;

export const morseDecisionSchema = z.object({
  schemaVersion: z.literal(MORSE_DECISION_SCHEMA),
  applicationWalletAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  chainId: z.literal(5_042_002),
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
  publicationId: string;
  publisherCapId: string;
  collectionName: string;
  timeoutMs: number;
};

export function getMorseConfig(env: Record<string, string | undefined> = process.env): MorseConfig {
  const network = env.MORSE_NETWORK?.trim() || "testnet";
  if (network !== "testnet" && network !== "mainnet") {
    throw new Error("MORSE_NETWORK must be testnet or mainnet.");
  }
  const timeout = env.MORSE_TIMEOUT_MS?.trim();
  const timeoutMs = timeout ? Number(timeout) : 60_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 300_000) {
    throw new Error("MORSE_TIMEOUT_MS must be an integer from 1000 to 300000.");
  }
  return {
    enabled: env.MORSE_ENABLED === "true",
    network,
    privateKey: (env.MORSE_PRIVATE_KEY ?? "").trim(),
    publicationId: (env.MORSE_PUBLICATION_ID ?? "").trim(),
    publisherCapId: (env.MORSE_PUBLISHER_CAP_ID ?? "").trim(),
    collectionName: (env.MORSE_COLLECTION_NAME ?? "decisions").trim() || "decisions",
    timeoutMs,
  };
}

export function validateMorseDecision(payload: unknown): MorseDecisionPayload {
  const parsed = morseDecisionSchema.safeParse(payload);
  if (!parsed.success) throw new Error("Invalid Morse decision payload.");
  return parsed.data;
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
    if (!config.privateKey) throw new Error("MORSE_PRIVATE_KEY is required for live Morse writes.");
    if (!config.publicationId || !config.publisherCapId) {
      throw new Error("MORSE_PUBLICATION_ID and MORSE_PUBLISHER_CAP_ID are required for live Morse writes.");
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
          name: `${valid.applicationWalletAddress}-${valid.requestId}`,
          bytes: new TextEncoder().encode(JSON.stringify(valid)),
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
        let payload: MorseDecisionPayload;
        try {
          payload = validateMorseDecision(JSON.parse(new TextDecoder().decode(bytes)));
        } catch {
          continue;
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

export function createMorseMemLike(repository: MorseRepository, owner: string): MorseMemLike {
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
      chainId: 5_042_002,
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
