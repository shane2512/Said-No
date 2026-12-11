import { describe, expect, it, vi } from "vitest";
import { getArcConfig } from "@/lib/arc-config";
import { createArcChainSource } from "@/lib/arc-chain-source";
import type { ArcPublicClient } from "@/lib/arc-client";

describe("Arc outgoing transfer history", () => {
  it("queries bounded block ranges newest-first until it has enough transfers", async () => {
    const sender = "0x1111111111111111111111111111111111111111";
    const newestRecipient = "0x2222222222222222222222222222222222222222";
    const olderRecipient = "0x3333333333333333333333333333333333333333";
    const ranges: { fromBlock: bigint; toBlock: bigint }[] = [];
    const getLogs = vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
      ranges.push({ fromBlock, toBlock });
      if (fromBlock === 7_001n) {
        return [{ blockNumber: 11_999n, args: { to: newestRecipient, value: 2_500_000n } }];
      }
      return [{ blockNumber: 6_999n, args: { to: olderRecipient, value: 1_000_000n } }];
    });
    const client = {
      getBlockNumber: vi.fn(async () => 12_000n),
      getLogs,
      getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: blockNumber })),
    } as unknown as ArcPublicClient;

    const outgoing = await createArcChainSource(client, getArcConfig({})).listOutgoing(sender, 2);

    expect(ranges).toEqual([
      { fromBlock: 7_001n, toBlock: 12_000n },
      { fromBlock: 2_001n, toBlock: 7_000n },
    ]);
    expect(ranges.every(({ fromBlock, toBlock }) => toBlock - fromBlock < 5_000n)).toBe(true);
    expect(outgoing).toEqual([
      { recipient: newestRecipient, amount: 2.5, ts: 11_999 },
      { recipient: olderRecipient, amount: 1, ts: 6_999 },
    ]);
  });
});
