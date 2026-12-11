import { defineChain, getAddress, isAddress, type Address } from "viem";

export const ARC_TESTNET_CHAIN_ID = 5_042_002;
export const ARC_TESTNET_RPC_URL = "https://rpc.testnet.arc.io";
export const ARC_TESTNET_EXPLORER_URL = "https://explorer.testnet.arc.io";
export const ARC_USDC_ADDRESS = "0x3600000000000000000000000000000000000000" as Address;
export const ARC_USDC_DECIMALS = 6;

export const arcTestnet = defineChain({
  id: ARC_TESTNET_CHAIN_ID,
  name: "Arc Testnet",
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  rpcUrls: { default: { http: [ARC_TESTNET_RPC_URL] } },
  blockExplorers: { default: { name: "Arc Explorer", url: ARC_TESTNET_EXPLORER_URL } },
  testnet: true,
});

export type ArcConfig = {
  chainId: typeof ARC_TESTNET_CHAIN_ID;
  rpcUrl: string;
  explorerUrl: string;
  usdcAddress: Address;
  usdcDecimals: typeof ARC_USDC_DECIMALS;
};

function httpsUrl(value: string, label: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid URL.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error(`${label} must be an HTTPS URL without embedded credentials.`);
  }
  return url.toString().replace(/\/$/, "");
}

export function getArcConfig(env: Record<string, string | undefined> = {}): ArcConfig {
  const chainId = env.ARC_CHAIN_ID?.trim();
  if (chainId && (!/^\d+$/.test(chainId) || Number(chainId) !== ARC_TESTNET_CHAIN_ID)) {
    throw new Error(`ARC_CHAIN_ID must be ${ARC_TESTNET_CHAIN_ID}.`);
  }

  const token = env.ARC_USDC_ADDRESS?.trim() || ARC_USDC_ADDRESS;
  let usdcAddress: Address;
  try {
    usdcAddress = getAddress(token);
  } catch {
    throw new Error("ARC_USDC_ADDRESS is not a valid EVM address.");
  }
  if (usdcAddress.toLowerCase() !== ARC_USDC_ADDRESS.toLowerCase()) {
    throw new Error("ARC_USDC_ADDRESS does not match the configured Arc Testnet USDC interface.");
  }

  return {
    chainId: ARC_TESTNET_CHAIN_ID,
    rpcUrl: httpsUrl(env.ARC_RPC_URL?.trim() || ARC_TESTNET_RPC_URL, "ARC_RPC_URL"),
    explorerUrl: httpsUrl(env.ARC_EXPLORER_URL?.trim() || ARC_TESTNET_EXPLORER_URL, "ARC_EXPLORER_URL"),
    usdcAddress,
    usdcDecimals: ARC_USDC_DECIMALS,
  };
}

export function assertArcChainId(actualChainId: number, config: ArcConfig = getArcConfig()): void {
  if (actualChainId !== config.chainId) {
    throw new Error(`Wrong network: expected Arc Testnet (${config.chainId}), received ${actualChainId}.`);
  }
}

export function normalizeArcAddress(value: string): Address {
  const trimmed = value.trim();
  if (!isAddress(trimmed, { strict: true })) {
    throw new Error("Enter a valid EVM address with a valid checksum.");
  }
  const address = getAddress(trimmed);
  if (/^0x0{40}$/i.test(address)) throw new Error("The zero address cannot be used.");
  return address;
}

export function arcTransactionUrl(hash: string, config: ArcConfig = getArcConfig()): string {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("Invalid transaction hash.");
  return `${config.explorerUrl}/tx/${hash}`;
}

export function arcExecutionAllowed(env: Record<string, string | undefined> = {}): boolean {
  return env.ALLOW_ARC_EXECUTE === "true";
}
