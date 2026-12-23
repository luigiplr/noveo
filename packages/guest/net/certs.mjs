// Certificates for the guest's network proxy (proxy.mjs): a CA made once per disk, the
// first time the proxy runs, and a leaf per host signed by it, kept in memory. ECDSA P-256
// throughout: WebCrypto makes and signs with it in about a millisecond even on the emulated CPU
// (RSA keys would take seconds). The certificates' bytes are written by der.mjs.
import { createHash, createPrivateKey, webcrypto, X509Certificate } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { bits, bool, ctx, ctxPrim, ecdsaSig, int, octets, oid, pem, seq, set, time, unpem, utf8 } from "./der.mjs";

const ALG = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const DAY = 86_400_000;
const ECDSA_SHA256 = seq(oid("1.2.840.10045.4.3.2"));
const CA_NAME = "Noveo guest network CA (this disk only)";

const serial = () => { const b = webcrypto.getRandomValues(new Uint8Array(16)); b[0] &= 0x7f; b[0] |= 0x10; return b; };
const name = (cn) => seq(set(seq(oid("2.5.4.3"), utf8(cn))));
const ext = (id, critical, value) => seq(oid(id), ...(critical ? [bool(true)] : []), octets(value));

/** The key identifier of a public key in SPKI form: SHA-1 of its key bits (RFC 5280 4.2.1.2, method 1). */
const keyId = (spki) => createHash("sha1").update(spki.subarray(spki.length - 65)).digest();

/** Signs a TBSCertificate with `key` and wraps it as a Certificate. */
async function signed(tbs, key) {
  const raw = new Uint8Array(await webcrypto.subtle.sign(ALG, key, tbs));
  return seq(tbs, ECDSA_SHA256, bits(ecdsaSig(raw)));
}

// The few fields of the CA certificate a leaf needs, read from its DER: its subject (the leaves'
// issuer, byte for byte) and its subject key identifier (their authority key identifier). A CA an
// older proxy made (with @peculiar/x509) reads the same way.
function tlvAt(b, off) {
  let n = b[off + 1], head = 2;
  if (n & 0x80) { const k = n & 0x7f; n = 0; for (let i = 0; i < k; i++) n = n * 256 + b[off + 2 + i]; head = 2 + k; }
  return { tag: b[off], off, start: off + head, end: off + head + n };
}
function caFields(der) {
  const tbs = tlvAt(der, tlvAt(der, 0).start);
  const fields = [];
  for (let at = tbs.start; at < tbs.end; at = fields.at(-1).end) fields.push(tlvAt(der, at));
  // version [0], serial, signature, issuer, validity, subject, spki, [3] extensions
  const subject = fields[fields[0]?.tag === 0xa0 ? 5 : 4];
  const skiOid = Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x0e]);
  const i = der.indexOf(skiOid, tbs.start);
  if (!subject || i < 0) throw new Error("the CA certificate has no subject or key identifier");
  const wrapped = tlvAt(der, i + skiOid.length); // the extension's OCTET STRING
  const value = tlvAt(der, wrapped.start); // and the key identifier's, inside it
  return { subject: der.subarray(subject.off, subject.end), ski: der.subarray(value.start, value.end) };
}

/** The CA of this disk: `dir`/ca.pem and ca-key.pem (only the owner can read the key), made if missing. */
export async function loadOrCreateCa(dir) {
  const certPath = join(dir, "ca.pem"), keyPath = join(dir, "ca-key.pem");
  if (existsSync(certPath) && existsSync(keyPath)) {
    const certPem = readFileSync(certPath, "utf8"), keyPem = readFileSync(keyPath, "utf8");
    // A half-written pair, or a key from another CA, would fail every connection: make a new one.
    try { if (new X509Certificate(certPem).checkPrivateKey(createPrivateKey(keyPem))) return { certPem, keyPem, certPath }; } catch { /* unreadable */ }
  }
  const keys = await webcrypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
  const spki = Buffer.from(await webcrypto.subtle.exportKey("spki", keys.publicKey));
  const now = Date.now();
  const tbs = seq(
    ctx(0, int([2])), int(serial()), ECDSA_SHA256, name(CA_NAME),
    seq(time(new Date(now - DAY)), time(new Date(now + 3650 * DAY))), name(CA_NAME), spki,
    ctx(3, seq(
      ext("2.5.29.19", true, seq(bool(true), int([0]))), // a CA, no CA below it
      ext("2.5.29.15", true, bits([0x06], 1)), // keyCertSign, cRLSign
      ext("2.5.29.14", false, octets(keyId(spki))),
    )),
  );
  const certPem = pem("CERTIFICATE", await signed(tbs, keys.privateKey)) + "\n";
  const keyPem = pem("PRIVATE KEY", await webcrypto.subtle.exportKey("pkcs8", keys.privateKey));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, keyPem, { mode: 0o600 });
  chmodSync(keyPath, 0o600);
  writeFileSync(certPath, certPem);
  return { certPem, keyPem, certPath };
}

/** A GeneralName for a host: an iPAddress for an address, else a dNSName. */
function altName(host) {
  const v = isIP(host);
  if (v === 4) return ctxPrim(7, host.split(".").map(Number));
  if (v === 6) {
    const [head, tail = ""] = host.split("::");
    const parts = (s) => (s ? s.split(":") : []);
    const h = parts(head), t = parts(tail), groups = [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
    return ctxPrim(7, groups.flatMap((g) => { const n = parseInt(g, 16); return [n >> 8, n & 255]; }));
  }
  return ctxPrim(2, Buffer.from(host));
}

/** Makes leaf certificates for host names and addresses, signed by `ca`, one per host, cached. */
export function leafMaker(ca, { max = 512 } = {}) {
  const cache = new Map();
  // Made once: the CA's key and fields, and one key pair for every leaf (only this proxy holds
  // it, and making one per host buys nothing).
  const setup = (async () => {
    const caKey = await webcrypto.subtle.importKey("pkcs8", unpem(ca.keyPem), ALG, false, ["sign"]);
    const { subject, ski } = caFields(unpem(ca.certPem));
    const keys = await webcrypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
    const spki = Buffer.from(await webcrypto.subtle.exportKey("spki", keys.publicKey));
    const keyPem = pem("PRIVATE KEY", await webcrypto.subtle.exportKey("pkcs8", keys.privateKey));
    return { caKey, subject, ski, spki, keyPem };
  })();
  async function make(host) {
    const s = await setup;
    const now = Date.now();
    const tbs = seq(
      ctx(0, int([2])), int(serial()), ECDSA_SHA256, s.subject,
      seq(time(new Date(now - DAY)), time(new Date(now + 365 * DAY))), name(host.replace(/[,=+<>#;"\\]/g, "")), s.spki,
      ctx(3, seq(
        ext("2.5.29.19", true, seq()), // not a CA
        ext("2.5.29.15", true, bits([0x80], 7)), // digitalSignature
        ext("2.5.29.37", false, seq(oid("1.3.6.1.5.5.7.3.1"))), // serverAuth
        ext("2.5.29.17", false, seq(altName(host))),
        ext("2.5.29.35", false, seq(ctxPrim(0, s.ski))),
      )),
    );
    return { certPem: pem("CERTIFICATE", await signed(tbs, s.caKey)) + "\n" + ca.certPem, keyPem: s.keyPem };
  }
  return (host) => {
    const key = host.toLowerCase();
    let hit = cache.get(key);
    if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
    hit = make(key);
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
    if (cache.size > max) cache.delete(cache.keys().next().value);
    return hit;
  };
}
