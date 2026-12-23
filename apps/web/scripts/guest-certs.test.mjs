// The guest network proxy's certificates (packages/guest/net/certs.mjs, written by der.mjs):
// a CA, and leaves for host names and addresses that it signs, checked with Node's own X.509.
//   node --test scripts/guest-certs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { leafMaker, loadOrCreateCa } from "../../../packages/guest/net/certs.mjs";

const first = (chain) => new X509Certificate(chain.slice(0, chain.indexOf("-----END CERTIFICATE-----") + 25));

test("the CA: made once, kept, a CA that only signs certificates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-ca-"));
  try {
    const ca = await loadOrCreateCa(dir);
    const cert = new X509Certificate(ca.certPem);
    assert.equal(cert.ca, true);
    assert.equal(cert.subject, "CN=Noveo guest network CA (this disk only)");
    assert.ok(cert.verify(cert.publicKey), "self-signed");
    assert.ok(new Date(cert.validTo) > new Date(Date.now() + 3000 * 86_400_000));
    assert.equal(statSync(join(dir, "ca-key.pem")).mode & 0o777, 0o600, "only the owner reads the key");
    const again = await loadOrCreateCa(dir);
    assert.equal(again.certPem, ca.certPem, "the same CA the second time");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("leaves: signed by the CA, for the host or address asked, cached", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-ca-"));
  try {
    const ca = await loadOrCreateCa(dir);
    const caCert = new X509Certificate(ca.certPem);
    const leaf = leafMaker(ca);
    for (const [host, check] of [["registry.npmjs.org", "host"], ["xn--bcher-kva.example", "host"], ["127.0.0.1", "ip"], ["::1", "ip"], ["2001:db8::42", "ip"]]) {
      const l = await leaf(host);
      const cert = first(l.certPem);
      assert.equal(cert.ca, false, host);
      assert.ok(cert.checkIssued(caCert), `${host}: issued by the CA`);
      assert.ok(cert.verify(caCert.publicKey), `${host}: the CA's signature`);
      assert.equal(check === "ip" ? cert.checkIP(host) : cert.checkHost(host), host, `${host}: names it`);
      assert.ok(l.certPem.endsWith(ca.certPem), "the chain ends with the CA");
      assert.match(l.keyPem, /^-----BEGIN PRIVATE KEY-----/);
    }
    assert.equal(first((await leaf("REGISTRY.npmjs.org")).certPem).serialNumber, first((await leaf("registry.npmjs.org")).certPem).serialNumber, "cached, case-insensitively");
    assert.equal(first((await leaf("registry.npmjs.org")).certPem).checkHost("evil.example"), undefined, "names only its host");
    assert.ok(!existsSync(join(dir, "leaves")), "leaves stay in memory");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a key that isn't this certificate's gets a new CA, not a broken one", async () => {
  const a = mkdtempSync(join(tmpdir(), "noveo-ca-")), b = mkdtempSync(join(tmpdir(), "noveo-ca-"));
  try {
    const first = await loadOrCreateCa(a);
    writeFileSync(join(a, "ca-key.pem"), (await loadOrCreateCa(b)).keyPem);
    const next = await loadOrCreateCa(a);
    assert.notEqual(next.certPem, first.certPem);
    assert.deepEqual(await loadOrCreateCa(a), next);
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});
