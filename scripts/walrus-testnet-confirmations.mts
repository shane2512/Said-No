import { morseConfig } from "@arcadiasystems/morse-sdk";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import {
  blobIdFromInt, BlobNotRegisteredError, NotEnoughBlobConfirmationsError, StorageNodeAPIError, WalrusClient,
} from "@mysten/walrus";

async function main() {
  const [objectId] = process.argv.slice(2);
  if (!objectId || !/^0x[0-9a-fA-F]{64}$/.test(objectId)) {
    throw new Error("Usage: node --import=tsx scripts/walrus-testnet-confirmations.mts <blob-object-id>");
  }
  const { rpcUrl } = morseConfig({ network: "testnet" });
  const sui = new SuiGrpcClient({ network: "testnet", baseUrl: rpcUrl });
  const walrus = new WalrusClient({ network: "testnet", suiClient: sui });
  const [blob, { committee }, staking] = await Promise.all([
    walrus.getBlobObject(objectId), walrus.systemState(), walrus.stakingState(),
  ]);
  if (!blob.deletable) throw new Error("This check expects a deletable Walrus blob object.");
  if (blob.storage.end_epoch <= committee.epoch) throw new Error("This Walrus registration has expired.");
  if (staking.epoch !== committee.epoch) throw new Error("Walrus committee is changing epochs. Try again after it settles.");

  const blobId = blobIdFromInt(BigInt(blob.blob_id));
  const members = staking.committee[0].contents;
  const totals: Record<string, { nodes: number; shards: number }> = {};
  type Confirmation = Awaited<ReturnType<WalrusClient["getStorageConfirmationFromNode"]>>;
  const confirmations = new Array<Confirmation | null>(members.length).fill(null);
  for (let offset = 0; offset < members.length; offset += 20) {
    await Promise.all(members.slice(offset, offset + 20).map(async ({ value: shards }, index) => {
      let outcome: string;
      try {
        const nodeIndex = offset + index;
        const confirmation = await walrus.getStorageConfirmationFromNode({
          nodeIndex, blobId, objectId, deletable: true, signal: AbortSignal.timeout(4_000),
        });
        confirmations[nodeIndex] = confirmation;
        outcome = confirmation ? "confirmation received" : "no signed confirmation";
      } catch (error) {
        if (error instanceof BlobNotRegisteredError) outcome = "NOT_REGISTERED";
        else if (error instanceof StorageNodeAPIError && error.status) outcome = `HTTP ${error.status}`;
        else outcome = "connection, timeout, or SDK error";
      }
      const count = totals[outcome] ??= { nodes: 0, shards: 0 };
      count.nodes += 1;
      count.shards += shards.length;
    }));
  }
  let sdkCertificate = "no confirmations";
  if (confirmations.some(Boolean)) {
    try {
      await walrus.certificateFromConfirmations({
        confirmations, blobId, blobObjectId: objectId, deletable: true,
      });
      sdkCertificate = "assembled locally";
    } catch (error) {
      sdkCertificate = error instanceof NotEnoughBlobConfirmationsError
        ? "insufficient valid signatures"
        : "assembly failed";
    }
  }
  console.log(JSON.stringify({
    epoch: committee.epoch,
    registeredEpoch: blob.registered_epoch,
    certifiedEpoch: blob.certified_epoch,
    totalShards: staking.n_shards,
    quorumShards: Math.floor(2 * staking.n_shards / 3) + 1,
    totals,
    sdkCertificate,
  }, null, 2));
}

const timeout = setTimeout(() => {
  console.error("Testnet confirmation check exceeded 45 seconds.");
  process.exit(1);
}, 45_000);
try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Testnet confirmation check failed.");
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
