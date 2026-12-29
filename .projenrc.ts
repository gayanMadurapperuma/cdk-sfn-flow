import { awscdk, github, javascript, typescript } from "projen";

const author = "Gayan Madurapperuma";
const authorAddress = "madurapperumamags@gmail.com";
const repositoryUrl = "https://github.com/gayanMadurapperuma/cdk-sfn-flow.git";
// The documentation site. npm and PyPI show it as the homepage link.
const homepage = "https://gayanmadurapperuma.github.io/cdk-sfn-flow/";

const project = new awscdk.AwsCdkConstructLibrary({
  name: "cdk-sfn-flow",
  description:
    "Config-driven AWS Step Functions workflows for CDK. Describe behaviour, not states.",
  author,
  authorAddress,
  repositoryUrl,
  homepage,
  license: "Apache-2.0",
  keywords: [
    "aws",
    "cdk",
    "awscdk",
    "step-functions",
    "stepfunctions",
    "jsonata",
    "workflow",
  ],

  cdkVersion: "2.273.0",
  constructsVersion: "10.8.1",
  jsiiVersion: "~6.0.0",
  minNodeVersion: "20.0.0",
  workflowNodeVersion: "22.x",

  defaultReleaseBranch: "main",
  packageManager: javascript.NodePackageManager.NPM,
  projenrcTs: true,
  prettier: true,
  eslint: true,

  // The PR title check is written below, because projen's version runs on pull_request_target,
  // which GitHub blocks by default on public repositories.
  githubOptions: {
    pullRequestLint: false,
  },

  publishToPypi: {
    distName: "cdk-sfn-flow",
    module: "cdk_sfn_flow",
  },

  // Releases are tag-driven (see the "release" workflow below), not on every push to main.
  release: false,
  // Build PRs and every push to main and dev (the README badge tracks main).
  buildWorkflowOptions: {
    workflowTriggers: {
      pullRequest: {},
      workflowDispatch: {},
      push: { branches: ["main", "dev"] },
    },
  },

  // Integration branch: feature PRs merge into dev, and dev merges into main to release.
  // The nightly dependency-upgrade PRs target dev too.
  depsUpgradeOptions: {
    workflowOptions: { branches: ["dev"] },
  },

  // Check the public API against the last published version on every build (jsii-diff).
  compat: true,

  // Tests parse every generated JSONata expression with the reference implementation.
  devDeps: ["jsonata@^2"],

  // The docs samples import the library by its package name, so the tests can type-check them.
  tsconfigDev: {
    compilerOptions: {
      paths: { "cdk-sfn-flow": ["../src/index.ts"] },
    },
  },

  gitignore: [
    "cdk.out/",
    ".DS_Store",
    // The documentation site (website/): build output and generated reference pages.
    "website/node_modules/",
    "website/dist/",
    "website/.astro/",
    "website/src/content/docs/reference/api/",
  ],
  npmignoreEnabled: true,
});

// The compiler is the core of the library: keep it well covered.
project.package.file.addOverride("jest.coverageThreshold", {
  "./src/compiler/": { statements: 90, branches: 90, functions: 90, lines: 90 },
});
project.package.file.addOverride("jest.watchman", false);

// Folders that are not part of the jsii package.
project.npmignore?.exclude(
  "/runtime/",
  "/examples/",
  "/docs/",
  "/build-tools/",
  "/website/",
  "/.audit-allowlist.json",
  "/ARCHITECTURE.md",
);
project.eslint?.addIgnorePattern("runtime/");
project.eslint?.addIgnorePattern("examples/");
project.eslint?.addIgnorePattern("website/");

// Release builds set the version from the git tag (v1.2.3 -> 1.2.3).
const releaseVersion = process.env.RELEASE_VERSION;
if (releaseVersion) {
  project.package.addVersion(releaseVersion);
}

// js-yaml@3 (via jest coverage tooling) pulls in argparse@1 -> sprintf-js, which has an
// unpatched advisory. load-nyc-config only calls `load`, which js-yaml@4 still provides.
// jest and test-exclude still ask for glob versions affected by GHSA-3g3m-2fjr-6pw4.
// Pins patched releases inside each package's current major. Nested keys only touch the named parent,
// so semver 7 is not forced onto eslint-plugin-import's semver 6, and minimatch 10 (no patched 10.x
// exists) moves to 11 for its parents only. Copies bundled inside aws-cdk-lib and projen cannot be
// overridden; those are allow-listed in .audit-allowlist.json with reasons.
const auditOverrides = {
  "@istanbuljs/load-nyc-config": { "js-yaml": "^4.1.0" },
  glob: "^14.0.9",
  "cross-spawn": "^7.1.2",
  semver: "^7.8.6",
  "eslint-plugin-import": { semver: "^6.3.2" },
  "node-exports-info": { semver: "^6.3.2" },
  "test-exclude": { minimatch: "^11.0.28" },
  "@typescript-eslint/typescript-estree": { minimatch: "^11.0.28" },
};
project.package.addField("overrides", auditOverrides);

/**
 * Non-jsii runtime helper package used inside Lambda handlers.
 * Publishing is wired up in the release-prep milestone.
 */
const runtime = new typescript.TypeScriptProject({
  parent: project,
  outdir: "runtime",
  name: "cdk-sfn-flow-runtime",
  description:
    "Runtime helpers (S3 claim-check payloads) for cdk-sfn-flow Lambda handlers.",
  authorName: author,
  authorEmail: authorAddress,
  repository: repositoryUrl,
  homepage,
  license: "Apache-2.0",
  defaultReleaseBranch: "main",
  packageManager: javascript.NodePackageManager.NPM,
  minNodeVersion: "20.0.0",
  projenrcTs: false,
  prettier: true,
  eslint: true,
  release: false,
  peerDeps: ["@aws-sdk/client-s3@^3.1152.0"],
  devDeps: ["@aws-sdk/client-s3@^3.1152.0", "aws-sdk-client-mock@^4.1.0"],
});
runtime.package.addField("overrides", auditOverrides);
if (releaseVersion) {
  runtime.package.addVersion(releaseVersion);
}
runtime.package.file.addOverride("jest.watchman", false);

// Dependency audit: prod deps must be clean, dev advisories must be allow-listed.
project.testTask.spawn(
  project.addTask("audit", {
    description: "Fail on unapproved npm audit advisories",
    steps: [
      { exec: "node build-tools/audit-check.js ." },
      { exec: "node build-tools/audit-check.js runtime" },
    ],
  }),
);

// The root build (via its test step) also builds and tests the runtime package,
// then installs the packed builds into the example app, synthesises and audits it.
project.testTask.spawn(
  project.addTask("build:runtime", {
    description: "Build and test the runtime package",
    steps: [
      { exec: "npm ci", cwd: "runtime" },
      { exec: "npx projen build", cwd: "runtime" },
    ],
  }),
);

project.testTask.spawn(
  project.addTask("test:example", {
    description:
      "Pack the local builds into examples/order-flow, synth it and audit its dependencies",
    steps: [
      { exec: "node scripts/pack-local.js", cwd: "examples/order-flow" },
      { exec: "npm install --no-audit --no-fund", cwd: "examples/order-flow" },
      { exec: "npm run synth", cwd: "examples/order-flow" },
      {
        exec: "node ../../build-tools/audit-check.js .",
        cwd: "examples/order-flow",
      },
    ],
  }),
);

// Tag-driven release: push a tag like v0.1.0 to stage cdk-sfn-flow and
// cdk-sfn-flow-runtime on npm (a maintainer approves them with 2FA on npmjs.com),
// publish cdk-sfn-flow to PyPI when the PYPI_TOKEN secret is set, then create a
// GitHub release.
// PR title check (Conventional Commits). It runs on pull_request, not pull_request_target: GitHub
// blocks pull_request_target by default on public repositories, which left the check unstarted.
// It only reads the title and needs no secrets, so it works for fork PRs too.
const prTitleTypes = [
  "feat",
  "fix",
  "docs",
  "style",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "revert",
];
const lintWorkflow = project.github?.addWorkflow("pull-request-lint");
lintWorkflow?.on({
  pullRequest: {
    types: [
      "labeled",
      "opened",
      "synchronize",
      "reopened",
      "ready_for_review",
      "edited",
    ],
  },
  mergeGroup: {},
});
lintWorkflow?.addJobs({
  validate: {
    name: "Validate PR title",
    runsOn: ["ubuntu-latest"],
    if: "github.event_name == 'pull_request'",
    permissions: { pullRequests: github.workflows.JobPermission.READ },
    steps: [
      {
        id: "validate-pr-title",
        uses: "amannn/action-semantic-pull-request@48f256284bd46cdaab1048c3721360e808335d50",
        env: { GITHUB_TOKEN: "${{ secrets.GITHUB_TOKEN }}" },
        with: { types: prTitleTypes.join("\n"), requireScope: false },
      },
    ],
  },
});

// Documentation site (website/, Astro Starlight). Pull requests build it and type-check the
// samples; pushes to main build it and deploy it to GitHub Pages.
const docsPaths = [
  "website/**",
  "samples/**",
  "src/**",
  "API.md",
  "README.md",
  "ARCHITECTURE.md",
  "docs/**",
  "examples/order-flow/README.md",
];
const docsWorkflow = project.github?.addWorkflow("docs");
docsWorkflow?.on({
  pullRequest: { paths: docsPaths },
  push: { branches: ["main"], paths: docsPaths },
  workflowDispatch: {},
});
docsWorkflow?.addJobs({
  build: {
    name: "Build site",
    runsOn: ["ubuntu-latest"],
    permissions: { contents: github.workflows.JobPermission.READ },
    steps: [
      {
        name: "Checkout",
        uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      },
      {
        name: "Setup Node.js",
        uses: "actions/setup-node@v7.2.0",
        with: { "node-version": "22.x" },
      },
      // The samples import the library from src/, so the root dependencies are needed too.
      { name: "Install library dependencies", run: "npm ci" },
      {
        name: "Install runtime dependencies",
        run: "npm ci",
        workingDirectory: "runtime",
      },
      {
        name: "Type-check samples",
        run: "npm run samples",
        workingDirectory: "website",
      },
      {
        name: "Install site dependencies",
        run: "npm ci",
        workingDirectory: "website",
      },
      { name: "Build site", run: "npm run build", workingDirectory: "website" },
      {
        name: "Audit site dependencies",
        run: "node build-tools/audit-check.js website",
      },
      {
        name: "Upload Pages artifact",
        if: "github.ref == 'refs/heads/main'",
        uses: "actions/upload-pages-artifact@v5.0.1",
        with: { path: "website/dist" },
      },
    ],
  },
  deploy: {
    name: "Deploy to GitHub Pages",
    needs: ["build"],
    runsOn: ["ubuntu-latest"],
    if: "github.ref == 'refs/heads/main' && github.event_name != 'pull_request'",
    environment: "github-pages",
    permissions: {
      pages: github.workflows.JobPermission.WRITE,
      idToken: github.workflows.JobPermission.WRITE,
      contents: github.workflows.JobPermission.READ,
    },
    steps: [
      { name: "Configure Pages", uses: "actions/configure-pages@v6.0.0" },
      { name: "Deploy", id: "deployment", uses: "actions/deploy-pages@v5.0.1" },
    ],
  },
});

// Release tags are created from commits on main (see the "tag" workflow). Tags pushed by the
// default token do not start workflows, so the tag workflow starts this one with workflow_dispatch.
const tagWorkflow = project.github?.addWorkflow("tag");
tagWorkflow?.on({
  // Runs after a build of main succeeds, so a tag only ever points at a commit that passed.
  workflowRun: {
    workflows: ["build"],
    types: ["completed"],
    branches: ["main"],
  },
  workflowDispatch: {
    inputs: {
      bump: {
        description:
          "auto reads the commits since the last tag (feat: minor, fix/perf/revert: patch, breaking: major).",
        type: "choice",
        options: ["auto", "patch", "minor", "major"],
        default: "auto",
        required: true,
      },
    },
  },
});
tagWorkflow?.addJobs({
  tag: {
    name: "Tag and release",
    runsOn: ["ubuntu-latest"],
    // A successful build of main, or a manual run on main.
    if: "(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main') || (github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.head_branch == 'main')",
    permissions: {
      contents: github.workflows.JobPermission.WRITE,
      actions: github.workflows.JobPermission.WRITE,
    },
    // One tag at a time; a second run waits instead of racing for the same version.
    concurrency: { group: "tag", "cancel-in-progress": false },
    steps: [
      {
        name: "Checkout",
        uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        with: {
          "fetch-depth": 0,
          ref: "${{ github.event.workflow_run.head_sha || github.sha }}",
        },
      },
      {
        name: "Check the build passed for this commit",
        if: "github.event_name == 'workflow_dispatch'",
        env: { GH_TOKEN: "${{ github.token }}" },
        run: [
          'OK="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/build.yml/runs?head_sha=$(git rev-parse HEAD)&status=success" --jq .total_count)"',
          'test "$OK" -gt 0 || { echo "No successful build for this commit on main."; exit 1; }',
        ].join("\n"),
      },
      {
        name: "Work out the version",
        id: "version",
        env: { BUMP: "${{ github.event.inputs.bump || 'auto' }}" },
        // Assign first: a failed script must fail the step, not pass with an empty version.
        run: [
          'VERSION="$(node build-tools/next-version.js --bump "$BUMP")"',
          'echo "version=$VERSION" >> "$GITHUB_OUTPUT"',
        ].join("\n"),
      },
      {
        name: "Warn if the previous version is not on npm",
        if: "steps.version.outputs.version != ''",
        run: [
          "PREV=\"$(git tag --merged HEAD --list 'v*.*.*' --sort=-v:refname | head -1)\"",
          'npm view "cdk-sfn-flow@${PREV#v}" version >/dev/null 2>&1 || echo "::warning::cdk-sfn-flow ${PREV#v} is not on npm yet. Approve or reject its staged version before this release."',
        ].join("\n"),
      },
      {
        name: "Create the tag",
        id: "tag",
        if: "steps.version.outputs.version != ''",
        env: { VERSION: "${{ steps.version.outputs.version }}" },
        run: [
          'if git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then echo "v$VERSION already exists."; exit 1; fi',
          'git config user.name "github-actions[bot]"',
          'git config user.email "41898282+github-actions[bot]@users.noreply.github.com"',
          'git tag -a "v$VERSION" -m "v$VERSION" "$(git rev-parse HEAD)"',
          'git push origin "refs/tags/v$VERSION"',
        ].join("\n"),
      },
      {
        name: "Start the release",
        if: "steps.version.outputs.version != ''",
        env: {
          GH_TOKEN: "${{ github.token }}",
          GH_REPO: "${{ github.repository }}",
          VERSION: "${{ steps.version.outputs.version }}",
        },
        run: 'gh workflow run release.yml --ref "v$VERSION"',
      },
      {
        name: "Summary",
        if: "steps.version.outputs.version != ''",
        env: { VERSION: "${{ steps.version.outputs.version }}" },
        run: 'echo "Released v$VERSION: tagged and the release workflow started." >> "$GITHUB_STEP_SUMMARY"',
      },
      {
        name: "No release due",
        if: "steps.version.outputs.version == ''",
        run: 'echo "No release is due: no feat, fix, perf or revert since the last tag." >> "$GITHUB_STEP_SUMMARY"',
      },
    ],
  },
});

const releaseWorkflow = project.github?.addWorkflow("release");
releaseWorkflow?.on({ push: { tags: ["v*.*.*"] }, workflowDispatch: {} });
releaseWorkflow?.addJobs({
  release: {
    runsOn: ["ubuntu-latest"],
    // Only tags; a manual run on a branch must not publish.
    if: "startsWith(github.ref, 'refs/tags/v')",
    // The npm trusted publishers are bound to this environment, which only accepts v* tags.
    environment: "npm",
    // id-token: npm trusted publishing (OIDC) and provenance attestations.
    permissions: {
      contents: github.workflows.JobPermission.WRITE,
      idToken: github.workflows.JobPermission.WRITE,
    },
    // Secrets can't be referenced in step `if:`, so expose whether one is set.
    env: { CI: "true", HAS_PYPI_TOKEN: "${{ secrets.PYPI_TOKEN != '' }}" },
    steps: [
      {
        name: "Checkout",
        uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        with: { "fetch-depth": 0 },
      },
      {
        name: "Setup Node.js",
        uses: "actions/setup-node@v7.0.0",
        with: { "node-version": "22.x" },
      },
      // `npm stage publish` needs npm >= 11.15.0; Node 22 ships npm 10.
      { name: "Upgrade npm", run: "npm install -g npm@^11.15.0" },
      {
        name: "Setup Python",
        uses: "actions/setup-python@v7.0.0",
        with: { "python-version": "3.x" },
      },
      {
        name: "Resolve version",
        run: [
          'VERSION="${GITHUB_REF_NAME#v}"',
          'echo "$VERSION" | grep -Eq "^[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?$" || { echo "Invalid tag $GITHUB_REF_NAME"; exit 1; }',
          'echo "RELEASE_VERSION=$VERSION" >> "$GITHUB_ENV"',
        ].join("\n"),
      },
      { name: "Install dependencies", run: "npm ci" },
      { name: "Build", run: "npx projen build && npx projen package-all" },
      {
        name: "Check versions",
        run: [
          'test "$(node -p "require(\'./package.json\').version")" = "$RELEASE_VERSION"',
          'test "$(node -p "require(\'./runtime/package.json\').version")" = "$RELEASE_VERSION"',
          "ls dist/js dist/python runtime/dist/js",
        ].join("\n"),
      },
      // Trusted publishing (OIDC), no token. The trusted publishers only allow
      // `npm stage publish`, so versions go live once approved on npmjs.com.
      {
        name: "Stage cdk-sfn-flow on npm",
        env: { NPM_CONFIG_PROVENANCE: "true" },
        run: "npm stage publish dist/js/cdk-sfn-flow@*.jsii.tgz --access public",
      },
      {
        name: "Stage cdk-sfn-flow-runtime on npm",
        env: { NPM_CONFIG_PROVENANCE: "true" },
        run: "npm stage publish runtime/dist/js/cdk-sfn-flow-runtime-*.tgz --access public",
      },
      {
        name: "Publish cdk-sfn-flow to PyPI",
        if: "env.HAS_PYPI_TOKEN == 'true'",
        env: {
          TWINE_USERNAME: "__token__",
          TWINE_PASSWORD: "${{ secrets.PYPI_TOKEN }}",
        },
        run: [
          "python -m pip install --upgrade twine",
          "python -m twine upload --non-interactive dist/python/*",
        ].join("\n"),
      },
      {
        name: "Create or update GitHub release",
        env: { GH_TOKEN: "${{ github.token }}" },
        run: [
          'if gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1; then',
          '  gh release upload "$GITHUB_REF_NAME" --clobber dist/js/*.tgz dist/python/* runtime/dist/js/*.tgz',
          "else",
          '  gh release create "$GITHUB_REF_NAME" --title "$GITHUB_REF_NAME" --generate-notes dist/js/*.tgz dist/python/* runtime/dist/js/*.tgz',
          "fi",
        ].join("\n"),
      },
    ],
  },
});

project.synth();
