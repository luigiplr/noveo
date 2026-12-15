// A project's backend link, read and written without loading the connect flows (./connect.ts
// pulls in Linux and the secrets file): deploys and Project settings read it from here.
import { kv } from "@/ui/kv";
import type { BackendLink } from "./format";

const linkKey = (projectId: string) => `backend.link.${projectId}`;
export const BACKEND_EVENT = "noveo:backend";

export const readLink = (projectId: string) => kv.get<BackendLink>(linkKey(projectId)).then((l) => l ?? null).catch(() => null);

export async function writeLink(projectId: string, link: BackendLink | null) {
  if (link) await kv.set(linkKey(projectId), link);
  else await kv.del(linkKey(projectId));
  window.dispatchEvent(new Event(BACKEND_EVENT));
}
