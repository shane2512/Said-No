"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { signInMessage } from "@/lib/signin-message";
import { setAuthToken } from "./api";
import { stringToHex, type EIP1193Provider } from "viem";
import { connectArcWallet, sendArcUsdc } from "@/lib/arc-wallet";
import { parseUsdcAmount } from "@/lib/arc-amount";
import { confirmArcUsdcTransfer, createArcPublicClient } from "@/lib/arc-client";
import { ARC_MAINNET_CHAIN_ID, ARC_TESTNET_CHAIN_ID, arcTransactionUrl, getArcConfig, type ArcNetwork } from "@/lib/arc-config";
import { listInjectedWallets, parseEip6963Announcement, type DiscoveredWallet } from "@/lib/wallet-discovery";

const LIFETIME_MS = 8 * 3_600_000;

type SessionValue = {
  address: string | null;
  network: ArcNetwork;
  signedIn: boolean;
  signIn(): Promise<boolean>;
  connect(walletId?: string): Promise<boolean>;
  walletChoices: { id: string; name: string }[];
  disconnect(): void;
  switchNetwork(network: ArcNetwork): Promise<boolean>;
  sendUsdc(recipient: string, displayAmount: string): Promise<{ hash: `0x${string}`; explorerUrl: string }>;
  busy: boolean;
  error: string;
};

const SessionContext = createContext<SessionValue | null>(null);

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
  const [signedNetwork, setSignedNetwork] = useState<ArcNetwork | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [provider, setProvider] = useState<EIP1193Provider | null>(null);
  const [network, setNetwork] = useState<ArcNetwork>("testnet");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [walletChoices, setWalletChoices] = useState<DiscoveredWallet[]>([]);
  const announcedWallets = useRef<DiscoveredWallet[]>([]);

  // Switching or disconnecting a wallet drops the previous wallet's access.
  useEffect(() => {
    if (signedAs && (signedAs !== address || signedNetwork !== network)) {
      setAuthToken(null);
      setSignedAs(null);
      setSignedNetwork(null);
    }
  }, [address, network, signedAs, signedNetwork]);

  useEffect(() => {
    const stored = window.sessionStorage.getItem("said-no-network");
    if (stored === "testnet" || stored === "mainnet") setNetwork(stored);
  }, []);

  useEffect(() => {
    const onAnnouncement = (event: Event) => {
      const announced = parseEip6963Announcement((event as CustomEvent<unknown>).detail);
      if (!announced || announcedWallets.current.some((wallet) => wallet.id === announced.id || wallet.provider === announced.provider)) return;
      announcedWallets.current.push(announced);
    };
    window.addEventListener("eip6963:announceProvider", onAnnouncement);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    return () => window.removeEventListener("eip6963:announceProvider", onAnnouncement);
  }, []);

  useEffect(() => {
    if (!provider) return;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0];
      const nextAddress = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : null;
      if (!nextAddress) {
        setAuthToken(null);
        setSignedAs(null);
        setSignedNetwork(null);
        setAddress(null);
        return;
      }
      if (nextAddress.toLowerCase() !== address?.toLowerCase()) {
        setAuthToken(null);
        setSignedAs(null);
        setSignedNetwork(null);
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
  }, [address, network, provider]);

  async function signIn(): Promise<boolean> {
    if (!address || !provider) return false;
    if (signedAs === address && signedNetwork === network) return true;
    setBusy(true);
    setError("");
    try {
      const expires = Date.now() + LIFETIME_MS;
      const message = signInMessage(address, expires, network);
      const signature = await provider.request({
        method: "personal_sign",
        params: [stringToHex(message), address as `0x${string}`],
      });
      if (typeof signature !== "string") throw new Error("Wallet returned no signature.");
      const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, expires, signature, network }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.error ?? "sign-in failed");
      setAuthToken(data.token);
      setSignedAs(address);
      setSignedNetwork(network);
      return true;
    } catch (e) {
      setError((e as Error).message || "Sign-in was cancelled.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function connect(walletId?: string): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      window.dispatchEvent(new Event("eip6963:requestProvider"));
      const injected = (window as unknown as { ethereum?: unknown }).ethereum;
      const wallets = walletId ? walletChoices : listInjectedWallets(announcedWallets.current, injected);
      if (!walletId && wallets.length > 1) {
        setWalletChoices(wallets);
        return false;
      }
      const selected = walletId ? wallets.find((wallet) => wallet.id === walletId) : wallets[0];
      if (!selected) throw new Error("Open Said-No in a browser with an EVM wallet extension such as MetaMask or Rabby.");
      const connected = await connectArcWallet(selected.provider, getArcConfig({}, network));
      setProvider(selected.provider);
      setWalletChoices([]);
      setAddress(connected.address);
      setAuthToken(null);
      setSignedAs(null);
      setSignedNetwork(null);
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
    setSignedNetwork(null);
    setAddress(null);
    setProvider(null);
    setWalletChoices([]);
  }

  async function switchNetwork(next: ArcNetwork): Promise<boolean> {
    if (next === network) return true;
    setError("");
    if (provider) {
      setBusy(true);
      try {
        const connected = await connectArcWallet(provider, getArcConfig({}, next));
        setAddress(connected.address);
      } catch (e) {
        setError((e as Error).message || "Could not switch the wallet network.");
        return false;
      } finally {
        setBusy(false);
      }
    }
    setAuthToken(null);
    setSignedAs(null);
    setSignedNetwork(null);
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
    const receipt = await confirmArcUsdcTransfer(publicClient, hash, {
      sender: address,
      recipient,
      units: parseUsdcAmount(displayAmount),
    }, config);
    return { hash: receipt.transactionHash, explorerUrl: arcTransactionUrl(receipt.transactionHash, config) };
  }

  const value: SessionValue = {
    address,
    network,
    signedIn: !!address && signedAs === address && signedNetwork === network,
    signIn,
    connect,
    walletChoices,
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
