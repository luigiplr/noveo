// For `node --test`: lets a test import src/ modules that import each other without a file
// extension ("./manifest"), as Vite and tsc resolve them. Node's own type stripping runs the
// .ts; this only adds the extension. Import it first, then import the module under test with
// a dynamic import(), since static imports resolve before this hook is in place.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (err) {
      if (!/^\.\.?\//.test(specifier) || /\.[cm]?[jt]sx?$|\.json$/.test(specifier)) throw err;
      for (const ext of [".ts", "/index.ts"]) {
        try { return next(specifier + ext, context); } catch {}
      }
      throw err;
    }
  },
});
