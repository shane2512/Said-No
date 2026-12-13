import { describe, it, expect } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { issueToken, ownerFromRequest, signInMessage, verifySignIn } from "@/lib/session";

const secret = "test-secret";
const now = 1_800_000_000_000;

describe("wallet sessions", () => {
  it("accepts a sign-in signed by the address owner and returns a token for it", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const address = account.address;
    const expires = now + 3_600_000;
    const signature = await account.signMessage({ message: signInMessage(address, expires) });
    const out = await verifySignIn({ address, expires, signature, network: "testnet" }, { secret, now: () => now });
    expect("token" in out).toBe(true);
    if ("token" in out) {
      const request = new Request("http://x", { headers: { authorization: `Bearer ${out.token}` } });
      expect(ownerFromRequest(request, { secret, now: () => now }, "testnet")).toBe(address);
      expect(ownerFromRequest(request, { secret, now: () => now }, "mainnet")).toBeUndefined();
    }
  });

  it("rejects a signature from a different wallet", async () => {
    const victim = privateKeyToAccount(generatePrivateKey()).address;
    const attacker = privateKeyToAccount(generatePrivateKey());
    const expires = now + 1000;
    const signature = await attacker.signMessage({ message: signInMessage(victim, expires) });
    expect(await verifySignIn({ address: victim, expires, signature, network: "testnet" }, { secret, now: () => now })).toEqual({ error: "bad signature" });
  });

  it("uses the selected network's contract-wallet verifier when EOA recovery does not match", async () => {
    const victim = privateKeyToAccount(generatePrivateKey()).address;
    const signer = privateKeyToAccount(generatePrivateKey());
    const expires = now + 1000;
    const signature = await signer.signMessage({ message: signInMessage(victim, expires, "mainnet") });
    const out = await verifySignIn(
      { address: victim, expires, signature, network: "mainnet" },
      {
        secret,
        now: () => now,
        verifyContractSignature: async ({ address, network }) => address === victim && network === "mainnet",
      },
    );
    expect("token" in out).toBe(true);
  });

  it("rejects a sign-in message signed for a different Arc network", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const address = account.address;
    const expires = now + 1000;
    const signature = await account.signMessage({ message: signInMessage(address, expires, "testnet") });
    expect(await verifySignIn(
      { address, expires, signature, network: "mainnet" },
      { secret, now: () => now },
    )).toEqual({ error: "bad signature" });
  });

  it("rejects an expired sign-in and an expired or forged token", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const address = account.address;
    const signature = await account.signMessage({ message: signInMessage(address, now - 1, "testnet") });
    expect(await verifySignIn({ address, expires: now - 1, signature, network: "testnet" }, { secret, now: () => now })).toEqual({ error: "expired" });
    const old = issueToken(address, now - 1, secret, "testnet");
    const req = (t: string) => new Request("http://x", { headers: { authorization: `Bearer ${t}` } });
    expect(ownerFromRequest(req(old), { secret, now: () => now }, "testnet")).toBeUndefined();
    const good = issueToken(address, now + 1000, secret, "testnet");
    expect(ownerFromRequest(req(good + "x"), { secret, now: () => now }, "testnet")).toBeUndefined();
    expect(ownerFromRequest(req(good), { secret: "other", now: () => now }, "testnet")).toBeUndefined();
    expect(ownerFromRequest(new Request("http://x"), { secret, now: () => now }, "testnet")).toBeUndefined();
  });
});
