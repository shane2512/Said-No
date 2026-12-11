"use client";

import { useEffect, useState } from "react";
import { signInMessage } from "@/lib/signin-message";
import { setAuthToken } from "./api";
import { stringToHex, type EIP1193Provider } from "viem";
import { connectArcWallet, sendArcUsdc } from "@/lib/arc-wallet";
import { createArcPublicClient, waitForArcTransactionReceipt } from "@/lib/arc-client";
import { arcTransactionUrl, getArcConfig } from "@/lib/arc-config";

const LIFETIME_MS = 8 * 3_600_000;

/** Connected wallet plus a signed sign-in that unlocks that wallet's own memories. */
export function useSession() {
  const [signedAs, setSignedAs] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [provider, setProvider] = useState<EIP1193Provider | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Switching or disconnecting a wallet drops the previous wallet's access.
  useEffect(() => {
    if (signedAs && signedAs !== address) {
      setAuthToken(null);
      setSignedAs(null);
    }
  }, [address, signedAs]);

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

  async function connect(): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      const ethereum = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
      if (!ethereum) throw new Error("Install an EVM wallet such as MetaMask.");
      const connected = await connectArcWallet(ethereum);
      setProvider(ethereum);
      setAddress(connected.address);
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

  async function sendUsdc(recipient: string, displayAmount: string): Promise<{ hash: `0x${string}`; explorerUrl: string }> {
    if (!address || !provider) throw new Error("Connect an Arc wallet first.");
    const { client } = await connectArcWallet(provider);
    const publicClient = createArcPublicClient();
    const hash = await sendArcUsdc(client, publicClient, address, recipient, displayAmount);
    await waitForArcTransactionReceipt(publicClient, hash);
    return { hash, explorerUrl: arcTransactionUrl(hash, getArcConfig()) };
  }

  return { address, signedIn: !!address && signedAs === address, signIn, connect, disconnect, sendUsdc, busy, error };
}
