// Certificates for the guest's network proxy (proxy.mjs): a CA made once per disk, the
// first time the proxy runs, and a leaf per host signed by it, kept in memory. ECDSA P-256
// throughout: Node's own crypto makes and signs with it in milliseconds even on the
// emulated CPU (RSA keys would take seconds). @peculiar/x509 writes the certificates;
// Node has no API for that.
import { webcrypto } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";

const ALG = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const DAY = 86_400_000;

/** @peculiar/x509, loaded only when a certificate has to be made. */
let lib;
async function x509() {
  if (!lib) {
    await import("reflect-metadata"); // tsyringe, which @peculiar/x509 uses, needs it loaded first
    lib = await import("@peculiar/x509");
    lib.cryptoProvider.set(webcrypto);
  }
  return lib;
}

const pem = (label, der) => `-----BEGIN ${label}-----\n${Buffer.from(der).toString("base64").replace(/.{64}/g, "$&\n").replace(/\n?$/, "\n")}-----END ${label}-----\n`;
const serial = () => Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString("hex").replace(/^[89a-f]/, "1");

/** The CA of this disk: `dir`/ca.pem and ca-key.pem (only the owner can read the key), made if missing. */
export async function loadOrCreateCa(dir) {
  const certPath = join(dir, "ca.pem"), keyPath = join(dir, "ca-key.pem");
  if (existsSync(certPath) && existsSync(keyPath)) return { certPem: readFileSync(certPath, "utf8"), keyPem: readFileSync(keyPath, "utf8"), certPath };
  const x = await x509();
  const keys = await webcrypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
  const now = Date.now();
  const cert = await x.X509CertificateGenerator.createSelfSigned({
    serialNumber: serial(),
    name: "CN=Noveo guest network CA (this disk only)",
    notBefore: new Date(now - DAY),
    notAfter: new Date(now + 3650 * DAY),
    keys,
    signingAlgorithm: ALG,
    extensions: [
      new x.BasicConstraintsExtension(true, 0, true),
      new x.KeyUsagesExtension(x.KeyUsageFlags.keyCertSign | x.KeyUsageFlags.cRLSign, true),
      await x.SubjectKeyIdentifierExtension.create(keys.publicKey),
    ],
  });
  const certPem = cert.toString("pem") + "\n";
  const keyPem = pem("PRIVATE KEY", await webcrypto.subtle.exportKey("pkcs8", keys.privateKey));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, keyPem, { mode: 0o600 });
  chmodSync(keyPath, 0o600);
  writeFileSync(certPath, certPem);
  return { certPem, keyPem, certPath };
}

/** Makes leaf certificates for host names and addresses, signed by `ca`, one per host, cached. */
export function leafMaker(ca, { max = 512 } = {}) {
  const cache = new Map();
  let shared; // one key pair for every leaf: only this proxy holds it, and making one per host buys nothing
  async function make(host) {
    const x = await x509();
    const caCert = new x.X509Certificate(ca.certPem);
    const caKey = await webcrypto.subtle.importKey("pkcs8", Buffer.from(ca.keyPem.replace(/-----[^-]+-----|\s/g, ""), "base64"), ALG, false, ["sign"]);
    shared ??= webcrypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
    const keys = await shared;
    const now = Date.now();
    const cert = await x.X509CertificateGenerator.create({
      serialNumber: serial(),
      subject: `CN=${host.replace(/[,=+<>#;"\\]/g, "")}`,
      issuer: caCert.subject,
      notBefore: new Date(now - DAY),
      notAfter: new Date(now + 365 * DAY),
      publicKey: keys.publicKey,
      signingKey: caKey,
      signingAlgorithm: ALG,
      extensions: [
        new x.BasicConstraintsExtension(false, undefined, true),
        new x.KeyUsagesExtension(x.KeyUsageFlags.digitalSignature, true),
        new x.ExtendedKeyUsageExtension([x.ExtendedKeyUsage.serverAuth]),
        new x.SubjectAlternativeNameExtension([isIP(host) ? { type: "ip", value: host } : { type: "dns", value: host }]),
        await x.AuthorityKeyIdentifierExtension.create(caCert),
      ],
    });
    return { certPem: cert.toString("pem") + "\n" + ca.certPem, keyPem: pem("PRIVATE KEY", await webcrypto.subtle.exportKey("pkcs8", keys.privateKey)) };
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
