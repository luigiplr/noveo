// A domain of the visitor's own on a site (Project settings › Sites): added through the host's API
// (./targets addDomain: Vercel today), then the DNS records to set at their registrar, checked
// again on request. Hosts without the call link to their own dashboard instead.
import { credFor, deployNet } from "./index";
import { fixtureGuest } from "./fixtures";
import { projectPrefs } from "./store";
import { targetOf, type DomainSetup } from "./targets";
import { DeployError, type DeployContext, type Site } from "./types";

/** A domain name: labels of letters, digits and hyphens, a dot between. */
export const domainProblem = (d: string) => (/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(d) ? null : "That isn't a domain name.");

export const canAddDomain = (site: Site) => !!targetOf(site.provider).addDomain;

/** Adds `domain` to the site (or checks it again) and keeps it on the site. Returns what DNS still needs. */
export async function addDomain(projectId: string, site: Site, domain: string): Promise<DomainSetup> {
  const d = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const problem = domainProblem(d);
  if (problem) throw new DeployError(problem);
  const target = targetOf(site.provider);
  if (!target.addDomain) throw new DeployError(`Add domains in ${target.label}'s dashboard.`);
  const lines: string[] = [];
  const ctx: DeployContext = {
    guest: fixtureGuest, log: (t) => void lines.push(t), progress: () => {}, signal: new AbortController().signal, net: deployNet(),
    projectId, projectName: site.name, kind: "next", name: site.name, site, env: {},
  };
  const setup = await target.addDomain(ctx, await credFor(site), d);
  await projectPrefs.patchSite(projectId, site.id, (s) => ({ ...s, domain: d }));
  return setup;
}

export const removeDomain = (projectId: string, siteId: string) => projectPrefs.patchSite(projectId, siteId, (s) => ({ ...s, domain: undefined }));
