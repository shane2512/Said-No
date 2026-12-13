import { DAPP_NAME } from "./identity";
import type { ArcNetwork } from "./arc-config";

export const signInMessage = (address: string, expires: number, network: ArcNetwork = "testnet") =>
  `${DAPP_NAME} sign-in\nNetwork: Arc ${network}\nAddress: ${address}\nExpires: ${expires}\nThis only unlocks your own memories. It does not move funds.`;
