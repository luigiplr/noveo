// The factory's views (src/components/factory) over its wiring (src/ui/factory.ts), as one
// client component. app/factory.tsx loads it in the browser only.
import "./ui/theme";
import "./ui/staleBuild";
import { App } from "./components/factory/App";

export default function Root() {
  return <App />;
}
