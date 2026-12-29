#!/usr/bin/env node
/**
 * Works out the next release version from the commits since the last `v*.*.*` tag.
 *
 * Usage: node build-tools/next-version.js [--bump auto|patch|minor|major] [--ref <ref>]
 *
 * Prints the version without the `v` prefix, or nothing when no release is due. A manual --bump
 * always releases. Commit types follow Conventional Commits: `feat` gives a minor release; `fix`,
 * `perf` and `revert` give a patch; `!` after the type or a `BREAKING CHANGE:` footer gives a major
 * one (a minor one while the version is 0.x). Other types do not release.
 */
const { execFileSync } = require('child_process');

const RANK = { patch: 1, minor: 2, major: 3 };
const PATCH_TYPES = ['fix', 'perf', 'revert'];

/** The release level one commit message asks for, or null when it does not release. */
function bumpFor(message) {
  const header = message.split('\n')[0];
  const match = /^(\w+)(\([^)]*\))?(!)?:/.exec(header);
  if ((match && match[3] === '!') || /^BREAKING[ -]CHANGE:/m.test(message)) return 'major';
  if (!match) return null;
  if (match[1] === 'feat') return 'minor';
  if (PATCH_TYPES.includes(match[1])) return 'patch';
  return null;
}

/**
 * The next version after `current` (for example '0.2.1'), or null when no release is due.
 * `bump` other than 'auto' releases at that level whatever the commits say.
 */
function nextVersion({ current, messages, bump = 'auto' }) {
  const [major, minor, patch] = current.split('.').map(Number);
  let level = bump;
  if (bump === 'auto') {
    for (const message of messages) {
      const found = bumpFor(message);
      if (found && (!level || level === 'auto' || RANK[found] > RANK[level])) level = found;
    }
    // While the version is 0.x, a breaking change is a minor release (the 1.0 call is made by hand).
    if (level === 'major' && major === 0) level = 'minor';
    if (!RANK[level]) return null;
  } else if (!RANK[bump]) {
    throw new Error(`unknown bump '${bump}': use auto, patch, minor or major`);
  }
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function parseArgs(argv) {
  const opts = { bump: 'auto', ref: 'HEAD' };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--bump') opts.bump = argv[i + 1];
    else if (argv[i] === '--ref') opts.ref = argv[i + 1];
    else throw new Error(`unknown argument '${argv[i]}'`);
  }
  return opts;
}

function main(argv) {
  const { bump, ref } = parseArgs(argv);
  const tags = git(['tag', '--merged', ref, '--list', 'v[0-9]*.[0-9]*.[0-9]*', '--sort=-v:refname'])
    .split('\n')
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
  if (tags.length === 0) throw new Error(`no v<major>.<minor>.<patch> tag reachable from ${ref}`);
  const log = git(['log', '--no-merges', '--format=%B%x00', `${tags[0]}..${ref}`]);
  const messages = log.split('\0').map((m) => m.trim()).filter(Boolean);
  const version = nextVersion({ current: tags[0].slice(1), messages, bump });
  if (version) process.stdout.write(`${version}\n`);
}

module.exports = { bumpFor, nextVersion };

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
}
