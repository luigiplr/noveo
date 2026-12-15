// The line under a sub-page's tabs (Settings → Computer): what the page is for.
export function Lead({ children }: { children: React.ReactNode }) {
  return <p className="text-ui leading-relaxed text-muted-foreground">{children}</p>;
}
