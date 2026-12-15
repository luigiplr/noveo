// Every item of a page-numbered list (Cloudflare's v4 API). Not the SDK's `for await`: it asks
// for another page while one comes back non-empty, and Cloudflare answers a page past the last
// with the last one again (an account-owned token's /accounts, checked 2026-12-14), so it never
// stopped. Pages end at result_info.total_pages, at a short page, at one with nothing new, or at
// `maxPages`. No imports: scripts/deploy-pages.test.mjs runs it in node.

type Page<T> = { result: T[]; result_info?: unknown };

export async function allPages<T>(get: (page: number, perPage: number) => Promise<Page<T>>, key: (item: T) => string, perPage = 50, maxPages = 20): Promise<T[]> {
  const seen = new Map<string, T>();
  for (let page = 1; page <= maxPages; page++) {
    const r = await get(page, perPage);
    const before = seen.size;
    for (const item of r.result) if (!seen.has(key(item))) seen.set(key(item), item);
    const total = (r.result_info as { total_pages?: unknown } | undefined)?.total_pages;
    if (seen.size === before || r.result.length < perPage || (typeof total === "number" && page >= total)) break;
  }
  return [...seen.values()];
}
