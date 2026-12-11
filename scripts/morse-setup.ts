import { SuiGrpcClient } from "@mysten/sui/grpc";
import {
  KeypairAdapter,
  RpcPublicationReader,
  StorageMode,
  createCollection,
  createPublication,
  morseConfig,
} from "@arcadiasystems/morse-sdk";

const privateKey = (process.env.MORSE_PRIVATE_KEY ?? "").trim();
const network = process.env.MORSE_NETWORK?.trim() === "mainnet" ? "mainnet" : "testnet";
const publicationId = (process.env.MORSE_PUBLICATION_ID ?? "").trim();
const publisherCapId = (process.env.MORSE_PUBLISHER_CAP_ID ?? "").trim();
const collectionName = (process.env.MORSE_COLLECTION_NAME ?? "decisions").trim() || "decisions";

if (!privateKey) throw new Error("Set MORSE_PRIVATE_KEY to a server-only suiprivkey1... Bech32 key.");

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
  console.log(`MORSE_PUBLICATION_ID=${chosenPublicationId}`);
  console.log(`MORSE_PUBLISHER_CAP_ID=${chosenPublisherCapId}`);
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
console.log(`MORSE_COLLECTION_NAME=${collectionName}`);
