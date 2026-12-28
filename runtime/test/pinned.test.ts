import { memoryS3 } from "./s3-mock";
import {
  ENV_PAYLOAD_ALLOWED_BUCKETS,
  ENV_PAYLOAD_BUCKET,
  ENV_PAYLOAD_MODE,
  ENV_PAYLOAD_PREFIX,
  offload,
  pinnedBuckets,
  resolveInput,
  resolveRefs,
  withPayload,
} from "../src";

const env = process.env;
let s3: ReturnType<typeof memoryS3>;

beforeEach(() => {
  process.env = { ...env };
  for (const name of [
    ENV_PAYLOAD_BUCKET,
    ENV_PAYLOAD_MODE,
    ENV_PAYLOAD_PREFIX,
    ENV_PAYLOAD_ALLOWED_BUCKETS,
  ]) {
    delete process.env[name];
  }
  s3 = memoryS3();
});

afterEach(() => {
  s3.mock.restore();
  process.env = env;
});

/** A reference that points at `key` in `bucket`. */
const ref = (bucket: string, key: string) => ({
  $flowRef: { bucket, key, size: 1 },
});

describe("reference cycles", () => {
  test("a reference that points at itself is rejected", async () => {
    s3.objects.set(
      "b/flow/self.json",
      JSON.stringify(ref("b", "flow/self.json")),
    );
    await expect(
      resolveRefs(ref("b", "flow/self.json"), { allowedBuckets: ["b"] }),
    ).rejects.toThrow(
      "reference cycle: s3://b/flow/self.json refers back to itself",
    );
  });

  test("a loop through two objects is rejected", async () => {
    s3.objects.set(
      "b/flow/a.json",
      JSON.stringify({ next: ref("b", "flow/b.json") }),
    );
    s3.objects.set(
      "b/flow/b.json",
      JSON.stringify({ next: ref("b", "flow/a.json") }),
    );
    await expect(
      resolveRefs(ref("b", "flow/a.json"), { allowedBuckets: ["b"] }),
    ).rejects.toThrow("reference cycle");
  });

  test("sibling references to the same object are not a cycle", async () => {
    const shared = await offload(
      { n: 1 },
      { bucket: "b", mode: "s3", key: "flow/shared.json" },
    );
    await expect(
      resolveRefs({ left: shared, right: [shared] }, { allowedBuckets: ["b"] }),
    ).resolves.toEqual({ left: { n: 1 }, right: [{ n: 1 }] });
  });
});

describe("pinned buckets (FLOW_PAYLOAD_ALLOWED_BUCKETS)", () => {
  const envelope = (
    bucket: string,
    prefix = "flow/orders",
    data: unknown = {},
  ) => ({
    $flow: { bucket, prefix, mode: "s3", execution: "e", step: "s" },
    data,
  });

  test("parses a comma-separated list and ignores blanks", () => {
    expect(
      pinnedBuckets({ [ENV_PAYLOAD_ALLOWED_BUCKETS]: " a, b ,,c " }),
    ).toEqual(["a", "b", "c"]);
    expect(pinnedBuckets({})).toBeUndefined();
  });

  test("the envelope cannot choose a bucket that is not pinned", async () => {
    process.env[ENV_PAYLOAD_ALLOWED_BUCKETS] = "own";
    await expect(resolveInput(envelope("victim"))).rejects.toThrow(
      "refusing the payload bucket 'victim': it is not in FLOW_PAYLOAD_ALLOWED_BUCKETS",
    );
  });

  test("the envelope cannot read another bucket through a reference", async () => {
    process.env[ENV_PAYLOAD_ALLOWED_BUCKETS] = "own";
    await expect(
      resolveInput(
        envelope("own", "flow/orders", {
          secret: ref("victim", "flow/x.json"),
        }),
      ),
    ).rejects.toThrow("refusing to resolve s3://victim/flow/x.json");
  });

  test("references outside flow/ are rejected even when the envelope asks for them", async () => {
    process.env[ENV_PAYLOAD_ALLOWED_BUCKETS] = "own";
    s3.objects.set("own/private/x.json", JSON.stringify({ a: 1 }));
    await expect(
      resolveInput(
        envelope("own", "flow/orders", { x: ref("own", "private/x.json") }),
      ),
    ).rejects.toThrow("the key is outside the allowed prefixes (flow/)");
  });

  test("a prefix outside flow/ is refused, since outputs are written under it", async () => {
    process.env[ENV_PAYLOAD_ALLOWED_BUCKETS] = "own";
    await expect(resolveInput(envelope("own", "private/x"))).rejects.toThrow(
      "must start with 'flow/'",
    );
  });

  test("a pinned bucket and a flow/ reference resolve", async () => {
    process.env[ENV_PAYLOAD_ALLOWED_BUCKETS] = "own";
    const stored = await offload(
      { a: 1 },
      { bucket: "own", mode: "s3", key: "flow/orders/x.json" },
    );
    const result = await resolveInput(
      envelope("own", "flow/orders", { order: stored }),
    );
    expect(result.input).toEqual({ order: { a: 1 } });
  });

  test("withPayload refuses an unpinned output bucket before writing anything", async () => {
    process.env[ENV_PAYLOAD_ALLOWED_BUCKETS] = "own";
    const handler = withPayload(async () => ({ big: "x".repeat(10) }));
    await expect(handler(envelope("victim"), {})).rejects.toThrow(
      "not in FLOW_PAYLOAD_ALLOWED_BUCKETS",
    );
    expect(s3.objects.size).toBe(0);
  });

  test("without the variable, the envelope keeps its existing behaviour", async () => {
    // Deployments that do not set the variable keep trusting the envelope, as before.
    const stored = await offload(
      { a: 1 },
      { bucket: "victim", mode: "s3", key: "flow/orders/x.json" },
    );
    const result = await resolveInput(
      envelope("victim", "flow/orders", { order: stored }),
    );
    expect(result.input).toEqual({ order: { a: 1 } });
  });
});
