// The guard itself (e2e/guard.ts): an error nobody looked for fails the test. Each of these is
// expected to fail; if one passes, the guard stopped catching that kind of issue.
import { test, expect } from "./fixtures";

test("an uncaught error in the page fails the test", async ({ app }) => {
  test.fail();
  await app.evaluate(() => { setTimeout(() => { throw new Error("e2e canary: uncaught"); }); });
  await app.waitForTimeout(500);
});

test("an unhandled rejection fails the test", async ({ app }) => {
  test.fail();
  await app.evaluate(() => { void Promise.reject(new Error("e2e canary: rejected")); });
  await app.waitForTimeout(500);
});

test("a console error fails the test", async ({ app }) => {
  test.fail();
  await app.evaluate(() => console.error("e2e canary: console"));
  await app.waitForTimeout(500);
});

test("an error in the preview's app fails the test", async ({ app }) => {
  test.fail();
  await app.evaluate(() => {
    const w = document.querySelector<HTMLIFrameElement>("#preview")!.contentWindow as Window & typeof globalThis;
    w.setTimeout(() => { throw new Error("e2e canary: in the preview"); });
  });
  await app.waitForTimeout(500);
});

test("a compile error in next dev fails the test", async ({ app }) => {
  test.fail();
  await app.evaluate(() => window.factory.writeFile("app/e2e-broken/page.jsx", "export default function Page() { return <p>unclosed; }\n"));
  try {
    await app.evaluate(() => window.factory.exec(`node -e "fetch('http://localhost:3000/preview/e2e-broken').then((r) => console.log(r.status))"`));
  } finally {
    // Gone, and next dev done saying so, before the next test reads its log.
    await app.evaluate(() => window.factory.exec("rm -rf app/e2e-broken"));
    await expect.poll(() => app.evaluate(async () => (await window.factory.exec(`node -e "fetch('http://localhost:3000/preview/e2e-broken').then((r) => console.log(r.status))"`)).output.trim()), { timeout: 60_000 }).toBe("404");
    await app.waitForTimeout(2000);
  }
});
