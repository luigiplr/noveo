import { useEffect, useState } from "react";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import ExternalLink from "lucide-react/icons/external-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import type { OAuthWarning } from "@/ui/oauth";
import { deployNet } from "@/deploy";
import { credentials, onCredentialsChange, type Choice, type CredentialProvider, type Credentials } from "@/deploy/store";
import { DeployError } from "@/deploy/types";
import { revokeVercel } from "@/deploy/vercelSignIn";
import { VercelSignIn } from "./VercelSignIn";
import { DeploySignIn } from "./SignIn";
import { SecretInput } from "@/components/ui/secret-input";
import { StatusDot } from "@/components/ui/status-dot";

/** The saved credential of a provider, kept in sync with Connect/Forget anywhere. */
export function useCredential<P extends CredentialProvider>(p: P): Credentials[P] | null | undefined {
  const [v, setV] = useState<Credentials[P] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () => void credentials.get(p).then((c) => live && setV(c ?? null), () => live && setV(null));
    load();
    const off = onCredentialsChange(load);
    return () => { live = false; off(); };
  }, [p]);
  return v;
}

// Token pages. Cloudflare's link pre-fills Workers Scripts: Edit and Account Settings: Read.
const CF_PERMISSIONS = encodeURIComponent(JSON.stringify([{ key: "workers_scripts", type: "edit" }, { key: "account_settings", type: "read" }]));
const HELP: Record<CredentialProvider, { url: string; link: string; tip: string; placeholder: string }> = {
  vercel: { url: "https://vercel.com/account/settings/tokens", link: "Create one", placeholder: "Vercel token", tip: "Scope: the team you deploy to, or Full Account." },
  cloudflare: { url: `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${CF_PERMISSIONS}&accountId=*&zoneId=all&name=Noveo%20deploy`, link: "Create one", placeholder: "Cloudflare API token", tip: "The link fills in Workers Scripts: Edit and Account Settings: Read." },
  railway: { url: "https://railway.com/account/tokens", link: "Create one", placeholder: "Railway token", tip: "Workspace: No workspace, for an account token." },
};

/** Paste a token, check it against the provider, keep it in this browser. The dialog's footer
 *  button submits it (`<Button form={id}>`), so Connect and Deploy share one place. */
export function ConnectForm({ provider, id, onBusyChange, onNotice }: { provider: CredentialProvider; id: string; onBusyChange?: (busy: boolean) => void; onNotice?: (warning: OAuthWarning, go: () => void) => void }) {
  const [withAccount, setWithAccount] = useState(false);
  const [token, setToken] = useState("");
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const help = HELP[provider];
  // Another provider starts with an empty form.
  const [formFor, setFormFor] = useState(provider);
  if (formFor !== provider) { setFormFor(provider); setToken(""); setAccountId(""); setError(null); setWithAccount(false); }
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  async function connect() {
    const t = token.trim();
    if (!t) { setError({ message: "Paste a token first." }); return; }
    setBusy(true);
    setError(null);
    try {
      const net = deployNet();
      if (provider === "vercel") {
        const { user, scopes } = await (await import("@/deploy/vercel")).vercelConnect(net, t);
        const first = scopes[0];
        await credentials.set("vercel", { token: t, user, teamId: first?.id ?? undefined, teamName: first?.name, choices: scopes.map((s) => ({ id: s.id, name: s.name })) });
      } else if (provider === "cloudflare") {
        const typed = accountId.trim();
        if (typed && !/^[0-9a-f]{32}$/i.test(typed)) throw new DeployError("An account id is 32 hex characters.");
        const accounts = await (await import("@/deploy/cloudflare")).cloudflareConnect(net, t, typed || undefined);
        const pick = accounts.find((a) => a.id === typed) ?? (typed ? { id: typed, name: typed.slice(0, 8) + "…" } : accounts[0]);
        if (!pick) throw new DeployError("The token works, but can't list accounts.", "Paste the account id too.");
        await credentials.set("cloudflare", { token: t, accountId: pick.id, accountName: pick.name, choices: accounts });
      } else {
        const { user, workspaces } = await (await import("@/deploy/railway")).railwayConnect(net, t);
        const first = workspaces[0];
        await credentials.set("railway", { token: t, user, workspaceId: first?.id, workspaceName: first?.name, choices: workspaces });
      }
      setToken("");
    } catch (e) {
      setError({ message: (e as Error).message, hint: (e as DeployError).hint });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form id={id} className="space-y-2" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
      <DeploySignIn provider={provider} onNotice={onNotice} />
      <Field className="gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <FieldLabel htmlFor={`${id}-token`}>API token</FieldLabel>
          <a href={help.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            {help.link} <ExternalLink className="size-3" />
          </a>
        </div>
        <SecretInput
          key={provider}
          id={`${id}-token`}
          noun="token"
          aria-label={help.placeholder}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste your token"
        />
        <FieldDescription className="text-xs">{help.tip}</FieldDescription>
      </Field>
      {provider === "cloudflare" && (withAccount ? (
        <Field className="gap-1.5">
          <FieldLabel htmlFor={`${id}-account`}>Account id</FieldLabel>
          <Input
            id={`${id}-account`}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value.trim())}
            placeholder="32 hex characters"
            spellCheck={false}
            autoFocus
            className="font-mono text-xs"
          />
        </Field>
      ) : (
        <Button type="button" variant="quiet" size="inline" className="text-xs" onClick={() => setWithAccount(true)}>Choose an account by id</Button>
      ))}
      {provider === "vercel" && <VercelSignIn />}
      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3 shrink-0" />
          <span>{error.message}{error.hint && <span className="block text-muted-foreground">{error.hint}</span>}</span>
        </p>
      )}
    </form>
  );
}

/** Radix Select items need a non-empty value: the personal (no team) scope. */
const PERSONAL = "__personal";

/** A connected account: who, which team/account/workspace, and Forget. */
export function ConnectedRow({ provider, cred }: { provider: CredentialProvider; cred: Credentials[CredentialProvider] }) {
  const [confirm, setConfirm] = useState(false);
  const choices: Choice[] = cred.choices ?? [];
  const current =
    provider === "vercel" ? (cred as Credentials["vercel"]).teamId ?? null :
    provider === "cloudflare" ? (cred as Credentials["cloudflare"]).accountId :
    (cred as Credentials["railway"]).workspaceId ?? null;
  const currentName =
    provider === "vercel" ? (cred as Credentials["vercel"]).teamName :
    provider === "cloudflare" ? (cred as Credentials["cloudflare"]).accountName :
    (cred as Credentials["railway"]).workspaceName;
  const who = (cred as { user?: string }).user;
  const scopeLabel = provider === "vercel" ? "Team" : provider === "cloudflare" ? "Account" : "Workspace";

  async function pick(id: string) {
    const c = choices.find((x) => (x.id ?? PERSONAL) === id);
    if (!c) return;
    if (provider === "vercel") await credentials.set("vercel", { ...(cred as Credentials["vercel"]), teamId: c.id ?? undefined, teamName: c.name });
    else if (provider === "cloudflare") await credentials.set("cloudflare", { ...(cred as Credentials["cloudflare"]), accountId: c.id!, accountName: c.name });
    else await credentials.set("railway", { ...(cred as Credentials["railway"]), workspaceId: c.id ?? undefined, workspaceName: c.name });
  }

  return (
    <div className="flex h-9 items-center gap-2 text-ui">
      <StatusDot tone="ok" />
      <span className="min-w-0 truncate">{who ?? "Connected"}</span>
      <span className="flex-1" />
      {choices.length > 1 ? (
        <Select value={current ?? PERSONAL} onValueChange={(v) => void pick(v)}>
          <SelectTrigger size="sm" aria-label={scopeLabel} className="max-w-44 text-xs">
            <SelectValue placeholder={scopeLabel} />
          </SelectTrigger>
          <SelectContent>
            {choices.map((c) => (
              <SelectItem key={c.id ?? PERSONAL} value={c.id ?? PERSONAL} className="text-xs">{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : currentName ? (
        <span className="max-w-40 truncate text-xs text-muted-foreground">{currentName}</span>
      ) : null}
      {confirm ? (
        <span className="flex shrink-0 items-center gap-1">
          <Button size="xs" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => { if (provider === "vercel") void revokeVercel(cred); void credentials.forget(provider); }}>Forget token</Button>
          <Button size="xs" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
        </span>
      ) : (
        <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => setConfirm(true)}>Forget</Button>
      )}
    </div>
  );
}
