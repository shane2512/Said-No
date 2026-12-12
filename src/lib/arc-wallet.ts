import { createWalletClient, custom, numberToHex, type Address, type EIP1193Provider } from "viem";
import { arcChain, assertArcChainId, getArcConfig, normalizeArcAddress, type ArcConfig } from "./arc-config";
import { parseUsdcAmount } from "./arc-amount";
import { readArcUsdcDecimals, simulateArcUsdcTransfer, type ArcPublicClient } from "./arc-client";

export type ArcWalletClient = ReturnType<typeof createWalletClient>;

function unsupportedWalletMethod(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, message } = error as { code?: number; message?: string };
  return code === 4200 || code === -32601 ||
    (typeof message === "string" && /(?:method|request).*(?:unsupported|not supported|not found)/i.test(message));
}

function manualNetworkSwitchMessage(config: ArcConfig): Error {
  const name = config.network === "mainnet" ? "Arc Mainnet" : "Arc Testnet";
  return new Error(`This wallet cannot switch networks from the app. Select or add ${name} (chain ID ${config.chainId}) in your wallet, then try again.`);
}

async function getWalletChainId(provider: EIP1193Provider): Promise<number> {
  const actual = await provider.request({ method: "eth_chainId" });
  if (typeof actual !== "string" || !/^0x[0-9a-f]+$/i.test(actual)) {
    throw new Error("Wallet returned an invalid EVM chain ID.");
  }
  return Number.parseInt(actual, 16);
}

async function switchToArc(provider: EIP1193Provider, config: ArcConfig): Promise<void> {
  const chainId = numberToHex(config.chainId);
  if (await getWalletChainId(provider) === config.chainId) return;

  const switchChain = () =>
    provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });

  try {
    await switchChain();
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code !== 4902) {
      if (unsupportedWalletMethod(error)) throw manualNetworkSwitchMessage(config);
      throw error;
    }

    try {
      await provider.request({ method: "wallet_addEthereumChain", params: [{
        chainId,
        chainName: config.network === "mainnet" ? "Arc" : "Arc Testnet",
        nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
        rpcUrls: [config.rpcUrl],
        blockExplorerUrls: [config.explorerUrl],
      }] });
    } catch (addError) {
      if (unsupportedWalletMethod(addError)) throw manualNetworkSwitchMessage(config);
      throw addError;
    }

    if (await getWalletChainId(provider) !== config.chainId) {
      try {
        await switchChain();
      } catch (switchError) {
        if (unsupportedWalletMethod(switchError)) throw manualNetworkSwitchMessage(config);
        throw switchError;
      }
    }
  }

  assertArcChainId(await getWalletChainId(provider), config);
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
