# AlDente TypeScript

Keep the runtime DOM-free. The shared graph model belongs in `aldente-app`.
Maintain catalog parity with `aldente-php`. Run `npm ci` and `npm run check` with
Node 24. With the sibling PHP package installed run `npm run check:php`.
Review catalog changes before regenerating via `npm run catalog`.

## Changes and releases

Branch from current `origin/main`, commit focused changes and open a PR into `main`.
Wait for the Release workflow's `check` job. Use GitHub SSH for workflow changes.
Merge or publish only with authorization. Ordinary merges run checks only.

When a release is requested, run **Actions → Release** on `main`. Select patch, minor
or major. Preview is on by default. Turn it off to open a version PR. Approve the
check run if prompted. Review the diff and wait for a green check. Merging that
PR publishes the version. Keep `main` clear until publication is verified.

Never move a tag or overwrite a published version. For a partial release, inspect
the registry and tag, then rerun the failed job on the same commit. Verify the
GitHub release and registry before updating consumers.

The [release workflow](.github/workflows/release.yml) publishes
`@maduser/aldente-ts` through npm trusted publishing. Keep the workflow filename
and repository binding in sync. Never add a publish token.

**Update AlDente dependencies** checks every six hours and can be run manually
on `main`. Manual runs default to preview. Review generated PRs, approve the
check run if prompted and wait for CI. Never auto-merge. Keep the shared
`judus/aldente-app` automation pinned to a reviewed commit.

Pin the published App exactly. Commit both npm manifests on updates.
