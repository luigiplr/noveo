// Whether this browser can reach a provider API that blocks browser tabs (CORS): the Noveo
// Network extension, or a paired Noveo Relay (src/net.ts falls back to them in that order).
// Neither check prompts on its own: the extension answers a postMessage ping, and the Relay is
// only asked once the visitor has paired one (src/relay.ts). `pair`: the visitor chose a target
// that needs one, so a running Relay this browser hasn't paired with yet is paired now, the
// way the Network dialog does (relayPair: it hands its key to a Noveo origin only).
import { useCallback, useEffect, useRef, useState } from "react";

export async function canReachBlocked(pair = false): Promise<boolean> {
  const { extensionPresent } = await import("@/extension");
  if (await extensionPresent()) return true;
  const relay = await import("@/relay");
  if (await relay.relayHealthy()) return true;
  return pair && !(await relay.relayPaired()) && relay.relayPair();
}

/**
 * Checked while `active`, again when the tab comes back into view (after installing either),
 * on `recheck()`, and every few seconds while `poll` (pairing a Relay in Settings doesn't
 * leave the tab). Each check is a postMessage ping and one loopback request; while `poll` (the
 * chosen target needs it) a running Relay is paired as soon as it answers.
 */
export function useReachBlocked(active: boolean, poll = false): { ok: boolean | undefined; recheck: () => void } {
  const [ok, setOk] = useState<boolean | undefined>(undefined);
  const live = useRef(true);
  const recheck = useCallback(() => void canReachBlocked(poll).then((v) => live.current && setOk(v), () => live.current && setOk(false)), [poll]);
  useEffect(() => {
    if (!active) return;
    live.current = true;
    const onVis = () => document.visibilityState === "visible" && recheck();
    recheck();
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", onVis);
    return () => { live.current = false; window.removeEventListener("focus", recheck); document.removeEventListener("visibilitychange", onVis); };
  }, [active, recheck]);
  useEffect(() => {
    if (!active || !poll || ok) return;
    const t = setInterval(() => document.visibilityState === "visible" && recheck(), 3000);
    return () => clearInterval(t);
  }, [active, poll, ok, recheck]);
  return { ok, recheck };
}
