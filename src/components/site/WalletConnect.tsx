"use client";

import { useSession } from "./useSession";

export function WalletChoices() {
  const session = useSession();
  if (session.address || session.walletChoices.length === 0) return null;
  return (
    <div aria-label="Choose a wallet" style={{ display: "flex", gap: "8rem", flexWrap: "wrap", marginTop: "10rem" }}>
      {session.walletChoices.map((wallet) => (
        <button key={wallet.id} className="btn" type="button" disabled={session.busy} onClick={() => void session.connect(wallet.id)}>
          {wallet.name}
        </button>
      ))}
    </div>
  );
}
