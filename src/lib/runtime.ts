import { createGrpcChainSource, createTatumClient } from "./chain";
import { getNetworkConfig, type Network } from "./config";
import type { MemLike } from "./memory";
import { createLocalMem } from "./memory-local";
import type { ChainSource } from "./chain-types";
import type { SuiGrpcClient } from "@mysten/sui/grpc";
import { LiveMorseRepository, createMorseMemLike, getMorseConfig } from "./morse";
import { createArcPublicClient } from "./arc-client";
import { createArcChainSource } from "./arc-chain-source";
import { getArcConfig, type ArcNetwork } from "./arc-config";

const clean = (v?: string) => (v ?? "").trim().replace(/^["']|["']$/g, "");

export type Runtime = {
  network: Network;
  memory: "walrus" | "local";
  client: SuiGrpcClient;
  source: ChainSource;
};

export type ArcRuntime = {
  network: ArcNetwork;
  chainId: number;
  memory: "walrus" | "local";
  source: ChainSource;
};

const arcRuntimes = new Map<ArcNetwork, ArcRuntime>();

export function getArcRuntime(network: ArcNetwork = "testnet"): ArcRuntime {
  const cached = arcRuntimes.get(network);
  if (cached) return cached;
  const config = getArcConfig(process.env, network);
  const client = createArcPublicClient(config);
  const morse = getMorseConfig(process.env, network);
  const rt: ArcRuntime = {
    network,
    chainId: config.chainId,
    memory: morse.enabled ? "walrus" : "local",
    source: createArcChainSource(client, config),
  };
  arcRuntimes.set(network, rt);
  return rt;
}

// Survives dev hot reloads so the local memory backend keeps its contents between edits.
type Store = { owners: Map<string, MemLike>; byNetwork: Partial<Record<Network, Runtime>> };
const g = globalThis as unknown as { __saidNoRuntime?: Store };
const store = (): Store => (g.__saidNoRuntime ??= { owners: new Map(), byNetwork: {} });

const isLocal = () => clean(process.env.MEMORY_BACKEND) === "local";

/**
 * Server-only: builds clients from environment keys. Never import this from client components.
 * One chain client per network; memory is separate (see getMemory).
 */
export function getRuntime(network?: string): Runtime {
  const s = store();
  const env = process.env;
  const cfg = getNetworkConfig(network ?? clean(env.NETWORK));
  const cached = s.byNetwork[cfg.network];
  if (cached) return cached;
  const apiKey = clean(cfg.network === "mainnet" ? env.TATUM_API_KEY_MAINNET || env.TATUM_API_KEY : env.TATUM_API_KEY);
  const client = createTatumClient(cfg, apiKey);
  const rt: Runtime = { network: cfg.network, memory: isLocal() ? "local" : "walrus", client, source: createGrpcChainSource(client, apiKey) };
  s.byNetwork[cfg.network] = rt;
  return rt;
}

/**
 * One memory per wallet, so visitors never see each other's reasons. All of them live in the
 * project's Walrus Memory account, separated by namespace. The relayer is always the mainnet one:
 * Memory has no working testnet relayer.
 */
export function getMemory(owner: string, network: ArcNetwork = "testnet"): MemLike {
  const s = store();
  const key = `${network}:${owner.toLowerCase()}`;
  const have = s.owners.get(key);
  if (have) return have;
  const env = process.env;
  const morse = getMorseConfig(env, network);
  const mem = morse.enabled
    ? createMorseMemLike(new LiveMorseRepository(morse), owner, network === "mainnet" ? 5_042 : 5_042_002)
    : createLocalMem();
  s.owners.set(key, mem);
  return mem;
}

/** A memory with nothing in it, for visitors who have not signed in. Never written to. */
export const emptyMemory = (): MemLike => createLocalMem();
