// A tab for a sign-in page, opened inside the click that starts the sign-in. The page's address
// is only known after an await (a device code, a PKCE verifier), and a tab opened then would be
// blocked as a pop-up, which left people clicking a small "Sign in at …" link. So the tab opens
// blank at once and goes to the page when its address is ready.

export type SignInTab = {
  /** Sends the tab to `url` (or opens one, if it was blocked or closed). */
  go(url: string): void;
  /** Closes the tab if it never went anywhere. */
  drop(): void;
};

export function reserveTab(): SignInTab {
  const w = window.open("about:blank", "_blank");
  // Still blank and ours: cut the tie before it goes to another site.
  try { if (w) w.opener = null; } catch {}
  let used = false;
  return {
    go(url) {
      used = true;
      if (w && !w.closed) { w.location.href = url; return; }
      window.open(url, "_blank", "noopener");
    },
    drop() { if (!used) try { w?.close(); } catch {} },
  };
}
