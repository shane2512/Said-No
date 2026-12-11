import { ARC_USDC_DECIMALS } from "./arc-config";

const USDC_SCALE = 10n ** BigInt(ARC_USDC_DECIMALS);
const MAX_UINT256 = (1n << 256n) - 1n;

/** Parses a human-entered USDC amount using integer arithmetic only. */
export function parseUsdcAmount(value: string): bigint {
  const input = value.trim();
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(input);
  if (!match) throw new Error("Enter a positive USDC amount using decimal digits only.");
  const fraction = match[2] ?? "";
  if (fraction.length > ARC_USDC_DECIMALS) {
    throw new Error(`USDC supports at most ${ARC_USDC_DECIMALS} decimal places.`);
  }
  const whole = BigInt(match[1]);
  const fractionalUnits = BigInt((fraction + "0".repeat(ARC_USDC_DECIMALS)).slice(0, ARC_USDC_DECIMALS) || "0");
  const units = whole * USDC_SCALE + fractionalUnits;
  if (units <= 0n) throw new Error("USDC amount must be greater than zero.");
  if (units > MAX_UINT256) throw new Error("USDC amount exceeds the ERC-20 uint256 limit.");
  return units;
}

/** Formats USDC atomic units without converting through a floating-point number. */
export function formatUsdcAmount(units: bigint): string {
  if (units < 0n) throw new Error("USDC units cannot be negative.");
  const whole = units / USDC_SCALE;
  const remainder = units % USDC_SCALE;
  if (remainder === 0n) return whole.toString();
  const fraction = remainder.toString().padStart(ARC_USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${whole}.${fraction}`;
}
