import { describe, expect, it, vi } from "vitest";
import { numberToHex, type EIP1193EventMap, type EIP1193Provider } from "viem";
import { connectArcAccount, connectArcWallet } from "@/lib/arc-wallet";
import { ARC_TESTNET_CHAIN_ID, getArcConfig } from "@/lib/arc-config";

const walletAddress = "0x52908400098527886e0f7030069857d2e4169ee7";

function mockProvider(handler: (method: string) => Promise<unknown>) {
  const request = vi.fn(async ({ method }: { method: string }) => handler(method));
  const provider: EIP1193Provider = {
    request: async <T>(args: { method: string }) => await request(args) as T,
    on: <Event extends keyof EIP1193EventMap>(_event: Event, _listener: EIP1193EventMap[Event]) => undefined,
    removeListener: <Event extends keyof EIP1193EventMap>(_event: Event, _listener: EIP1193EventMap[Event]) => undefined,
  };
  return { provider, request };
}

describe("Arc wallet connection", () => {
  it("requests the account without requiring wallet network-switch support", async () => {
    const { provider, request } = mockProvider(async (method) => {
      if (method === "eth_requestAccounts") return [walletAddress];
      throw Object.assign(new Error(`Request method ${method} is not supported`), { code: 4200 });
    });

    const address = await connectArcAccount(provider);

    expect(address).toBe("0x52908400098527886E0F7030069857D2E4169EE7");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({ method: "eth_requestAccounts" });
  });

  it("connects on the selected Arc network without calling the unsupported switch method", async () => {
    const { provider, request } = mockProvider(async (method) => {
      if (method === "eth_chainId") return numberToHex(ARC_TESTNET_CHAIN_ID);
      if (method === "eth_requestAccounts") return [walletAddress];
      throw Object.assign(new Error(`Request method ${method} is not supported`), { code: 4200 });
    });

    const connected = await connectArcWallet(provider, getArcConfig({}, "testnet"));

    expect(connected.address).toBe("0x52908400098527886E0F7030069857D2E4169EE7");
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({
      method: "wallet_switchEthereumChain",
    }));
  });

  it("gives manual network-switch instructions when the wallet cannot switch", async () => {
    const { provider } = mockProvider(async (method) => {
      if (method === "eth_chainId") return "0x1";
      if (method === "wallet_switchEthereumChain") {
        throw Object.assign(new Error("Request method wallet_switchEthereumChain is not supported"), { code: 4200 });
      }
      throw new Error(`Unexpected wallet method: ${method}`);
    });

    await expect(connectArcWallet(provider, getArcConfig({}, "testnet")))
      .rejects.toThrow(/cannot switch networks from the app.*Arc Testnet.*5042002/i);
  });
});
