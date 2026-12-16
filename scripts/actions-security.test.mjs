import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const workflowsUrl = new URL("../.github/workflows/", import.meta.url);
const workflowFiles = (await readdir(workflowsUrl)).filter((file) => /\.ya?ml$/.test(file));
const workflows = new Map(
  await Promise.all(
    workflowFiles.map(async (file) => [file, await readFile(new URL(file, workflowsUrl), "utf8")]),
  ),
);

for (const [file, source] of workflows) {
  test(`${file}: privileged triggers and self-hosted runners stay out`, () => {
    assert.doesNotMatch(source, /^\s*(pull_request_target|workflow_run|issue_comment|repository_dispatch):/m);
    assert.doesNotMatch(source, /^\s*runs-on:\s*(?:\[\s*)?self-hosted\b/im);
  });

  test(`${file}: third-party code is pinned to an immutable commit`, () => {
    const uses = source.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm);
    for (const match of uses) {
      const reference = match[1];
      assert.ok(reference, `empty uses entry in ${file}`);
      if (reference.startsWith("./") || reference.startsWith("docker://")) continue;
      assert.match(
        reference,
        /^(?:actions|pnpm|dtolnay)\/[^\s]+@[a-f0-9]{40}$/,
        `${reference} must be an allowlisted Action at a full commit SHA`,
      );
    }
  });
}

test("pull-request checks receive no secrets or write token", () => {
  const checks = workflows.get("ci.yml");
  assert.ok(checks);
  assert.match(checks, /^\s*pull_request:/m);
  assert.doesNotMatch(checks, /\bsecrets\./);
  assert.doesNotMatch(checks, /^\s*(contents|id-token):\s*write/m);
});

test("release jobs are approval-gated and isolated from untrusted refs", () => {
  const desktop = workflows.get("desktop.yml");
  assert.ok(desktop);
  assert.match(desktop, /environment: relay-release/);
  assert.match(desktop, /tags: \["relay-v\*"\]/);
  assert.doesNotMatch(desktop, /^\s*workflow_dispatch:/m);

  const packages = workflows.get("packages.yml");
  assert.ok(packages);
  assert.match(packages, /environment: npm/);
  assert.match(packages, /if: github\.ref == 'refs\/heads\/main'/);
  assert.doesNotMatch(packages, /^\s*workflow_dispatch:/m);
});
