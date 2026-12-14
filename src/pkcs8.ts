// A GitHub App's private key comes as PKCS#1 ("BEGIN RSA PRIVATE KEY"), and WebCrypto, which
// signs the app's JWTs in the browser (@octokit/auth-app → universal-github-app-jwt), imports
// only PKCS#8. The wrap is fixed (RFC 5208: version 0, the rsaEncryption algorithm, the PKCS#1
// key as an octet string), so it is written out here rather than pulling in an ASN.1 library
// for one structure. scripts/pkcs8.test.mjs checks the result against WebCrypto.

/** A DER length: short form under 128, else 0x80 | byte count, then the bytes. */
function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const bytes: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return [0x80 | bytes.length, ...bytes];
}
const der = (tag: number, body: Uint8Array | number[]) => [tag, ...derLength(body.length), ...body];

// version INTEGER 0, then AlgorithmIdentifier { rsaEncryption (1.2.840.113549.1.1.1), NULL }.
const VERSION = [0x02, 0x01, 0x00];
const RSA = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The key as PKCS#8 PEM ("BEGIN PRIVATE KEY"); a key already in PKCS#8 comes back as it is. */
export function toPkcs8(pem: string): string {
  const m = pem.match(/-----BEGIN RSA PRIVATE KEY-----([\s\S]+?)-----END RSA PRIVATE KEY-----/);
  if (!m) return pem.trim();
  const pkcs1 = Uint8Array.from(atob(m[1]!.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const body = new Uint8Array([...VERSION, ...RSA, ...der(0x04, pkcs1)]);
  const out = b64(new Uint8Array(der(0x30, body)));
  return `-----BEGIN PRIVATE KEY-----\n${out.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
}
