import { addEntry } from "@arcadiasystems/morse-sdk";

/**
 * Capture the SDK's internally built transaction after its simulation and
 * return-value validation succeed. This adapter cannot sign or submit.
 * @param {Pick<import("@arcadiasystems/morse-sdk").WalletAdapter, "address" | "simulateTransaction">} adapter
 * @param {Parameters<typeof addEntry>[1]} config
 * @param {Parameters<typeof addEntry>[2]} args
 * @returns {Promise<import("@mysten/sui/transactions").Transaction>}
 */
export async function prepareMorseEntry(adapter, config, args) {
  const simulated = new Error("Morse entry simulation complete.");
  /** @type {import("@mysten/sui/transactions").Transaction | undefined} */
  let transaction;
  try {
    await addEntry({
      address: adapter.address,
      simulateTransaction: adapter.simulateTransaction.bind(adapter),
      signAndExecuteTransaction: async (tx) => {
        transaction = tx;
        throw simulated;
      },
    }, config, args);
  } catch (error) {
    if (error === simulated && transaction) return transaction;
    throw error;
  }
  throw new Error("Morse did not prepare an entry transaction.");
}
