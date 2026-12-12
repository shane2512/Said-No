"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { signInMessage } from "@/lib/signin-message";
import { setAuthToken } from "./api";
import { stringToHex, type EIP1193Provider } from "viem";
import { parseEip6963Announcement } from "@/lib/wallet-discovery";
import { connectArcAccount, connectArcWallet, sendArcUsdc } from "@/lib/arc-wallet";
import { createArcPublicClient, waitForArcTransactionReceipt } from "@/lib/arc-client";
import { ARC_MAINNET_CHAIN_ID, ARC_TESTNET_CHAIN_ID, arcTransactionUrl, getArcConfig, type ArcNetwork } from "@/lib/arc-config";

const LIFETIME_MS = 8 * 3_600_000;

type SessionValue = {
  address: string | null;
  network: ArcNetwork;
  signedIn: boolean;
  signIn(): Promise<boolean>;
  discoverWallets(): Promise<WalletChoice[]>;
  connect(walletId?: string): Promise<boolean>;
  disconnect(): void;
  switchNetwork(network: ArcNetwork): Promise<boolean>;
  sendUsdc(recipient: string, displayAmount: string): Promise<{ hash: `0x${string}`; explorerUrl: string }>;
  busy: boolean;
  error: string;
};

const SessionContext = createContext<SessionValue | null>(null);

type WalletProviderWithEvents = EIP1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isCoinbaseWallet?: boolean;
  providers?: WalletProviderWithEvents[];
};

export type WalletChoice = { id: string; name: string; rdns?: string };

function isWalletProvider(value: unknown): value is WalletProviderWithEvents {
  return typeof value === "object" && value !== null &&
    "request" in value && typeof value.request === "function";
}

function networkForChainId(value: unknown): ArcNetwork | null {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value)) return null;
  const chainId = Number.parseInt(value, 16);
  if (chainId === ARC_MAINNET_CHAIN_ID) return "mainnet";
  if (chainId === ARC_TESTNET_CHAIN_ID) return "testnet";
  return null;
}

/** Keeps wallet connection and sign-in state alive across client-side route changes. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [signedAs, setSignedAs] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [provider, setProvider] = useState<WalletProviderWithEvents | null>(null);
  const [network, setNetwork] = useState<ArcNetwork>("testnet");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const walletProviders = useRef(new Map<string, WalletProviderWithEvents>());

  // Switching or disconnecting a wallet drops the previous wallet's access.
  useEffect(() => {
    if (signedAs && signedAs !== address) {
      setAuthToken(null);
      setSignedAs(null);
    }
  }, [address, signedAs]);

  useEffect(() => {
    const stored = window.sessionStorage.getItem("said-no-network");
    if (stored === "testnet" || stored === "mainnet") setNetwork(stored);
  }, []);

  useEffect(() => {
    if (!provider) return;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0];
      const nextAddress = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : null;
      if (!nextAddress) {
        setAuthToken(null);
        setSignedAs(null);
        setAddress(null);
        return;
      }
      if (nextAddress.toLowerCase() !== address?.toLowerCase()) {
        setAuthToken(null);
        setSignedAs(null);
      }
      setAddress(nextAddress);
    };
    const onChainChanged = (...args: unknown[]) => {
      const next = networkForChainId(args[0]);
      if (!next) {
        setError("Wallet changed to an unsupported network. Select Arc Mainnet or Arc Testnet to continue.");
        return;
      }
      setNetwork(next);
      window.sessionStorage.setItem("said-no-network", next);
      setError("");
    };
    provider.on?.("accountsChanged", onAccountsChanged);
    provider.on?.("chainChanged", onChainChanged);
    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
      provider.removeListener?.("chainChanged", onChainChanged);
    };
  }, [address, provider]);

  async function signIn(): Promise<boolean> {
    if (!address || !provider) return false;
    if (signedAs === address) return true;
    setBusy(true);
    setError("");
    try {
      const expires = Date.now() + LIFETIME_MS;
      const message = signInMessage(address, expires);
      const signature = await provider.request({
        method: "personal_sign",
        params: [stringToHex(message), address as `0x${string}`],
      });
      if (typeof signature !== "string") throw new Error("Wallet returned no signature.");
      const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, expires, signature }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.error ?? "sign-in failed");
      setAuthToken(data.token);
      setSignedAs(address);
      return true;
    } catch (e) {
      setError((e as Error).message || "Sign-in was cancelled.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function discoverWallets(): Promise<WalletChoice[]> {
    const discovered = new Map<string, { choice: WalletChoice; provider: WalletProviderWithEvents }>();
    const onAnnouncement = (event: Event) => {
      const wallet = parseEip6963Announcement((event as CustomEvent<unknown>).detail);
      if (!wallet) return;
      discovered.set(wallet.id, {
        choice: { id: wallet.id, name: wallet.name, rdns: wallet.rdns },
        provider: wallet.provider as WalletProviderWithEvents,
      });
    };

    window.addEventListener("eip6963:announceProvider", onAnnouncement);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    await new Promise<void>((resolve) => window.setTimeout(resolve, 200));
    window.removeEventListener("eip6963:announceProvider", onAnnouncement);

    if (discovered.size === 0) {
      const injected = (window as unknown as { ethereum?: WalletProviderWithEvents }).ethereum;
      const legacyProviders = injected?.providers?.length ? injected.providers : injected ? [injected] : [];
      legacyProviders.forEach((provider, index) => {
        if (!isWalletProvider(provider)) return;
        const id = `legacy:${index}`;
        const name = provider.isCoinbaseWallet
          ? "Coinbase Wallet"
          : provider.isMetaMask
            ? "MetaMask"
            : legacyProviders.length > 1
              ? `Browser wallet ${index + 1}`
              : "Browser wallet";
        discovered.set(id, { choice: { id, name }, provider });
      });
    }

    walletProviders.current = new Map(
      Array.from(discovered, ([id, entry]) => [id, entry.provider]),
    );
    return Array.from(discovered.values())
      .map(({ choice }) => choice)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async function connect(walletId?: string): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      const ethereum = walletId
        ? walletProviders.current.get(walletId)
        : (window as unknown as { ethereum?: WalletProviderWithEvents }).ethereum;
      if (!ethereum) throw new Error(walletId ? "Wallet selection expired. Reopen the wallet picker and try again." : "Install an EVM wallet to continue.");
      const connectedAddress = await connectArcAccount(ethereum);
      setProvider(ethereum);
      setAddress(connectedAddress);
      setAuthToken(null);
      setSignedAs(null);
      return true;
    } catch (e) {
      setError((e as Error).message || "Wallet connection was cancelled.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function disconnect() {
    setAuthToken(null);
    setSignedAs(null);
    setAddress(null);
    setProvider(null);
  }

  async function switchNetwork(next: ArcNetwork): Promise<boolean> {
    if (next === network) return true;
    setError("");
    if (provider) {
      setBusy(true);
      try {
        const connected = await connectArcWallet(provider, getArcConfig({}, next));
        if (connected.address.toLowerCase() !== address?.toLowerCase()) {
          setAuthToken(null);
          setSignedAs(null);
        }
        setAddress(connected.address);
      } catch (e) {
        setError((e as Error).message || "Could not switch the wallet network.");
        return false;
      } finally {
        setBusy(false);
      }
    }
    setNetwork(next);
    window.sessionStorage.setItem("said-no-network", next);
    return true;
  }

  async function sendUsdc(recipient: string, displayAmount: string): Promise<{ hash: `0x${string}`; explorerUrl: string }> {
    if (!address || !provider) throw new Error("Connect an Arc wallet first.");
    const config = getArcConfig({}, network);
    const { client } = await connectArcWallet(provider, config);
    const publicClient = createArcPublicClient(config);
    const hash = await sendArcUsdc(client, publicClient, address, recipient, displayAmount, config);
    await waitForArcTransactionReceipt(publicClient, hash);
    return { hash, explorerUrl: arcTransactionUrl(hash, config) };
  }

  const value: SessionValue = {
    address,
    network,
    signedIn: !!address && signedAs === address,
    signIn,
    discoverWallets,
    connect,
    disconnect,
    switchNetwork,
    sendUsdc,
    busy,
    error,
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used within SessionProvider.");
  return session;
}
