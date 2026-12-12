import { defineChain, getAddress, isAddress, type Address } from "viem";

export type ArcNetwork = "testnet" | "mainnet";

export const ARC_TESTNET_CHAIN_ID = 5_042_002;
export const ARC_MAINNET_CHAIN_ID = 5_042;
export const ARC_TESTNET_RPC_URL = "https://rpc.testnet.arc.io";
export const ARC_MAINNET_RPC_URL = "https://rpc.mainnet.arc.io";
export const ARC_TESTNET_EXPLORER_URL = "https://explorer.testnet.arc.io";
export const ARC_MAINNET_EXPLORER_URL = "https://explorer.arc.io";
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

export const arcMainnet = defineChain({
  id: ARC_MAINNET_CHAIN_ID,
  name: "Arc",
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  rpcUrls: { default: { http: [ARC_MAINNET_RPC_URL] } },
  blockExplorers: { default: { name: "Arc Explorer", url: ARC_MAINNET_EXPLORER_URL } },
});

export function arcChain(network: ArcNetwork) {
  return network === "mainnet" ? arcMainnet : arcTestnet;
}

export type ArcConfig = {
  network: ArcNetwork;
  chainId: number;
  rpcUrl: string;
  explorerUrl: string;
  usdcAddress: Address;
  usdcDecimals: number;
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

export function getArcConfig(
  env: Record<string, string | undefined> = {},
  network: ArcNetwork = "testnet",
): ArcConfig {
  const expectedChainId = network === "mainnet" ? ARC_MAINNET_CHAIN_ID : ARC_TESTNET_CHAIN_ID;
  const chainIdValue = (network === "mainnet" ? env.ARC_MAINNET_CHAIN_ID : env.ARC_CHAIN_ID)?.trim();
  if (chainIdValue && (!/^\d+$/.test(chainIdValue) || Number(chainIdValue) !== expectedChainId)) {
    throw new Error(`${network === "mainnet" ? "ARC_MAINNET_CHAIN_ID" : "ARC_CHAIN_ID"} must be ${expectedChainId}.`);
  }

  const token = env.ARC_USDC_ADDRESS?.trim() || ARC_USDC_ADDRESS;
  let usdcAddress: Address;
  try {
    usdcAddress = getAddress(token);
  } catch {
    throw new Error("ARC_USDC_ADDRESS is not a valid EVM address.");
  }
  if (usdcAddress.toLowerCase() !== ARC_USDC_ADDRESS.toLowerCase()) {
    throw new Error("ARC_USDC_ADDRESS does not match the configured Arc USDC interface.");
  }

  const defaults = network === "mainnet"
    ? { rpcUrl: ARC_MAINNET_RPC_URL, explorerUrl: ARC_MAINNET_EXPLORER_URL }
    : { rpcUrl: ARC_TESTNET_RPC_URL, explorerUrl: ARC_TESTNET_EXPLORER_URL };
  const rpcOverride = network === "mainnet" ? env.ARC_MAINNET_RPC_URL : env.ARC_RPC_URL;
  const explorerOverride = network === "mainnet" ? env.ARC_MAINNET_EXPLORER_URL : env.ARC_EXPLORER_URL;

  return {
    network,
    chainId: expectedChainId,
    rpcUrl: httpsUrl(rpcOverride?.trim() || defaults.rpcUrl, `${network === "mainnet" ? "ARC_MAINNET" : "ARC"}_RPC_URL`),
    explorerUrl: httpsUrl(explorerOverride?.trim() || defaults.explorerUrl, `${network === "mainnet" ? "ARC_MAINNET" : "ARC"}_EXPLORER_URL`),
    usdcAddress,
    usdcDecimals: ARC_USDC_DECIMALS,
  };
}

export function assertArcChainId(actualChainId: number, config: ArcConfig = getArcConfig()): void {
  if (actualChainId !== config.chainId) {
    const name = config.network === "mainnet" ? "Arc Mainnet" : "Arc Testnet";
    throw new Error(`Wrong network: expected ${name} (${config.chainId}), received ${actualChainId}.`);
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

export function arcExecutionAllowed(
  env: Record<string, string | undefined> = {},
  network: ArcNetwork = "testnet",
): boolean {
  return network === "mainnet"
    ? env.ALLOW_ARC_MAINNET_EXECUTE === "true"
    : env.ALLOW_ARC_EXECUTE === "true";
}
