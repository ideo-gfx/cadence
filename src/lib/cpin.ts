import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { FRESH_COOKIE } from "./cpin-names";

/** Cadence PIN: a 4-digit PIN that unlocks the app. Stored only as a salted hash. */
export const CPIN_COOKIE = "cadence_cpin_ok";
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
export const RESET_MINUTES = 10;
// An unlock lasts until the app is closed, and never more than this long.
const UNLOCK_HOURS = 2;

const pepper = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? "cadence-dev-pepper";

export const isValidPin = (pin: string) => /^\d{4}$/.test(pin);

function digest(secret: string, salt: Buffer) {
  return scryptSync(secret + pepper(), salt, 32);
}

export function hashSecret(secret: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${digest(secret, salt).toString("hex")}`;
}

export function checkSecret(secret: string, stored: string) {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = digest(secret, Buffer.from(saltHex, "hex"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const newResetCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

const sign = (userId: string, issued: number) =>
  createHmac("sha256", pepper()).update(`${userId}.${issued}`).digest("hex");

/** Marks this device as unlocked for this person. */
export async function setUnlocked(userId: string) {
  const issued = Date.now();
  (await cookies()).set(CPIN_COOKIE, `${userId}.${issued}.${sign(userId, issued)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    // No maxAge: a session cookie, gone when the app is closed.
  });
  // Tells the installed app "this launch was just unlocked" (see LockGuard).
  (await cookies()).set(FRESH_COOKIE, "1", { path: "/", maxAge: 60, sameSite: "lax" });
}

export async function clearUnlocked() {
  (await cookies()).delete(CPIN_COOKIE);
}

export async function isUnlocked(userId: string) {
  const raw = (await cookies()).get(CPIN_COOKIE)?.value;
  if (!raw) return false;
  const [id, issuedRaw, mac] = raw.split(".");
  const issued = Number(issuedRaw);
  if (id !== userId || !Number.isFinite(issued) || !mac) return false;
  if (Date.now() - issued > UNLOCK_HOURS * 3600_000) return false;
  const good = Buffer.from(sign(userId, issued));
  const given = Buffer.from(mac);
  return good.length === given.length && timingSafeEqual(good, given);
}
