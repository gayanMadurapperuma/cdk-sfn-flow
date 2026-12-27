# Security

## Reporting a vulnerability

Please report vulnerabilities privately through
[GitHub security advisories](https://github.com/gayanMadurapperuma/cdk-sfn-flow/security/advisories/new)
rather than public issues.

## Dependency audit policy

Every build runs `build-tools/audit-check.js` for the root package, `runtime/` and `examples/order-flow`:

- **Production dependencies must have zero advisories.** The only exceptions are allow-list entries
  marked `allowProd`, used when no installable version can deliver the patch (for example, a copy
  bundled inside aws-cdk-lib). Each one is listed below.
- **Dev dependencies** may only carry advisories listed in `.audit-allowlist.json`, each with a reason.
  An entry is allowed only when the vulnerable code never sees untrusted input and either no patched version
  exists, or a dependency's bundled copy or required major version prevents adopting the patch.

Current exceptions:

| Advisory | Package | Why it is accepted |
|---|---|---|
| [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | `braces` (dev, via projen / jsii-docgen → fast-glob → micromatch) | No fixed release exists. Glob patterns come only from this repository's build configuration. |
| [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) | `deepmerge` (dev, via jest-config) | No fixed release exists. It only merges this repository's jest configuration. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `minimatch` (dev only) | The fix is in 11.0.1. The production copy is patched: `examples/order-flow` uses aws-cdk-lib 2.279.0, which bundles minimatch 11. The remaining copies are dev-only: eslint's tooling needs minimatch 3, and the root devDependency's bundled copy is covered by GHSA-c859 below. Patterns come only from this repository's configuration. |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | `minimatch` (dev, bundled in aws-cdk-lib 2.273.0 and via projen) | Not reachable here: nothing in this repository calls `minimatch.escape()`. The root devDependency stays on aws-cdk-lib 2.273.0 because projen sets it from `cdkVersion`; it moves to 2.279.0 with a later projen change. |
| [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | `semver` (dev, bundled in projen 0.104 and aws-cdk-lib 2.273.0) | The only patched projen release is 0.105, a breaking major, so it is a separate change. Semver ranges parsed here come only from this repository's `package.json` files. |
