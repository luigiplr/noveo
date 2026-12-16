#!/usr/bin/env node
// Bing Webmaster Tools for one site, through its JSON API (Bing has no Terraform provider).
// Adapted from Ailio's infra/terraform/modules/bing-webmaster/bing.mjs so Noveo uses the same setup.
// BING_WEBMASTER_API_KEY comes from the environment and is never written to disk. This adds and
// submits; it never removes a site or a sitemap from Bing.
//   node bing-webmaster.mjs ensure  <siteUrl>              add the site if the account lacks it
//   node bing-webmaster.mjs read    <siteUrl>              {"dns_code","verified"} for Terraform
//   node bing-webmaster.mjs verify  <siteUrl>              verify by DNS, retrying while it propagates
//   node bing-webmaster.mjs sitemap <siteUrl> <feedUrl>... submit each sitemap Bing does not hold
const API = "https://ssl.bing.com/webmaster/api.svc/json";
const [mode, siteUrl, ...feeds] = process.argv.slice(2);
const key = process.env.BING_WEBMASTER_API_KEY;
if (!key) throw new Error("BING_WEBMASTER_API_KEY is not set; see infra/README.md");

async function call(method, body) {
  const url = new URL(`${API}/${method}`);
  url.searchParams.set("apikey", key);
  if (body && body.GET) for (const [k, v] of Object.entries(body.GET)) url.searchParams.set(k, v);
  const res = await fetch(url, body && !body.GET
    ? { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(body) }
    : undefined);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text).d : null;
}

const same = (a, b) => a.replace(/\/$/, "").toLowerCase() === b.replace(/\/$/, "").toLowerCase();
const findSite = async () => ((await call("GetUserSites")) ?? []).find((s) => same(s.Url, siteUrl)) ?? null;

if (mode === "ensure") {
  if (await findSite()) console.info(`${siteUrl}: already in Bing Webmaster Tools`);
  else { await call("AddSite", { siteUrl }); console.info(`${siteUrl}: added`); }
} else if (mode === "read") {
  const site = await findSite();
  // Bing answers the record's whole name (<label>.noveo.dev); keep only the label.
  const host = new URL(siteUrl).hostname;
  const label = (site?.DnsVerificationCode ?? "").toLowerCase().replace(new RegExp(`\\.${host.replace(/\./g, "\\.")}\\.?$`), "");
  process.stdout.write(JSON.stringify({ dns_code: label, verified: String(Boolean(site?.IsVerified)) }));
} else if (mode === "verify") {
  for (let attempt = 1; ; attempt++) {
    if ((await findSite())?.IsVerified) { console.info(`${siteUrl}: verified`); break; }
    const ok = await call("VerifySite", { siteUrl });
    if (ok) { console.info(`${siteUrl}: verified`); break; }
    if (attempt >= 10) throw new Error(`${siteUrl}: Bing could not verify the DNS record yet; apply again once it resolves`);
    await new Promise((r) => setTimeout(r, 30_000));
  }
} else if (mode === "sitemap") {
  const held = ((await call("GetFeeds", { GET: { siteUrl } })) ?? []).map((f) => f.Url);
  for (const feedUrl of feeds) {
    if (held.some((u) => same(u, feedUrl))) { console.info(`${feedUrl}: already submitted`); continue; }
    await call("SubmitFeed", { siteUrl, feedUrl });
    console.info(`${feedUrl}: submitted`);
  }
} else {
  throw new Error(`unknown mode ${mode}`);
}
