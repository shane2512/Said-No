import { morseConfig, toBlobObjectId, toPublicationId, toPublisherCapId, toSuiAddress } from "@arcadiasystems/morse-sdk";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { WalrusClient } from "@mysten/walrus";
import { prepareMorseEntry } from "../src/lib/morse-entry-transaction.mjs";

async function main() {
  const [signer, publication, publisherCap, blobObject, collection = "decisions"] = process.argv.slice(2);
  if (!signer || !publication || !publisherCap || !blobObject) {
    console.error("Usage: node --import=tsx scripts/morse-testnet-preflight.mts <signer-address> <publication-id> <publisher-cap-id> <blob-object-id> [collection]");
    process.exitCode = 1;
    return;
  }
  const address = toSuiAddress(signer);
  const publicationId = toPublicationId(publication);
  const publisherCapId = toPublisherCapId(publisherCap);
  const blobObjectId = toBlobObjectId(blobObject);
  const config = morseConfig({ network: "testnet" });
  const signal = AbortSignal.timeout(20_000);
  const sui = new SuiGrpcClient({ network: "testnet", baseUrl: config.rpcUrl });
  const walrus = new WalrusClient({ network: "testnet", suiClient: sui });
  const [{ object }, blob, state] = await Promise.all([
    sui.getObject({ objectId: blobObjectId, signal }),
    walrus.getBlobObject(blobObjectId),
    walrus.systemState(),
  ]);
  if (object.owner.$kind !== "AddressOwner" || toSuiAddress(object.owner.AddressOwner) !== address) {
    throw new Error("The blob object must be owned by the Morse Testnet signer.");
  }
  if (!blob.deletable || blob.certified_epoch === null || blob.storage.end_epoch <= state.committee.epoch) {
    throw new Error("Use a certified, unexpired, deletable Testnet Walrus blob object.");
  }
  await prepareMorseEntry({
    address,
    async simulateTransaction(transaction, signal) {
      transaction.setSender(address);
      const result = await sui.simulateTransaction({ transaction, include: { commandResults: true }, signal });
      if (result.$kind !== "Transaction" || !result.commandResults) {
        throw new Error("Sui Testnet did not return a successful Morse simulation.");
      }
      return result.commandResults.map((command) => command.returnValues.map((value) => value.bcs));
    },
  }, config, {
    publicationId, publisherCapId, collectionName: collection, blobObjectId,
    name: "said-no-decision", contentType: "application/json", signal,
  });
  console.log("Morse Testnet addEntry simulation passed. No transaction was signed or submitted.");
}

const timeout = setTimeout(() => {
  console.error("Morse Testnet preflight timed out.");
  process.exit(1);
}, 25_000);
try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Morse Testnet preflight failed.");
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
