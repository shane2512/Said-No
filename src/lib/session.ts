import { createHmac, timingSafeEqual } from "node:crypto";
import { getAddress, verifyMessage } from "viem";

type Deps = { secret: string; now: () => number };

import { signInMessage } from "./signin-message";
export { signInMessage };

const mac = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

export const issueToken = (address: string, expires: number, secret: string) => {
  const payload = `${address}.${expires}`;
  return `${payload}.${mac(payload, secret)}`;
};

export async function verifySignIn(
  input: { address: string; expires: number; signature: string },
  deps: Deps,
): Promise<{ token: string } | { error: string }> {
  if (input.expires <= deps.now()) return { error: "expired" };
  if (input.expires > deps.now() + 24 * 3_600_000) return { error: "too long" };
  try {
    const address = getAddress(input.address);
    const valid = await verifyMessage({
      address,
      message: signInMessage(address, input.expires),
      signature: input.signature as `0x${string}`,
    });
    if (!valid) return { error: "bad signature" };
    return { token: issueToken(address, input.expires, deps.secret) };
  } catch {
    return { error: "bad signature" };
  }
}

export function ownerFromRequest(req: Request, deps: Deps): string | undefined {
  const header = req.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const parts = token?.split(".");
  if (!parts || parts.length !== 3) return undefined;
  const [address, expires, given] = parts;
  const want = mac(`${address}.${expires}`, deps.secret);
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
  return Number(expires) > deps.now() ? address : undefined;
}

const SESSION_HOURS = 8;
export const sessionLifetimeMs = SESSION_HOURS * 3_600_000;

export function sessionSecret(env: Record<string, string | undefined> = process.env): string {
  const s = (env.SESSION_SECRET || env.MORSE_PRIVATE_KEY || "").trim();
  if (s) return s;
  if (env.NODE_ENV === "production") throw new Error("no session secret configured");
  return "dev-only-secret";
}

export const requestOwner = (req: Request) => {
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ") || !authorization.slice(7)) return undefined;
  return ownerFromRequest(req, { secret: sessionSecret(), now: Date.now });
};
