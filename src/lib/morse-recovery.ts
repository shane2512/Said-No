import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { WriteBlobStepRegistered, WriteBlobStepUploaded } from "@mysten/walrus";

type Checkpoint = {
  encrypted: string;
  registration?: { transaction: string; blobId: string; nonce?: string };
  registered?: WriteBlobStepRegistered;
  uploaded?: WriteBlobStepUploaded;
  entryTransaction?: string;
  entryId?: number;
};

export class MorseSavePendingError extends Error {
  constructor(stage: string, detail = "") {
    super(`Morse save pending during ${stage}. ${detail ? `${detail} ` : ""}Retry the same save to resume.`);
    this.name = "MorseSavePendingError";
  }
}

export function morseSaveStatus(error: unknown) {
  // Next development reloads can leave a cached repository holding an older
  // copy of the constructor. Match the application error name across reloads.
  if (!(error instanceof Error)) return undefined;
  if (error.name === "MorseSavePendingError") return { status: 202, pending: true, detail: error.message };
  if (error.name === "MorseSaveExpiredError") return { status: 410, detail: error.message };
}

export class MorseSaveExpiredError extends Error {
  constructor() {
    super("The pending Walrus registration expired. Submit again to start a new save.");
    this.name = "MorseSaveExpiredError";
  }
}

// This file-backed store is for the single local Testnet server. Hold the lock
// until the work settles, even when the HTTP caller has already timed out.
const activeSaves = new Set<string>();

export async function withMorseCheckpoint<T>(
  directory: string,
  scope: readonly string[],
  run: (checkpoint: Checkpoint | undefined, save: (state: Checkpoint) => Promise<void>) => Promise<T>,
): Promise<T> {
  const key = createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  const file = resolve(directory, `${key}.json`);
  if (activeSaves.has(file)) throw new MorseSavePendingError("another attempt");
  activeSaves.add(file);
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const raw = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    const checkpoint = raw === undefined ? undefined : JSON.parse(raw) as Checkpoint;
    return await run(checkpoint, async (state) => {
      const temp = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temp, JSON.stringify(state), { mode: 0o600, flag: "wx", flush: true });
        await rename(temp, file);
      } finally {
        await unlink(temp).catch(() => undefined);
      }
    });
  } finally {
    activeSaves.delete(file);
  }
}
