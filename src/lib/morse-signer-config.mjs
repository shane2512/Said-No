/**
 * @param {Record<string, string | undefined>} env
 * @param {"testnet" | "mainnet"} network
 */
export function morseSignerKeyName(env, network) {
  return network === "mainnet" && env.MORSE_MAINNET_USE_TESTNET_SIGNER !== "true"
    ? "MORSE_MAINNET_PRIVATE_KEY"
    : "MORSE_PRIVATE_KEY";
}
