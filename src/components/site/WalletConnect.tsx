"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useSession } from "./useSession";

type Props = {
  label?: string;
  className?: string;
  style?: CSSProperties;
};

export default function WalletConnect({ label = "Connect EVM wallet", className = "btn", style }: Props) {
  const session = useSession();
  const [choices, setChoices] = useState<{ id: string; name: string; rdns?: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    dialog.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const buttons = dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const first = buttons?.[0];
      const last = buttons?.[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [open]);

  async function beginConnect() {
    setDiscovering(true);
    setDiscoveryError("");
    try {
      const available = await session.discoverWallets();
      if (available.length > 1) {
        setChoices(available);
        setOpen(true);
        return;
      }
      await session.connect(available[0]?.id);
    } catch (error) {
      setDiscoveryError(error instanceof Error ? error.message : "Could not find available wallets.");
    } finally {
      setDiscovering(false);
    }
  }

  async function chooseWallet(id: string) {
    if (await session.connect(id)) setOpen(false);
  }

  return (
    <>
      <button
        className={className}
        style={style}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={session.busy || discovering}
        onClick={() => void beginConnect()}
      >
        {discovering ? "Finding wallets…" : label}
      </button>
      {discoveryError && <p className="wallet-picker-error" role="alert">{discoveryError}</p>}
      {open && (
        <div
          className="wallet-picker-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            ref={dialog}
            className="wallet-picker"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-picker-title"
            aria-describedby="wallet-picker-description"
          >
            <div className="wallet-picker-head">
              <h2 id="wallet-picker-title">Choose a wallet</h2>
              <button className="wallet-picker-close" type="button" onClick={() => setOpen(false)} aria-label="Close wallet picker">×</button>
            </div>
            <p id="wallet-picker-description">Choose which installed wallet to connect.</p>
            <div className="wallet-picker-options">
              {choices.map((choice) => (
                <button
                  className="wallet-picker-option"
                  key={choice.id}
                  type="button"
                  disabled={session.busy}
                  onClick={() => void chooseWallet(choice.id)}
                >
                  <span>{choice.name}</span>
                  {choice.rdns && <small>{choice.rdns}</small>}
                </button>
              ))}
            </div>
            {session.error && <p className="wallet-picker-error" role="alert">{session.error}</p>}
          </div>
        </div>
      )}
    </>
  );
}
