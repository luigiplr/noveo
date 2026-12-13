// Any address with no page (vinext renders this inside the root layout, with a 404).
import { Button } from "@/components/ui/button";
import { ErrorPage } from "@/components/errors/ErrorPage";

export const metadata = { title: "Page not found · Noveo", robots: { index: false } };

export default function NotFound() {
  return (
    <ErrorPage code="404" mood="calm" title="Page not found" actions={<Button asChild><a href="/">Go home</a></Button>}>
      The link may be broken, or the page has moved.
    </ErrorPage>
  );
}
