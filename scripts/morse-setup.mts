import { SuiGrpcClient } from "@mysten/sui/grpc";
import {
  KeypairAdapter,
  RpcPublicationReader,
  StorageMode,
  createCollection,
  createPublication,
  morseConfig,
} from "@arcadiasystems/morse-sdk";
import { morseSignerKeyName } from "../src/lib/morse-signer-config.mjs";

const network = process.env.MORSE_NETWORK?.trim() === "mainnet" ? "mainnet" : "testnet";
const signerKeyName = morseSignerKeyName(process.env, network);

async function main(): Promise<void> {
  const prefix = network === "mainnet" ? "MORSE_MAINNET" : "MORSE";
  const privateKey = (process.env[signerKeyName] ?? "").trim();
  const publicationId = (process.env[`${prefix}_PUBLICATION_ID`] ?? "").trim();
  const publisherCapId = (process.env[`${prefix}_PUBLISHER_CAP_ID`] ?? "").trim();
  const collectionName = (process.env[`${prefix}_COLLECTION_NAME`] ?? "decisions").trim() || "decisions";

  if (!privateKey) throw new Error(`Set ${signerKeyName} to a server-only suiprivkey1... Bech32 key.`);

  const config = morseConfig({ network });
  const client = new SuiGrpcClient({ network, baseUrl: config.rpcUrl });
  const adapter = KeypairAdapter.fromSecretKey(privateKey, client);

  let chosenPublicationId = publicationId;
  let chosenPublisherCapId = publisherCapId;

  if (!chosenPublicationId || !chosenPublisherCapId) {
    const publication = await createPublication(adapter, config, {
      name: "Said-No decisions",
      slug: `said-no-${network}-${Date.now()}`,
    });
    chosenPublicationId = publication.publicationId;
    chosenPublisherCapId = publication.publisherCapId;
    console.log(`${prefix}_PUBLICATION_ID=${chosenPublicationId}`);
    console.log(`${prefix}_PUBLISHER_CAP_ID=${chosenPublisherCapId}`);
  }

  const { toPublicationId, toPublisherCapId } = await import("@arcadiasystems/morse-sdk");
  const publicationIdBrand = toPublicationId(chosenPublicationId);
  const reader = RpcPublicationReader.fromMorseConfig(config, client);
  const publication = await reader.getPublication(publicationIdBrand);
  if (!publication.collections.some((collection) => collection.name === collectionName)) {
    await createCollection(adapter, config, {
      publicationId: publicationIdBrand,
      publisherCapId: toPublisherCapId(chosenPublisherCapId),
      name: collectionName,
      storageMode: StorageMode.Blob,
    });
  }
  console.log(`${prefix}_COLLECTION_NAME=${collectionName}`);
}

main().catch((error: unknown) => {
  const privateKey = process.env[signerKeyName]?.trim() ?? "";
  const message = error instanceof Error ? error.message : String(error);
  const redacted = privateKey ? message.replaceAll(privateKey, "[redacted signer]") : message;
  console.error(redacted.replace(/suiprivkey1[0-9a-z]+/gi, "[redacted signer]"));
  process.exitCode = 1;
});
