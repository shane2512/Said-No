import { describe, expect, it } from "vitest";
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
