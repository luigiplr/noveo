// A shared session's code, its invite link, and the keys both come from. Pure (WebCrypto only):
// scripts/collab.test.mjs runs it in Node.
//
// The code is the whole secret: "kite-482-lamp-river", three words from the BIP39 English list
// (2048 words) and three digits, about 43 bits. Anyone who has it can join, so there is nothing
// else to send: the link is the code in the fragment (/join#kite-482-lamp-river), which never
// reaches a server. Everything a stranger could see is derived from it through PBKDF2 (600,000
// rounds of SHA-256), so a guess costs that much work, and HKDF splits the result into:
//   - the room id the public Nostr relays see (as Trystero's hash of it): finding a session
//     means guessing its code;
//   - Trystero's room password, which encrypts the WebRTC offers and answers on the relays;
//   - an AES-GCM key for every Yjs and presence update between peers, on top of WebRTC's own
//     DTLS, so a peer that reached the room without the code still reads nothing.
// A link-only secret (a short code plus 128 random bits in the link) would be stronger, but then
// a typed code alone could not join, and typing the code is the point of having one.
import { wordlist } from "@scure/bip39/wordlists/english.js";

const PBKDF2_ROUNDS = 600_000;
const WORDS = new Set(wordlist);
const enc = new TextEncoder();

/** A uniformly random integer below `n` (n ≤ 2^16), with no modulo bias. */
function randomBelow(n: number): number {
  const limit = 65536 - (65536 % n);
  const buf = new Uint16Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const r = buf[0]!;
    if (r < limit) return r % n;
  }
}

/** A new session code: "kite-482-lamp-river". */
export function newCode(): string {
  const w = () => wordlist[randomBelow(wordlist.length)];
  return `${w()}-${String(randomBelow(1000)).padStart(3, "0")}-${w()}-${w()}`;
}

/** The code's short form for headers and pills: its first word and the digits ("kite-482"). */
export const shortCode = (code: string) => code.split("-").slice(0, 2).join("-");

/**
 * A code from what someone typed or pasted: the code itself in any case and spacing, or a whole
 * invite link. Null when it isn't one.
 */
export function parseCode(input: string): string | null {
  let s = input.trim().toLowerCase();
  const link = /join[=#]/.exec(s); // /join#code, or the older /app#join=code
  if (link) s = s.slice(link.index + link[0].length);
  s = decodeURIComponent(s.replace(/[&?#].*$/, "")).replace(/[^a-z0-9]+/g, " ").trim();
  const parts = s.split(" ").filter(Boolean);
  const [a, digits, b, c, ...more] = parts;
  if (!a || !digits || !b || !c || more.length) return null;
  if (!/^\d{3}$/.test(digits) || ![a, b, c].every((x) => WORDS.has(x))) return null;
  return `${a}-${digits}-${b}-${c}`;
}

/** The invite link for a code, on this origin. */
export const linkOf = (code: string, origin = "https://noveo.dev") => `${origin}/join#${code}`;

/**
 * The code in a URL's fragment, or null. It may be a session code or a phone pairing code. On
 * /join the fragment is the bare code (/join#kite-482-lamp-river); anywhere, the older #join=code
 * form still works, for links already sent.
 */
export function codeInHash(hash: string, path = ""): string | null {
  const m = /(?:^#|&)join=([^&]+)/.exec(hash) ?? (/^\/join\/?$/.test(path) ? /^#([^&]+)/.exec(hash) : null);
  return m ? (parseCode(m[1]!) ?? parsePairCode(m[1]!)) : null;
}

// A phone's pairing code: 8 characters of Crockford base32 (40 bits), good for one minute and one
// use (pair.ts). It is not the session's secret, only the rendezvous where the laptop hands that
// over, so it can be short and can rotate. A guess costs the same PBKDF2 work as a session code.
const PAIR_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** How long a pairing code works (a new one takes its place). */
export const PAIR_TTL_MS = 60_000;

/** A new pairing code: "7K2M9QXD". */
export function newPairCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => PAIR_ALPHABET[b & 31]).join("");
}

/** A pairing code from what someone typed (any case, spaces or dashes, O/I/L read as 0/1/1), or null. */
export function parsePairCode(input: string): string | null {
  let s = input.trim();
  const link = /join[=#]/i.exec(s);
  if (link) s = s.slice(link.index + link[0].length).replace(/[&?#].*$/, "");
  const folded = s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(folded) ? folded : null;
}

/** The code as shown: "7K2M 9QXD". */
export const showPairCode = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

export type RoomKeys = {
  /** Trystero's room id. */
  roomId: string;
  /** Trystero's room password (encrypts signalling on the relays). */
  password: string;
  /** Encrypts and authenticates every update between peers. */
  key: CryptoKey;
};

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** The room id, password and update key for a code. Slow on purpose (PBKDF2), a few hundred ms. */
export async function deriveKeys(code: string, rounds = PBKDF2_ROUNDS): Promise<RoomKeys> {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
  const seed = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("noveo.collab.v1"), iterations: rounds }, base, 256);
  const hkdf = await crypto.subtle.importKey("raw", seed, "HKDF", false, ["deriveBits", "deriveKey"]);
  const part = (info: string) => crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode(info) }, hkdf, 256);
  const [room, password] = await Promise.all([part("room"), part("password")]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("updates") },
    hkdf,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { roomId: hex(room).slice(0, 32), password: hex(password), key };
}

/** AES-GCM: a random 12-byte IV, then the ciphertext and its tag. */
export async function seal(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data as Uint8Array<ArrayBuffer>));
  const box = new Uint8Array(12 + out.length);
  box.set(iv);
  box.set(out, 12);
  return box;
}

/** The plaintext of a sealed box, or null when it was not sealed with this key or was changed. */
export async function unseal(key: CryptoKey, box: Uint8Array): Promise<Uint8Array | null> {
  if (box.length < 12 + 16) return null;
  try {
    const b = box as Uint8Array<ArrayBuffer>;
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, key, b.subarray(12)));
  } catch {
    return null;
  }
}
