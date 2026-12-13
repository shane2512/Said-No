import { createWalletClient, custom, numberToHex, type Address, type EIP1193Provider } from "viem";
import { arcChain, assertArcChainId, getArcConfig, normalizeArcAddress, type ArcConfig } from "./arc-config";
import { parseUsdcAmount } from "./arc-amount";
import { readArcUsdcDecimals, simulateArcUsdcTransfer, type ArcPublicClient } from "./arc-client";

export type ArcWalletClient = ReturnType<typeof createWalletClient>;

function isUnsupportedMethod(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: number; message?: string };
  return code === 4200 || code === -32601 || /not supported|unsupported method|method not found/i.test(message ?? "");
}

async function activeWalletChainId(provider: EIP1193Provider): Promise<number> {
  let actual: string;
  try {
    actual = await provider.request({ method: "eth_chainId" });
  } catch (error) {
    if (isUnsupportedMethod(error)) {
      throw new Error("This wallet provider cannot report its EVM network. Choose MetaMask, Rabby, or another EVM wallet in your regular browser.");
    }
    throw error;
  }
  if (typeof actual !== "string" || !/^0x[0-9a-f]+$/i.test(actual)) {
    throw new Error("Wallet returned an invalid EVM chain ID.");
  }
  return Number.parseInt(actual, 16);
}

async function switchToArc(provider: EIP1193Provider, config: ArcConfig): Promise<void> {
  if (await activeWalletChainId(provider) === config.chainId) return;

  const chainId = numberToHex(config.chainId);
  const chainName = config.network === "mainnet" ? "Arc" : "Arc Testnet";
  try {
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch (error) {
      if ((error as { code?: number })?.code !== 4902) throw error;
      await provider.request({ method: "wallet_addEthereumChain", params: [{
        chainId,
        chainName,
        nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
        rpcUrls: [config.rpcUrl],
        blockExplorerUrls: [config.explorerUrl],
      }] });
      if (await activeWalletChainId(provider) !== config.chainId) {
        await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
      }
    }
  } catch (error) {
    if (isUnsupportedMethod(error)) {
      throw new Error(`This wallet cannot switch networks from the app. Select ${chainName} (chain ID ${config.chainId}) in your wallet, then try connecting again.`);
    }
    throw error;
  }
  assertArcChainId(await activeWalletChainId(provider), config);
}

export async function connectArcAccount(provider: EIP1193Provider): Promise<Address> {
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!Array.isArray(accounts) || typeof accounts[0] !== "string") {
    throw new Error("Wallet did not provide an account.");
  }
  return normalizeArcAddress(accounts[0]);
}

export async function connectArcWallet(
  provider: EIP1193Provider,
  config: ArcConfig = getArcConfig(),
): Promise<{ client: ArcWalletClient; address: Address }> {
  await switchToArc(provider, config);
  const client = createWalletClient({ chain: arcChain(config.network), transport: custom(provider) });
  return { client, address: await connectArcAccount(provider) };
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
