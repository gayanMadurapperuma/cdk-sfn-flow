#!/usr/bin/env node
/**
 * Checks a release on the public npm registry: both packages must be installable at the
 * version and `latest` must point at it. Run it after approving the staged versions.
 *
 * Usage: node build-tools/check-release.js <version>
 */
const { execFileSync } = require('child_process');

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('usage: node build-tools/check-release.js <version>');
  process.exit(2);
}

const npmView = (spec, field) => {
  try {
    return execFileSync('npm', ['view', spec, field], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

let failed = false;
for (const name of ['cdk-sfn-flow', 'cdk-sfn-flow-runtime']) {
  const published = npmView(`${name}@${version}`, 'version');
  if (!published) {
    console.error(`${name}@${version} is not installable yet. Approve the staged version on npmjs.com (or with 'npm stage approve').`);
    failed = true;
    continue;
  }
  const latest = npmView(name, 'dist-tags.latest');
  console.log(`${name}@${published} is installable; latest is ${latest}`);
  if (latest !== version) {
    console.error(`${name}: latest is ${latest}, expected ${version}. Check the approval order (approve before the next release).`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
