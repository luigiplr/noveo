import { useCallback, useEffect, useState } from "react";
import KeyRound from "lucide-react/icons/key-round";
import LogOut from "lucide-react/icons/log-out";
import Mail from "lucide-react/icons/mail";
import Plus from "lucide-react/icons/plus";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { HOSTING_LIVE, PRO_LIVE, useAccount } from "@/account/session";
import {
  addPasskey, deleteAccount, listLinked, listPasskeys, removePasskey, signInSocial, signOut, unlink,
  type LinkedAccount, type PasskeyRow,
} from "@/account/signIn";
import { AccountAvatar } from "./AccountAvatar";
import { BrandMark, MARK_PATHS, SignInPanel } from "./SignInPanel";
import { Sites } from "./Sites";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";

const SOCIAL = [
  { id: "openai", label: "ChatGPT", mark: MARK_PATHS.openai },
  { id: "github", label: "GitHub", mark: MARK_PATHS.github },
  { id: "google", label: "Google", mark: MARK_PATHS.google },
] as const;

/** Settings › Noveo: the account Pro's hosting and credits use. Free never needs it. */
export function AccountSettings() {
  const status = useAccount((s) => s.status);
  const user = useAccount((s) => s.user);

  if (status === "loading") return <Skeleton className="h-40 rounded-lg" />;
  if (!user) {
    return (
      <div className="max-w-md space-y-5">
        {/* pr-8 keeps the text clear of the dialog's close button. */}
        <PageHeader
          title="Noveo account"
          description={`You don't need one. Every feature works on your own keys and hosts. ${HOSTING_LIVE ? `An account gets you free hosting on noveo.site.${PRO_LIVE ? " Pro adds model credits and more sites." : ""}` : PRO_LIVE ? "An account is for what Pro adds: hosting on noveo.site and model credits." : "Hosting on noveo.site and model credits will come with an account."} Your code, chats and keys stay in this browser.`}
          className="pr-8"
        />
        <SignInPanel title={null} className="rounded-lg border bg-card p-5" />
      </div>
    );
  }
  return <SignedIn user={user} />;
}

function SignedIn({ user }: { user: { email: string; name: string } }) {
  const [linked, setLinked] = useState<LinkedAccount[] | null>(null);
  const [keys, setKeys] = useState<PasskeyRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(
    () => Promise.all([listLinked().catch(() => []), listPasskeys().catch(() => [])]).then(([a, k]) => {
      setLinked(a);
      setKeys(k);
    }),
    [],
  );
  useEffect(() => { void load(); }, [load]);

  async function run(step: string, fn: () => Promise<unknown>) {
    setBusy(step);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Better Auth keeps one sign-in at least: the last way in can't be removed.
  const ways = (linked?.length ?? 0) + (keys?.length ?? 0);

  return (
    <div className="space-y-6">
      {/* pr-8 keeps the title clear of the dialog's close button. */}
      <h2 className="pr-8 text-title font-medium tracking-tight">Noveo account</h2>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <AccountAvatar name={user.name} email={user.email} className="size-10 text-title" />
        <div className="min-w-0 flex-1">
          {user.name && <p className="truncate text-ui font-medium">{user.name}</p>}
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
        <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void run("out", () => signOut())}>
          <LogOut className="size-3.5" /> Sign out
        </Button>
      </div>

      <section className="space-y-2">
        <h3 className="text-ui font-medium">Ways to sign in</h3>
        <div className="divide-y rounded-lg border">
          {SOCIAL.map((s) => {
            const row = linked?.find((a) => a.providerId === s.id);
            // ChatGPT no longer signs in to an account (OpenAI won't return to noveo.dev): only an older link shows, to remove.
            if (s.id === "openai" && !row) return null;
            return (
              <div key={s.id} className="flex h-11 items-center gap-2.5 px-3.5 text-ui">
                <BrandMark path={s.mark} className="size-3.5" />
                <span className="w-24 shrink-0">{s.label}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{linked === null ? "" : row ? "Connected" : "Not connected"}</span>
                {linked !== null && (row ? (
                  <Button variant="ghost" size="xs" className="text-muted-foreground" disabled={!!busy || ways <= 1} onClick={() => void run(`unlink:${s.id}`, () => unlink(row.accountId))}>Remove</Button>
                ) : (
                  <Button variant="outline" size="xs" disabled={!!busy} onClick={() => void run(`link:${s.id}`, () => signInSocial(s.id as "github" | "google", { link: true }))}>
                    {busy === `link:${s.id}` && <Spinner className="size-3" />} Connect
                  </Button>
                ))}
              </div>
            );
          })}
          <div className="flex h-11 items-center gap-2.5 px-3.5 text-ui">
            <Mail className="size-3.5" />
            <span className="w-24 shrink-0">Email code</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{user.email}</span>
            <span className="pr-2 text-xs text-muted-foreground">Always on</span>
          </div>
          {keys?.map((k) => (
            <div key={k.id} className="flex h-11 items-center gap-2.5 px-3.5 text-ui">
              <KeyRound className="size-3.5" />
              <span className="w-24 shrink-0">Passkey</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{[k.name, k.createdAt && `added ${new Date(k.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`].filter(Boolean).join(" · ")}</span>
              <Button variant="ghost" size="xs" className="text-muted-foreground" disabled={!!busy} onClick={() => void run(`key:${k.id}`, () => removePasskey(k.id))}>Remove</Button>
            </div>
          ))}
          <button type="button" className="flex h-11 w-full items-center gap-2.5 px-3.5 text-left text-ui hover:bg-accent/50 disabled:opacity-50" disabled={!!busy} onClick={() => void run("addkey", () => addPasskey())}>
            {busy === "addkey" ? <Spinner /> : <Plus className="size-3.5 text-muted-foreground" />} Add a passkey
          </button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </section>

      {(HOSTING_LIVE || PRO_LIVE) && <Sites />}

      <section className="flex flex-wrap items-center gap-4 border-t pt-5">
        <div className="min-w-0 flex-1">
          <p className="text-ui font-medium">Delete account</p>
          <p className="text-xs text-muted-foreground">{HOSTING_LIVE || PRO_LIVE ? "Takes your Noveo sites down. Projects in this browser stay." : "Projects in this browser stay."}</p>
        </div>
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Keep it</Button>
            <Button variant="destructive" size="sm" disabled={!!busy} onClick={() => void run("delete", () => deleteAccount())}>
              {busy === "delete" && <Spinner />} Delete for good
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="border-destructive/30 text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>Delete…</Button>
        )}
      </section>
    </div>
  );
}
