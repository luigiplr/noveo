// Subresource Integrity checks with Web Crypto: an extension's tarball must hash to the
// `dist.integrity` npm published for that exact version ("sha512-<base64>"). Web Crypto is in
// the tab, in Workers and in Node, so this runs in all three.

const ALGORITHMS = { sha512: "SHA-512", sha384: "SHA-384", sha256: "SHA-256" } as const;
type Algorithm = keyof typeof ALGORITHMS;
const STRENGTH: Algorithm[] = ["sha512", "sha384", "sha256"];

/** The strongest hash in an SRI string (several may be listed, space-separated). Null when none is usable. */
export function parseIntegrity(sri: string): { algorithm: Algorithm; digest: string } | null {
  const found = new Map<Algorithm, string>();
  for (const part of sri.trim().split(/\s+/)) {
    const m = /^(sha512|sha384|sha256)-([A-Za-z0-9+/]+={0,2})(?:\?.*)?$/.exec(part);
    if (m && !found.has(m[1] as Algorithm)) found.set(m[1] as Algorithm, m[2]!);
  }
  for (const a of STRENGTH) if (found.has(a)) return { algorithm: a, digest: found.get(a)! };
  return null;
}

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** "sha512-<base64>" for these bytes. */
export async function integrityOf(bytes: Uint8Array, algorithm: Algorithm = "sha512"): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest(ALGORITHMS[algorithm], bytes as Uint8Array<ArrayBuffer>));
  return `${algorithm}-${base64(sum)}`;
}

/** Whether `bytes` match `sri`. A missing or unusable integrity string never matches. */
export async function verifyIntegrity(bytes: Uint8Array, sri: string | undefined): Promise<boolean> {
  const want = sri ? parseIntegrity(sri) : null;
  if (!want) return false;
  return (await integrityOf(bytes, want.algorithm)) === `${want.algorithm}-${want.digest}`;
}

export class IntegrityError extends Error {
  constructor(what: string) {
    super(`${what} doesn't match what npm published, so it wasn't installed.`);
    this.name = "IntegrityError";
  }
}
