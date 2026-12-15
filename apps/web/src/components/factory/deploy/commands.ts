// Publishing from the composer's slash menu: /publish (the default site, or Publish when there's
// none yet), /promote (the newest preview deploy to production), /sites (Project settings › Sites).
import Globe from "lucide-react/icons/globe";
import Rocket from "lucide-react/icons/rocket";
import Upload from "lucide-react/icons/upload";
import { toast } from "sonner";
import { OPEN_PUBLISH_EVENT } from "@/deploy/approvals";
import { planNow, publishState } from "@/deploy/publish";
import { getState } from "@/ui/factory/store";
import { registerSlashCommand } from "../chat/commands";
import { openAllProjects } from "../projectDialog";

const open = () => window.dispatchEvent(new CustomEvent(OPEN_PUBLISH_EVENT));
const project = () => { const s = getState(); return { id: s.projectId ?? "default", name: s.projects.find((p) => p.id === s.projectId)?.name ?? "My app" }; };

registerSlashCommand({
  id: "publish", description: "Publish to the default site", icon: Rocket,
  async run() {
    const plan = planNow();
    if (plan.kind === "pick") { open(); return; }
    const { publishSite } = await import("@/deploy");
    const p = project();
    toast(`Publishing ${plan.site.name}`);
    void publishSite(p.id, plan.site.id, { projectName: p.name });
  },
});

registerSlashCommand({
  id: "promote", description: "Promote the newest preview to production", icon: Upload,
  async run() {
    const sites = publishState().sites ?? [];
    const [{ promoteSite, canPromote }, { promoteSource }] = await Promise.all([import("@/deploy"), import("@/deploy/sites")]);
    const prod = sites.find((s) => s.env === "production" && canPromote(s.provider) && promoteSource(sites, s));
    const from = prod && promoteSource(sites, prod);
    if (!prod || !from) { toast("Nothing to promote yet", { description: "Publish a preview on the same host as production first." }); return; }
    const p = project();
    toast(`Promoting ${from.site.name} to ${prod.name}`);
    void promoteSite(p.id, prod.id, from.rec, { projectName: p.name });
  },
});

registerSlashCommand({ id: "sites", description: "Where this project is published", icon: Globe, run: () => { openAllProjects(project().id, "sites"); } });
