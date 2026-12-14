import { useEffect, useState } from "react";

/** "0:12" since `since` (ms epoch), ticking each second; "" without it. */
export function useElapsed(since: number | null): string {
  const [now, setNow] = useState(Date.now);
  // A new start counts from the current time.
  const [counted, setCounted] = useState(since);
  if (since !== counted) { setCounted(since); if (since !== null) setNow(() => Date.now()); }
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (since === null) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function useSeconds(since: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [since]);
  return since === null ? 0 : Math.max(0, (now - since) / 1000);
}
