import { describe, expect, it } from "vitest";
import { type EIP1193EventMap, type EIP1193Provider } from "viem";
import { parseEip6963Announcement } from "@/lib/wallet-discovery";

const provider: EIP1193Provider = {
  request: async <T>() => undefined as T,
  on: <Event extends keyof EIP1193EventMap>(_event: Event, _listener: EIP1193EventMap[Event]) => undefined,
  removeListener: <Event extends keyof EIP1193EventMap>(_event: Event, _listener: EIP1193EventMap[Event]) => undefined,
};

describe("EIP-6963 wallet discovery", () => {
  it("preserves the announced wallet identity and provider", () => {
    const wallet = parseEip6963Announcement({
      info: { uuid: "wallet-id", name: " MetaMask ", rdns: "io.metamask" },
      provider,
    });

    expect(wallet).toEqual({
      id: "eip6963:wallet-id",
      name: "MetaMask",
      rdns: "io.metamask",
      provider,
    });
  });

  it("rejects malformed announcements and non-provider objects", () => {
    expect(parseEip6963Announcement({ info: { uuid: "", name: "Wallet" }, provider })).toBeNull();
    expect(parseEip6963Announcement({ info: { uuid: "wallet-id", name: "Wallet" }, provider: {} })).toBeNull();
    expect(parseEip6963Announcement({ info: { uuid: "wallet-id", name: " " }, provider })).toBeNull();
  });
});
