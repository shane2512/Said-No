import { parseAbiItem, type PublicClient } from "viem";
import { formatUsdcAmount } from "./arc-amount";
import { parseUsdcAmount } from "./arc-amount";
import { getArcConfig, normalizeArcAddress, type ArcConfig } from "./arc-config";
import { createArcPublicClient, readArcUsdcBalance, simulateArcUsdcTransfer, type ArcPublicClient } from "./arc-client";
import type { ChainSource } from "./chain-types";

const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const HISTORY_LOOKBACK_BLOCKS = 50_000n;
const LOG_QUERY_BLOCKS = 5_000n;

type OutgoingTransferLog = {
  blockNumber: bigint;
  args: { to?: `0x${string}`; value?: bigint };
};

export function createArcChainSource(
  client: ArcPublicClient = createArcPublicClient(),
  config: ArcConfig = getArcConfig(),
): ChainSource {
  return {
    async getBalance(owner) {
      const balance = await readArcUsdcBalance(client, normalizeArcAddress(owner), config);
      return Number(balance.display);
    },
    async listOutgoing(sender, max) {
      if (max <= 0) return [];
      const normalized = normalizeArcAddress(sender);
      const latest = await client.getBlockNumber();
      const fromBlock = latest > HISTORY_LOOKBACK_BLOCKS ? latest - HISTORY_LOOKBACK_BLOCKS : 0n;
      const logs: OutgoingTransferLog[] = [];
      let toBlock = latest;

      while (toBlock >= fromBlock && logs.length < max) {
        const chunkFromBlock = toBlock - fromBlock >= LOG_QUERY_BLOCKS - 1n
          ? toBlock - (LOG_QUERY_BLOCKS - 1n)
          : fromBlock;
        const chunkLogs = await client.getLogs({
          address: config.usdcAddress,
          event: transferEvent,
          args: { from: normalized },
          fromBlock: chunkFromBlock,
          toBlock,
        });
        logs.push(...(chunkLogs as OutgoingTransferLog[]).reverse());
        toBlock = chunkFromBlock - 1n;
      }

      const recentLogs = logs.slice(0, max);
      const ts = await Promise.all(recentLogs.map((log) => client.getBlock({ blockNumber: log.blockNumber }).then((b) => Number(b.timestamp))));
      return recentLogs.map((log, i) => ({
        recipient: normalizeArcAddress(log.args.to ?? "0x0000000000000000000000000000000000000000"),
        amount: Number(formatUsdcAmount(log.args.value ?? 0n)),
        ts: ts[i],
      }));
    },
    async dryRun(sender, recipient, amount) {
      await simulateArcUsdcTransfer(
        client,
        normalizeArcAddress(sender),
        normalizeArcAddress(recipient),
        parseUsdcAmount(amount.toString()),
        config,
      );
      return true;
    },
  };
}
