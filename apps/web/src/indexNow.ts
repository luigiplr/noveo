// Noveo's IndexNow ownership key. Public by design: Bing and the other participating engines
// fetch /<key>.txt before trusting a submission. Ailio's shared ailio-indexnow Worker has the
// same key in platform/apps/indexnow/src/sites.ts and submits new or changed sitemap URLs.
export const INDEXNOW_KEY = "4447c1a7ad4743c02b747e7bb0540e2f";
export const INDEXNOW_FILE = `${INDEXNOW_KEY}.txt`;
