// The release version script is plain JavaScript run by the tag workflow; these tests pin its rules.
const { bumpFor, nextVersion } = jest.requireActual(
  "../build-tools/next-version.js",
);

describe("bumpFor", () => {
  test.each([
    ["feat: add a retry preset", "minor"],
    ["feat(payload)!: rename a prop", "major"],
    ["fix: keep the token out of the logs", "patch"],
    ["fix(example): keep the order", "patch"],
    ["perf: skip a copy", "patch"],
    ["revert: undo the change", "patch"],
    ["docs: explain the site", null],
    ["chore(deps): upgrade", null],
    ["ci: pin an action", null],
    ["not a conventional message", null],
  ])("%j -> %s", (message, expected) => {
    expect(bumpFor(message)).toBe(expected);
  });

  test("a BREAKING CHANGE footer makes any type a major change", () => {
    expect(
      bumpFor("fix: change the default\n\nBREAKING CHANGE: the default moved"),
    ).toBe("major");
  });
});

describe("nextVersion", () => {
  test("the highest level among the commits wins", () => {
    expect(
      nextVersion({
        current: "0.2.1",
        messages: ["fix: a", "feat: b", "docs: c"],
      }),
    ).toBe("0.3.0");
    expect(
      nextVersion({ current: "0.2.1", messages: ["fix: a", "perf: b"] }),
    ).toBe("0.2.2");
  });

  test("commits that do not release give no version", () => {
    expect(
      nextVersion({ current: "0.2.1", messages: ["docs: a", "chore: b"] }),
    ).toBeNull();
    expect(nextVersion({ current: "0.2.1", messages: [] })).toBeNull();
  });

  test("a breaking change while the version is 0.x is a minor release", () => {
    expect(
      nextVersion({ current: "0.2.1", messages: ["feat!: drop a prop"] }),
    ).toBe("0.3.0");
  });

  test("a breaking change from 1.x on is a major release", () => {
    expect(
      nextVersion({ current: "1.2.3", messages: ["fix!: drop a prop"] }),
    ).toBe("2.0.0");
  });

  test("a manual bump releases even with no releasing commits", () => {
    expect(
      nextVersion({ current: "0.2.1", messages: ["docs: a"], bump: "patch" }),
    ).toBe("0.2.2");
    expect(nextVersion({ current: "0.2.1", messages: [], bump: "minor" })).toBe(
      "0.3.0",
    );
    expect(nextVersion({ current: "0.2.1", messages: [], bump: "major" })).toBe(
      "1.0.0",
    );
  });

  test("an unknown manual bump is rejected", () => {
    expect(() =>
      nextVersion({ current: "0.2.1", messages: [], bump: "huge" }),
    ).toThrow(/unknown bump/);
  });
});
