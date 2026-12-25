// vinext defines `typeof window` as "object" for the whole client build (its vinext:typeof-window),
// and Vite hands that define to the workers' bundles too. A worker has no window, so a library's
// guard (`if (typeof window !== "undefined") window.…`) became a crash: three.js took the landing's
// scene worker down that way. Takes the define back out for workers, so each asks at run time, as
// they do in dev, where workers aren't bundled.
import type { Plugin } from "vite";

export function workerWindow(): Plugin {
  return {
    name: "noveo:worker-window",
    enforce: "post",
    // After vite:define, which adds the environment's defines in its own options hook.
    options: { order: "post", handler(options) { delete options.transform?.define?.["typeof window"]; } },
  };
}
