# Publishing `@ricsam/threadline`

The server/web root remains private (`issue-tracker`). Only `cli/package.json` is published, with its own semantic version (initial CLI release: `0.1.0`). No application dependencies or credentials belong in this package.

## Trusted publisher

npm package: `@ricsam/threadline`

- Provider: GitHub Actions
- Organization/user: `ricsam`
- Repository: `threadline`
- Workflow filename: **`publish-npm.yml`** (filename only)
- Environment: none
- Allowed action: **npm publish** (npm stage publish is also implicitly allowed)
- No `NPM_TOKEN` or `NODE_AUTH_TOKEN` secret

The connection was configured through npm's authenticated website. npm requires the first successful publish within two days of creation to validate/bind the connection. If it expires before activation, recreate it through package settings with the same values. Website OTP confirmation may be required; never paste OTPs into CI, chat, or source files.

## Workflow behavior

`.github/workflows/publish-npm.yml` follows the selection-manager model: versioned package changes on `main` publish through npm's GitHub OIDC trust. Relevant path filters avoid runs for unrelated application changes; manual dispatch on `main` supports retrying a failed release.

The job:

1. Uses a **GitHub-hosted** runner (`ubuntu-latest`), because npm trusted publishing does not support self-hosted runners.
2. Grants only `contents: read` and `id-token: write`.
3. Sets up **Node 24**, then explicitly installs **npm 11.13.0** and prints/checks the version. Do not rely on the runner/setup-node bundled npm: trusted publishing needs npm **11.5.1+** and Node **22.14+**. Keep this pin updated as needed without reverting below the minimum.
4. Checks the public registry for the exact `cli/package.json` version. Existing versions skip publishing; registry errors fail closed. Only stable `major.minor.patch` versions are accepted by this workflow.
5. Installs locked dependencies using Bun and typechecks the application and CLI.
6. Bundles the Node executable for the npm package. No automated test suites run.
7. Runs `npm publish --access public --ignore-scripts` from `cli/`. npm obtains short-lived credentials from GitHub OIDC. No manual token is required.

Publishing runs are serialized without cancellation during publish. The workflow does not create Git tags, modify sources or run on pull requests/forks. The repository field must remain `git+https://github.com/ricsam/threadline.git` for trusted-publisher validation.

## Provenance

The workflow intentionally passes no `--provenance` flag and `cli/package.json` sets no `publishConfig.provenance`: npm rejects provenance attestations from private repositories (`E422`), and adds provenance automatically when trusted publishing runs from a public repository.

## Release checklist

1. Update `cli/package.json` to a new stable version. The root/chart version is independent.
2. Update CLI docs and run:

   ```sh
   bun install --frozen-lockfile
   bun run typecheck
   bun run build:cli:npm
   ```

3. Manually verify affected browser authorization and API-access UI flows, recording the results. Commit and push the intended changes to `main`. Relevant source changes without a version bump run only the registry check and skip publication.
4. Check the **Publish Threadline CLI to npm** action, then verify `npm view @ricsam/threadline version` and installation with `npx @ricsam/threadline@VERSION --help`. Check the npm trusted publisher is validated after its first release. npm processes new versions asynchronously: the publish log ends with "Your package is being processed and may take a few minutes to become available", and 0.3.0 appeared in the registry about three minutes after the workflow succeeded. Wait and check again; never republish a version.

`bun run build:cli:npm` creates ignored `cli/dist/threadline.js` plus `cli/LICENSE` copied from the repository license. The npm tarball includes exactly these, `cli/README.md`, and `cli/package.json`. It has no runtime dependencies or install scripts. The executable runs with Node 22.14+ on Linux/macOS. The separate `bun run build:cli` still produces a standalone Bun-compiled binary outside the web-served `dist/` directory.

If npm reports an existing version after a lost publish response, verify the registry rather than blindly retrying. npm versions are immutable; fixes need a new version. If OIDC fails, check the npm version, workflow filename, repository URL, runner type, and `id-token: write` permission before considering any token-based workaround.
