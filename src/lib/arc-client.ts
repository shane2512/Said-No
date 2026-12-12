import {
  createPublicClient,
  http,
  parseAbi,
  type Address,
  type PublicClient,
  type TransactionReceipt,
} from "viem";
import { arcChain, getArcConfig, normalizeArcAddress, type ArcConfig } from "./arc-config";
import { formatUsdcAmount } from "./arc-amount";

const usdcAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function transfer(address to, uint256 value) returns (bool)",
]);

export type ArcPublicClient = PublicClient;

export async function assertArcPublicNetwork(
  client: ArcPublicClient,
  config: ArcConfig = getArcConfig(),
): Promise<void> {
  const chainId = await client.getChainId();
  if (chainId !== config.chainId) {
    throw new Error(`Arc RPC network mismatch: expected ${config.chainId}, received ${chainId}.`);
  }
}

export function createArcPublicClient(config: ArcConfig = getArcConfig()): ArcPublicClient {
  return createPublicClient({
    chain: arcChain(config.network),
    transport: http(config.rpcUrl),
  });
}

export async function readArcUsdcDecimals(
  client: ArcPublicClient,
  config: ArcConfig = getArcConfig(),
): Promise<number> {
  await assertArcPublicNetwork(client, config);
  const decimals = await client.readContract({
    address: config.usdcAddress,
    abi: usdcAbi,
    functionName: "decimals",
  });
  if (decimals !== config.usdcDecimals) {
    throw new Error(`Arc USDC decimals guard failed: expected ${config.usdcDecimals}, received ${decimals}.`);
  }
  return decimals;
}

export async function readArcUsdcBalance(
  client: ArcPublicClient,
  owner: string,
  config: ArcConfig = getArcConfig(),
): Promise<{ units: bigint; display: string }> {
  await readArcUsdcDecimals(client, config);
  const address = normalizeArcAddress(owner);
  const units = await client.readContract({
    address: config.usdcAddress,
    abi: usdcAbi,
    functionName: "balanceOf",
    args: [address],
  });
  return { units, display: formatUsdcAmount(units) };
}

export async function simulateArcUsdcTransfer(
  client: ArcPublicClient,
  sender: string,
  recipient: string,
  amount: bigint,
  config: ArcConfig = getArcConfig(),
): Promise<void> {
  await readArcUsdcDecimals(client, config);
  const account = normalizeArcAddress(sender);
  const to = normalizeArcAddress(recipient);
  if (amount <= 0n) throw new Error("USDC amount must be greater than zero.");
  await client.simulateContract({
    address: config.usdcAddress,
    abi: usdcAbi,
    functionName: "transfer",
    args: [to, amount],
    account,
  });
}

export async function getArcTransactionReceipt(
  client: ArcPublicClient,
  hash: `0x${string}`,
): Promise<TransactionReceipt> {
  return client.getTransactionReceipt({ hash });
}

export async function waitForArcTransactionReceipt(
  client: ArcPublicClient,
  hash: `0x${string}`,
  options: { confirmations?: number; timeoutMs?: number } = {},
): Promise<TransactionReceipt> {
  return client.waitForTransactionReceipt({
    hash,
    confirmations: options.confirmations ?? 1,
    timeout: options.timeoutMs ?? 120_000,
  });
}

export type ArcUsdcAddress = Address;
