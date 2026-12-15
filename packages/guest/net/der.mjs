// The few DER (X.509) pieces certs.mjs writes, by hand. @peculiar/x509 did this, but on the
// emulated CPU it took 210-270 ms a certificate (2.5 s for the CA), all of it in its ASN.1
// classes: signing with WebCrypto takes about 1 ms (measured in the guest, 2026-12-15). These
// certificates have a fixed shape, so their bytes are put together here directly.

const len = (n) => (n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : n < 0x10000 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255]);
const tlv = (tag, ...parts) => {
  const body = Buffer.concat(parts.map((p) => Buffer.from(p)));
  return Buffer.concat([Buffer.from([tag, ...len(body.length)]), body]);
};
export const seq = (...p) => tlv(0x30, ...p);
export const set = (...p) => tlv(0x31, ...p);
/** An unsigned INTEGER from big-endian bytes: no leading zeros, and a 0 before a high bit. */
export function int(bytes) {
  let b = Buffer.from(bytes);
  while (b.length > 1 && b[0] === 0 && b[1] < 0x80) b = b.subarray(1);
  return tlv(0x02, b[0] >= 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
}
export const bool = (v) => tlv(0x01, [v ? 0xff : 0]);
export const octets = (b) => tlv(0x04, b);
export const bits = (b, unused = 0) => tlv(0x03, [unused], b);
export const utf8 = (s) => tlv(0x0c, Buffer.from(s, "utf8"));
/** An explicit context tag [n], constructed. */
export const ctx = (n, ...p) => tlv(0xa0 + n, ...p);
/** An implicit context tag [n], primitive (a GeneralName's dNSName or iPAddress). */
export const ctxPrim = (n, b) => tlv(0x80 + n, b);

/** An OBJECT IDENTIFIER from its dotted form. */
export function oid(dotted) {
  const [a, b, ...rest] = dotted.split(".").map(Number);
  const out = [40 * a + b];
  for (let v of rest) {
    const s = [v & 0x7f];
    while ((v >>= 7)) s.unshift(0x80 | (v & 0x7f));
    out.push(...s);
  }
  return tlv(0x06, out);
}

/** UTCTime through 2049, GeneralizedTime after (RFC 5280 4.1.2.5). */
export function time(d) {
  const iso = d.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z"; // YYYYMMDDHHMMSSZ
  return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(iso.slice(2))) : tlv(0x18, Buffer.from(iso));
}

/** WebCrypto's ECDSA signature (r and s, 32 bytes each for P-256) as X.509's Ecdsa-Sig-Value. */
export const ecdsaSig = (raw) => seq(int(raw.subarray(0, raw.length / 2)), int(raw.subarray(raw.length / 2)));

export const pem = (label, der) => `-----BEGIN ${label}-----\n${Buffer.from(der).toString("base64").replace(/.{64}/g, "$&\n").replace(/\n?$/, "\n")}-----END ${label}-----\n`;
export const unpem = (text) => Buffer.from(text.replace(/-----[^-]+-----|\s/g, ""), "base64");
