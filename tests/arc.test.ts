import { describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, encodeEventTopics, numberToHex, type EIP1193Provider, type TransactionReceipt } from "viem";
import { arcUsdcTransferEvent, confirmArcUsdcTransfer, type ArcPublicClient } from "@/lib/arc-client";
import { connectArcWallet, sendArcUsdc, type ArcWalletClient } from "@/lib/arc-wallet";
import { listInjectedWallets, parseEip6963Announcement } from "@/lib/wallet-discovery";
import {
  ARC_TESTNET_CHAIN_ID,
  ARC_MAINNET_CHAIN_ID,
  ARC_MAINNET_EXPLORER_URL,
  ARC_MAINNET_RPC_URL,
  ARC_TESTNET_EXPLORER_URL,
  ARC_TESTNET_RPC_URL,
  ARC_USDC_ADDRESS,
  ARC_USDC_DECIMALS,
  arcTestnet,
  arcMainnet,
  arcExecutionAllowed,
  arcTransactionUrl,
  assertArcChainId,
  getArcConfig,
  normalizeArcAddress,
} from "@/lib/arc-config";
import { formatUsdcAmount, parseUsdcAmount } from "@/lib/arc-amount";

describe("Arc Testnet configuration", () => {
  it("uses the documented chain, RPC, explorer, and USDC contract values", () => {
    const config = getArcConfig({});
    expect(config).toEqual({
      network: "testnet",
      chainId: 5_042_002,
      rpcUrl: "https://rpc.testnet.arc.io",
      explorerUrl: "https://explorer.testnet.arc.io",
      usdcAddress: "0x3600000000000000000000000000000000000000",
      usdcDecimals: 6,
    });
    expect(ARC_TESTNET_CHAIN_ID).toBe(5_042_002);
    expect(ARC_TESTNET_RPC_URL).toBe(config.rpcUrl);
    expect(ARC_TESTNET_EXPLORER_URL).toBe(config.explorerUrl);
    expect(ARC_USDC_ADDRESS.toLowerCase()).toBe(config.usdcAddress.toLowerCase());
    expect(ARC_USDC_DECIMALS).toBe(6);
  });

  it("keeps native gas precision separate from ERC-20 USDC precision", () => {
    expect(arcTestnet.nativeCurrency.decimals).toBe(18);
    expect(arcMainnet.nativeCurrency.decimals).toBe(18);
    expect(ARC_USDC_DECIMALS).toBe(6);
  });

  it("configures Mainnet independently with its documented chain endpoints", () => {
    expect(getArcConfig({}, "mainnet")).toMatchObject({
      network: "mainnet",
      chainId: ARC_MAINNET_CHAIN_ID,
      rpcUrl: ARC_MAINNET_RPC_URL,
      explorerUrl: ARC_MAINNET_EXPLORER_URL,
    });
    expect(() => getArcConfig({ ARC_MAINNET_CHAIN_ID: "5042002" }, "mainnet")).toThrow(/ARC_MAINNET_CHAIN_ID/);
    expect(() => getArcConfig({ ARC_CHAIN_ID: "5042" }, "testnet")).toThrow(/ARC_CHAIN_ID/);
  });

  it("rejects a mismatched chain ID or USDC contract", () => {
    expect(() => getArcConfig({ ARC_CHAIN_ID: "1" })).toThrow(/ARC_CHAIN_ID/);
    expect(() => getArcConfig({ ARC_USDC_ADDRESS: "0x0000000000000000000000000000000000000001" })).toThrow(/does not match/);
    expect(() => getArcConfig({ ARC_USDC_ADDRESS: "not-an-address" })).toThrow(/valid EVM address/);
  });

  it("requires secure RPC and explorer URLs", () => {
    expect(() => getArcConfig({ ARC_RPC_URL: "http://rpc.example" })).toThrow(/HTTPS/);
    expect(() => getArcConfig({ ARC_EXPLORER_URL: "https://user:pass@example.com" })).toThrow(/credentials/);
  });

  it("validates the connected chain ID and creates explorer transaction URLs", () => {
    expect(() => assertArcChainId(ARC_TESTNET_CHAIN_ID)).not.toThrow();
    expect(() => assertArcChainId(1)).toThrow(/Wrong network/);
    const hash = `0x${"a".repeat(64)}`;
    expect(arcTransactionUrl(hash)).toBe(`${ARC_TESTNET_EXPLORER_URL}/tx/${hash}`);
    expect(() => arcTransactionUrl("fake-hash")).toThrow(/Invalid transaction hash/);
  });

  it("keeps Arc execution disabled unless explicitly enabled", () => {
    expect(arcExecutionAllowed({})).toBe(false);
    expect(arcExecutionAllowed({ ALLOW_ARC_EXECUTE: "false" })).toBe(false);
    expect(arcExecutionAllowed({ ALLOW_ARC_EXECUTE: "TRUE" })).toBe(false);
    expect(arcExecutionAllowed({ ALLOW_ARC_EXECUTE: "true" })).toBe(true);
    expect(arcExecutionAllowed({ ALLOW_ARC_EXECUTE: "true" }, "mainnet")).toBe(false);
    expect(arcExecutionAllowed({ ALLOW_ARC_MAINNET_EXECUTE: "true" }, "mainnet")).toBe(true);
  });
});

describe("EVM address normalization", () => {
  it("accepts lowercase addresses and returns their EIP-55 checksum form", () => {
    expect(normalizeArcAddress("0x52908400098527886e0f7030069857d2e4169ee7")).toBe(
      "0x52908400098527886E0F7030069857D2E4169EE7",
    );
  });

  it("accepts a correctly checksummed address and rejects invalid checksums", () => {
    expect(normalizeArcAddress("0x52908400098527886E0F7030069857D2E4169EE7")).toBe(
      "0x52908400098527886E0F7030069857D2E4169EE7",
    );
    expect(() => normalizeArcAddress("0x52908400098527886E0f7030069857D2E4169EE7")).toThrow(/checksum/);
    expect(() => normalizeArcAddress("0x1234")).toThrow(/valid EVM address/);
    expect(() => normalizeArcAddress("0x0000000000000000000000000000000000000000")).toThrow(/zero address/);
  });
});

describe("exact 6-decimal USDC amounts", () => {
  it.each([
    ["1", 1_000_000n],
    ["0.000001", 1n],
    ["12.34005", 12_340_050n],
    ["100000000000000000000.123456", 100000000000000000000123456n],
  ])("parses %s to integer base units", (amount, units) => {
    expect(parseUsdcAmount(amount)).toBe(units);
  });

  it.each([
    ["0"],
    ["0.000000"],
    ["-1"],
    ["+1"],
    ["1e-6"],
    [".5"],
    ["1."],
    ["1.0000001"],
    ["NaN"],
    ["115792089237316195423570985008687907853269984665640564039457584007913129639935"],
  ])("rejects invalid amount %s", (amount) => {
    expect(() => parseUsdcAmount(amount)).toThrow();
  });

  it("formats units exactly without floating-point rounding", () => {
    expect(formatUsdcAmount(0n)).toBe("0");
    expect(formatUsdcAmount(1n)).toBe("0.000001");
    expect(formatUsdcAmount(12_340_050n)).toBe("12.34005");
    expect(formatUsdcAmount(100000000000000000000123456n)).toBe("100000000000000000000.123456");
    expect(formatUsdcAmount(5_000_000n)).toBe("5");
    expect(() => formatUsdcAmount(-1n)).toThrow(/negative/);
  });
});

describe("Arc wallet connection", () => {
  const config = getArcConfig();
  const chainId = numberToHex(config.chainId);
  const address = `0x${"1".repeat(40)}`;

  it("connects without requesting a network switch when the wallet is already on Arc", async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_chainId") return chainId;
      if (method === "eth_requestAccounts") return [address];
      throw new Error(`Request method ${method} is not supported`);
    });
    const provider = { request } as unknown as EIP1193Provider;
    await expect(connectArcWallet(provider, config)).resolves.toMatchObject({ address });
    expect(request.mock.calls.map(([call]) => call.method)).toEqual(["eth_chainId", "eth_requestAccounts"]);
  });

  it("asks for a manual switch when the wallet lacks the switch method", async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_chainId") return "0x1";
      throw new Error(`Request method ${method} is not supported`);
    });
    await expect(connectArcWallet({ request } as unknown as EIP1193Provider, config))
      .rejects.toThrow("Select Arc Testnet (chain ID 5042002) in your wallet");
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ method: "eth_requestAccounts" }));
  });

  it("refuses to connect when the provider cannot report its chain", async () => {
    const request = vi.fn().mockRejectedValue(new Error("Request method eth_chainId is not supported"));
    await expect(connectArcWallet({ request } as unknown as EIP1193Provider, config))
      .rejects.toThrow(/cannot report its EVM network/);
    expect(request.mock.calls).toEqual([[{ method: "eth_chainId" }]]);
  });

  it("offers announced wallets alongside a legacy provider without duplicating an announcement", () => {
    const metaMask = { request: vi.fn(), isMetaMask: true };
    const rabby = { request: vi.fn(), isRabby: true };
    const announcement = parseEip6963Announcement({
      info: { uuid: "metamask-injected", name: "MetaMask" },
      provider: metaMask,
    });
    expect(announcement).not.toBeNull();
    expect(listInjectedWallets([announcement!], { request: vi.fn(), providers: [metaMask, rabby] }))
      .toMatchObject([{ name: "MetaMask", provider: metaMask }, { name: "Rabby", provider: rabby }]);
  });
});

describe("Arc USDC confirmation", () => {
  const config = getArcConfig();
  const hash = `0x${"a".repeat(64)}` as const;
  const replacement = `0x${"b".repeat(64)}` as const;
  const sender = `0x${"1".repeat(40)}` as const;
  const recipient = `0x${"2".repeat(40)}` as const;
  const units = 100_000n;
  const transfer = { sender, recipient, units };

  function withReceipt(status: TransactionReceipt["status"], hasExpectedTransfer = false) {
    const log = {
      address: config.usdcAddress,
      topics: encodeEventTopics({ abi: [arcUsdcTransferEvent], eventName: "Transfer", args: { from: sender, to: recipient } }),
      data: encodeAbiParameters([{ type: "uint256" }], [units]),
    };
    const receipt = { status, transactionHash: replacement, logs: hasExpectedTransfer ? [log] : [] };
    return { waitForTransactionReceipt: vi.fn().mockResolvedValue(receipt) } as unknown as ArcPublicClient;
  }

  it("accepts the confirmed replacement hash when the expected transfer occurred", async () => {
    await expect(confirmArcUsdcTransfer(withReceipt("success", true), hash, transfer, config))
      .resolves.toMatchObject({ transactionHash: replacement });
  });

  it("rejects reverts and successful transactions without the expected transfer", async () => {
    await expect(confirmArcUsdcTransfer(withReceipt("reverted"), hash, transfer, config))
      .rejects.toThrow(/payment reverted/);
    await expect(confirmArcUsdcTransfer(withReceipt("success"), hash, transfer, config))
      .rejects.toThrow(/did not contain the requested USDC transfer/);
  });

  it("keeps the submitted hash available when the receipt cannot be retrieved", async () => {
    const client = {
      waitForTransactionReceipt: vi.fn().mockRejectedValue(new Error("RPC unavailable")),
    } as unknown as ArcPublicClient;
    await expect(confirmArcUsdcTransfer(client, hash, transfer, config))
      .rejects.toThrow(arcTransactionUrl(hash, config));
  });

  it("simulates before using the connected wallet, then verifies the submitted payment", async () => {
    const simulateContract = vi.fn().mockResolvedValue({ result: true });
    const writeContract = vi.fn().mockResolvedValue(hash);
    const wallet = {
      getChainId: vi.fn().mockResolvedValue(config.chainId),
      getAddresses: vi.fn().mockResolvedValue([sender]),
      writeContract,
    } as unknown as ArcWalletClient;
    const client = Object.assign(withReceipt("success", true), {
      getChainId: vi.fn().mockResolvedValue(config.chainId),
      readContract: vi.fn().mockResolvedValue(config.usdcDecimals),
      simulateContract,
    });

    const submitted = await sendArcUsdc(wallet, client, sender, recipient, "0.10", config);
    expect(writeContract).toHaveBeenCalledWith(expect.objectContaining({
      account: sender,
      address: config.usdcAddress,
      args: [recipient, units],
    }));
    expect(simulateContract.mock.invocationCallOrder[0]).toBeLessThan(writeContract.mock.invocationCallOrder[0]!);
    await expect(confirmArcUsdcTransfer(client, submitted, transfer, config))
      .resolves.toMatchObject({ transactionHash: replacement });
  });
});
