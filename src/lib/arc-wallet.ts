import { createWalletClient, custom, numberToHex, type Address, type EIP1193Provider } from "viem";
import { arcChain, assertArcChainId, getArcConfig, normalizeArcAddress, type ArcConfig } from "./arc-config";
import { parseUsdcAmount } from "./arc-amount";
import { readArcUsdcDecimals, simulateArcUsdcTransfer, type ArcPublicClient } from "./arc-client";

export type ArcWalletClient = ReturnType<typeof createWalletClient>;

async function switchToArc(provider: EIP1193Provider, config: ArcConfig): Promise<void> {
  const chainId = numberToHex(config.chainId);
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code !== 4902) throw error;
    await provider.request({ method: "wallet_addEthereumChain", params: [{
      chainId,
      chainName: config.network === "mainnet" ? "Arc" : "Arc Testnet",
      nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
      rpcUrls: [config.rpcUrl],
      blockExplorerUrls: [config.explorerUrl],
    }] });
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  }

  const actual = await provider.request({ method: "eth_chainId" });
  if (typeof actual !== "string" || !/^0x[0-9a-f]+$/i.test(actual)) {
    throw new Error("Wallet returned an invalid EVM chain ID.");
  }
  assertArcChainId(Number.parseInt(actual, 16), config);
}

export async function connectArcWallet(
  provider: EIP1193Provider,
  config: ArcConfig = getArcConfig(),
): Promise<{ client: ArcWalletClient; address: Address }> {
  await switchToArc(provider, config);
  const client = createWalletClient({ chain: arcChain(config.network), transport: custom(provider) });
  const [address] = await client.requestAddresses();
  if (!address) throw new Error("Wallet did not provide an account.");
  return { client, address: normalizeArcAddress(address) };
}

/** Simulates before asking the connected Arc wallet to sign and broadcast the ERC-20 transfer. */
export async function sendArcUsdc(
  walletClient: ArcWalletClient,
  publicClient: ArcPublicClient,
  sender: string,
  recipient: string,
  amount: string,
  config: ArcConfig = getArcConfig(),
): Promise<`0x${string}`> {
  const account = normalizeArcAddress(sender);
  const to = normalizeArcAddress(recipient);
  const units = parseUsdcAmount(amount);
  const activeChain = await walletClient.getChainId();
  assertArcChainId(activeChain, config);
  const [walletAddress] = await walletClient.getAddresses();
  if (!walletAddress || normalizeArcAddress(walletAddress) !== account) {
    throw new Error("Connected Arc wallet does not match the transfer sender.");
  }
  await readArcUsdcDecimals(publicClient, config);
  await simulateArcUsdcTransfer(publicClient, account, to, units, config);
  return walletClient.writeContract({
    address: config.usdcAddress,
    abi: [
      {
        type: "function",
        name: "transfer",
        stateMutability: "nonpayable",
        inputs: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }],
        outputs: [{ name: "", type: "bool" }],
      },
    ],
    functionName: "transfer",
    args: [to, units],
    account,
    chain: arcChain(config.network),
  });
}
