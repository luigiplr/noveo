# GitHub Actions and Dagu security

Noveo is public. Treat every pull request, issue field and webhook payload as attacker-controlled.

## Repository controls

The repository is configured with these controls:

- `main` and `refs/tags/relay-v*` have active rulesets. Non-admin changes to `main` need a pull request, an owner review for protected files, and the `checks` and `secrets` jobs. Force pushes and deletion are blocked. The repository owner has an emergency bypass because they are the only maintainer and cannot approve their own pull requests.
- Actions only allow GitHub-owned Actions plus `pnpm/action-setup` and `dtolnay/rust-toolchain`. Every Action must use a full commit SHA; mutable major-version tags and `@stable` are blocked by repository policy.
- The default `GITHUB_TOKEN` is read-only. Only the final Relay release job has `contents: write`, and only the npm job has `id-token: write`.
- The `relay-release` and `npm` environments require owner approval. Privileged workflows cannot be dispatched from an arbitrary branch: Relay builds start only from protected release tags, and npm publishing starts only from `main`. Re-run a trusted workflow for recovery.
- Every outside contributor needs approval before a pull-request workflow runs. No repository self-hosted runners are registered. Pull requests must stay on ephemeral GitHub-hosted runners, use read-only tokens, receive no secrets, and never use `pull_request_target` or `workflow_run` to gain privileges.
- Checkout does not persist its token in Git config. A later build script therefore cannot silently reuse checkout credentials.

Do not weaken these controls to make a contribution run. In particular, never switch a pull-request job to a self-hosted or Dagu runner so that it can reach a private service.

## Dagu webhook boundary

GitHub sends only `release` events to the private HTTPS webhook. The webhook has a repository secret, so the receiver must verify `X-Hub-Signature-256` against the **raw request body** with HMAC-SHA256 and a constant-time comparison before parsing or acting on it. TLS and Tailscale membership do not replace this check.

The Dagu receiver must also:

1. Require the expected repository full name and an allowlisted event/action. Ignore `pull_request`, branch `push`, `create`, `release.edited`, and all other events even when their signatures are valid.
2. Start a release only for a non-draft `relay-v*` release whose commit is reachable from `main`. Never take a command, workflow, DAG, checkout URL or runner queue from webhook JSON.
3. Fetch source and release assets from the canonical GitHub repository. Resolve and re-check the approved tag server-side; do not trust payload URLs or names as paths or shell input.
4. Run builds as an unprivileged, disposable worker with no Dagu API credentials, host Docker socket, cluster-admin credentials or other projects' secrets. Keep signing credentials in a separate, non-prunnable release lane.
5. Make processing idempotent using GitHub's delivery ID, bound to a fixed queue, and rate-limit retries. Acknowledging a webhook must not itself authorize arbitrary DAG execution.

The cluster configuration is not in this open-source repository, so the workflow tests cannot verify those receiver checks. They are required at the cluster boundary, not optional hardening.

## Local regression check

`pnpm test` runs `scripts/actions-security.test.mjs`. It blocks unsafe event triggers, self-hosted runners, mutable Action references, secrets in the pull-request workflow, and write tokens in the checks workflow. Keep this test with the workflows if their layout changes.
