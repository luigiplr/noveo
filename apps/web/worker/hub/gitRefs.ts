// A repo's HEAD without GitHub's API (and its quota): git's smart HTTP ref advertisement,
// GET https://github.com/<owner>/<repo>.git/info/refs?service=git-upload-pack. The body is
// pkt-lines (four hex digits of length, counting themselves, then the data; "0000" flushes):
//   001e# service=git-upload-pack\n 0000
//   <sha> HEAD\0<capabilities, symref=HEAD:refs/heads/main ...>\n
//   <sha> refs/heads/main\n ... 0000
// Small enough to read by hand; no library parses only this.

export type RefAdvertisement = { head: string | null; branch: string | null; refs: Map<string, string> };

/** The data of each pkt-line, flushes dropped. Throws on a malformed length. */
export function parsePktLines(body: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < body.length) {
    const hex = body.slice(i, i + 4);
    if (!/^[0-9a-f]{4}$/.test(hex)) throw new Error(`Not a pkt-line at ${i}.`);
    const len = parseInt(hex, 16);
    if (len === 0) { i += 4; continue; }
    if (len < 4 || i + len > body.length) throw new Error(`A pkt-line runs past the end at ${i}.`);
    out.push(body.slice(i + 4, i + len));
    i += len;
  }
  return out;
}

/** HEAD's sha, the branch it points at, and every advertised ref. */
export function parseAdvertisement(body: string): RefAdvertisement {
  const refs = new Map<string, string>();
  let branch: string | null = null;
  for (const raw of parsePktLines(body)) {
    const line = raw.replace(/\n$/, "");
    if (line.startsWith("#")) continue;
    const [refPart = "", caps] = line.split("\0");
    const [, sha, ref] = /^([0-9a-f]{40}) (\S+)$/.exec(refPart) ?? [];
    if (!sha || !ref) continue;
    refs.set(ref, sha);
    const head = caps && /(?:^| )symref=HEAD:(\S+)/.exec(caps)?.[1];
    if (head) branch = head.replace(/^refs\/heads\//, "");
  }
  return { head: refs.get("HEAD") ?? (branch ? refs.get(`refs/heads/${branch}`) ?? null : null), branch, refs };
}

/** HEAD's commit sha for a GitHub repo, or null when it has none (empty, gone). */
export async function githubHead(fetcher: typeof fetch, owner: string, repo: string): Promise<string | null> {
  const res = await fetcher(`https://github.com/${owner}/${repo}.git/info/refs?service=git-upload-pack`, {
    // No Git-Protocol header: protocol v0, whose answer lists the refs (v2's lists only capabilities).
    headers: { "user-agent": "git/2.47 noveo-hub-indexer" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`github.com answered ${res.status} for ${owner}/${repo}'s refs.`);
  return parseAdvertisement(await res.text()).head;
}
