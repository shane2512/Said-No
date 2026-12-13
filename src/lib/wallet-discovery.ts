import type { EIP1193Provider } from "viem";

export type DiscoveredWallet = {
  id: string;
  name: string;
  rdns?: string;
  provider: EIP1193Provider;
};

type WalletProviderWithEvents = EIP1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
};

function isWalletProvider(value: unknown): value is WalletProviderWithEvents {
  return typeof value === "object" && value !== null &&
    "request" in value && typeof value.request === "function";
}

export function parseEip6963Announcement(detail: unknown): DiscoveredWallet | null {
  if (typeof detail !== "object" || detail === null || !("info" in detail) || !("provider" in detail)) return null;
  const info = detail.info;
  if (typeof info !== "object" || info === null || !("uuid" in info) || !("name" in info)) return null;
  const { uuid, name } = info;
  const rdns = "rdns" in info ? info.rdns : undefined;
  if (
    typeof uuid !== "string" || !uuid ||
    typeof name !== "string" || !name.trim() ||
    (rdns !== undefined && typeof rdns !== "string") ||
    !isWalletProvider(detail.provider)
  ) return null;
  return {
    id: `eip6963:${uuid}`,
    name: name.trim(),
    rdns,
    provider: detail.provider,
  };
}

export function listInjectedWallets(announced: readonly DiscoveredWallet[], injected: unknown): DiscoveredWallet[] {
  const wallets = [...announced];
  if (!isWalletProvider(injected)) return wallets;
  const legacyProviders = "providers" in injected && Array.isArray(injected.providers)
    ? injected.providers.filter(isWalletProvider)
    : [];
  for (const [index, provider] of (legacyProviders.length ? legacyProviders : [injected]).entries()) {
    if (wallets.some((wallet) => wallet.provider === provider)) continue;
    const name = "isRabby" in provider && provider.isRabby === true ? "Rabby"
      : "isMetaMask" in provider && provider.isMetaMask === true ? "MetaMask"
      : legacyProviders.length ? `Browser wallet ${index + 1}` : "Browser wallet";
    wallets.push({ id: `legacy:${index}`, name, provider });
  }
  return wallets;
}
