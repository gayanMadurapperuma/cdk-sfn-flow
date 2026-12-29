# Contributing

Thanks for your interest in `cdk-sfn-flow`!

## Development

This repository is managed by [projen](https://github.com/projen/projen). Do not edit generated files
(they are read-only). Change `.projenrc.ts` instead, then run `npx projen`.

```bash
npm install
npx projen build   # jsii compile (TS + Python), lint, tests, runtime/, examples/order-flow synth, dependency audit
npx projen test    # tests only
```

Layout:

- `src/`: the jsii construct library (`cdk-sfn-flow`, published to npm and PyPI)
- `runtime/`: a plain TypeScript package (`cdk-sfn-flow-runtime`) used inside Lambda handlers
- `examples/order-flow/`: a deployable example app (installs the locally packed builds)
- `docs/`: payload strategy and validation rule reference

The README example is snapshot-tested (`test/readme-example.test.ts`). If you change generated output on
purpose, update the snapshot with `npx projen test` and commit it.

## Pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/) for PR titles (`feat:`, `fix:`, `chore:` …).
- Add tests for new behaviour. Every validation rule must have a test.
- Keep public APIs jsii-compatible: no union types, generics or function-typed props.

## Branches

- `main` is the released code. Release tags are created here.
- `dev` is the integration branch. Every change lands here first, through a PR, and is tested on AWS together.
- Feature branches are cut from `dev`, one fix per branch, and their PRs target `dev`.
- To release, open one PR from `dev` to `main` and merge it with a merge commit (not a squash), so `main` and `dev` stay in step.

## Releasing

Tags are created by `.github/workflows/tag.yml`, not by hand. After a `build` of `main` passes, the tag workflow:

1. works out the next version from the commits since the last tag with `build-tools/next-version.js`:
   `feat:` gives a minor release, `fix:`, `perf:` and `revert:` give a patch, and `!` or a `BREAKING CHANGE:`
   footer gives a major one (a minor one while the version is 0.x). Other commits (`docs`, `chore`, `ci`, `test`,
   `refactor`, `build`, `style`) do not release,
2. tags that commit `vX.Y.Z` and pushes the tag,
3. starts `.github/workflows/release.yml` on the tag, which builds with `RELEASE_VERSION=X.Y.Z`, stages both packages
   on npm with provenance, publishes `cdk-sfn-flow` to PyPI when `PYPI_TOKEN` is set, and creates or updates the
   GitHub release with generated notes and the built artifacts.

To release without a new commit, or to force a bump, open Actions → **tag** → **Run workflow** on `main` and choose
`auto`, `patch`, `minor` or `major`. A manual run only works on a commit whose build passed.

Tags pushed by hand also start `release.yml`, so prefer the workflow. Do not create the GitHub release by hand: the
release workflow creates it.

Staged versions are not installable until a maintainer approves them with 2FA, either on npmjs.com (package → Staged versions → Approve) or with `npm stage list` and `npm stage approve <stage-id>`. Approve both packages.

npm publishing uses [trusted publishing](https://docs.npmjs.com/trusted-publishers) (OIDC, no npm token). Each package has a trusted publisher on npmjs.com for `gayanMadurapperuma/cdk-sfn-flow`, workflow `release.yml`, environment `npm`, allowed action `npm stage publish` only. The `npm` GitHub environment only accepts `v*` tags.

Repository secrets:

- `PYPI_TOKEN` (optional): PyPI API token. The PyPI upload is skipped when it is not set.
- `PROJEN_GITHUB_TOKEN`: fine-grained token (Contents, Pull requests and Workflows: read/write on this repo) used by the nightly `upgrade` workflow to open dependency PRs.

Before a release, run the integration test once (it deploys to AWS; see `examples/order-flow/README.md`).

Order of steps for a release:

1. Decide on the staged versions before the next release. Approve or reject the staged versions of both packages first:
   approving an older staged version after a newer one moves `latest` back.
2. Merge `dev` into `main` (merge commit). Every build of `main` that passes creates the release tag, so the tag
   always points at a commit that was built and tested.
3. Approve the staged `cdk-sfn-flow` and `cdk-sfn-flow-runtime` versions on npmjs.com.
4. Check the release on the public registry:

   ```bash
   node build-tools/check-release.js X.Y.Z
   ```

   It fails until both packages are installable at that version and `latest` points at it.
