import { memoryS3 } from "./s3-mock";
import {
  ENV_PAYLOAD_BUCKET,
  ENV_PAYLOAD_MODE,
  ENV_PAYLOAD_PREFIX,
  ENV_PAYLOAD_THRESHOLD_KB,
  flowPayloadMiddleware,
  MiddyRequest,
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
    ENV_PAYLOAD_THRESHOLD_KB,
  ]) {
    delete process.env[name];
  }
  s3 = memoryS3();
});
afterEach(() => {
  s3.mock.restore();
  jest.restoreAllMocks();
});
afterAll(() => {
  process.env = env;
});

const BUCKET = "payloads";
const KEY = "flow/orders/exec-1/ProcessOrder/data.json";
const TOKEN = "token-NEW-123";
const ref = (key = KEY) => ({
  $flowRef: { bucket: BUCKET, key, size: 1 },
});

/** Stores `value` where a previous state would have offloaded it. */
function store(value: unknown, key = KEY) {
  s3.objects.set(`${BUCKET}/${key}`, JSON.stringify(value));
}

/** The callback input the workflow builds: the offloaded reference merged with the token. */
const callbackInput = (extra: Record<string, unknown> = {}) => ({
  ...ref(),
  ...extra,
  taskToken: TOKEN,
});

/** Envelope as sent by a Lambda task in S3 mode. */
const envelope = (data: unknown) => ({
  $flow: {
    prefix: "flow/orders",
    execution: "exec-1",
    step: "Approval",
    keepInline: [],
    bucket: BUCKET,
    mode: "s3",
  },
  data,
});

describe("callback token and offloaded payloads", () => {
  test("keeps the token when the input is an offloaded object", async () => {
    store({ total: 99, sku: "s1" });
    const resolved = await resolveRefs(callbackInput(), {
      allowedBuckets: [BUCKET],
    });
    expect(resolved).toEqual({ total: 99, sku: "s1", taskToken: TOKEN });
  });

  test("the token overrides a business field with the same name in the stored payload", async () => {
    store({ total: 99, taskToken: "business-value" });
    const resolved = await resolveRefs(callbackInput(), {
      allowedBuckets: [BUCKET],
    });
    expect(resolved).toEqual({ total: 99, taskToken: TOKEN });
  });

  test("a business taskToken in an inline input is left as it is", async () => {
    const resolved = await resolveRefs(
      { total: 1, taskToken: "business-value" },
      { allowedBuckets: [BUCKET] },
    );
    expect(resolved).toEqual({ total: 1, taskToken: "business-value" });
  });

  test("an inline callback input without a reference keeps its token", async () => {
    const resolved = await resolveRefs(
      { total: 1, taskToken: TOKEN },
      { allowedBuckets: [BUCKET] },
    );
    expect(resolved).toEqual({ total: 1, taskToken: TOKEN });
  });

  test("keeps the token for nested references and parallel results", async () => {
    store({ total: 99 }, "flow/orders/exec-1/Pricing/a.json");
    store({ count: 3 }, "flow/orders/exec-1/Stock/b.json");
    const resolved = await resolveRefs(
      {
        Pricing: ref("flow/orders/exec-1/Pricing/a.json"),
        Stock: ref("flow/orders/exec-1/Stock/b.json"),
        taskToken: TOKEN,
      },
      { allowedBuckets: [BUCKET] },
    );
    expect(resolved).toEqual({
      Pricing: { total: 99 },
      Stock: { count: 3 },
      taskToken: TOKEN,
    });
  });

  test("keeps the token when the stored payload is nested", async () => {
    store({ order: { id: "o-1", lines: [{ sku: "s1" }] } });
    const resolved = await resolveRefs(callbackInput(), {
      allowedBuckets: [BUCKET],
    });
    expect(resolved).toEqual({
      order: { id: "o-1", lines: [{ sku: "s1" }] },
      taskToken: TOKEN,
    });
  });

  test("keeps the token for an offloaded object with $keep fields", async () => {
    store({ status: "ok", payload: "x" });
    const resolved = await resolveRefs(
      callbackInput({ $keep: { status: "ok" }, status: "ok" }),
      { allowedBuckets: [BUCKET] },
    );
    expect(resolved).toEqual({ status: "ok", payload: "x", taskToken: TOKEN });
  });

  test("an array payload is returned without the token, with a warning that does not include it", async () => {
    store([1, 2, 3]);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const resolved = await resolveRefs(callbackInput(), {
      allowedBuckets: [BUCKET],
    });
    expect(resolved).toEqual([1, 2, 3]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("callback task");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
  });

  test("a primitive payload is returned without the token, with a warning", async () => {
    store("done");
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const resolved = await resolveRefs(callbackInput(), {
      allowedBuckets: [BUCKET],
    });
    expect(resolved).toBe("done");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
  });

  test("references in other buckets are still rejected when a token is present", async () => {
    await expect(
      resolveRefs(
        { $flowRef: { bucket: "other", key: KEY, size: 1 }, taskToken: TOKEN },
        { allowedBuckets: [BUCKET] },
      ),
    ).rejects.toThrow(/refusing to resolve/);
  });
});

describe("callback invocations through withPayload", () => {
  test("resolve the input with the token and offload the output as for any invocation", async () => {
    store({ total: 99, sku: "s1" });
    let received: unknown;
    const handler = withPayload(async (input) => {
      received = input;
      return { big: "x".repeat(300 * 1024) };
    });
    const result = (await handler(envelope(callbackInput()), {})) as {
      $flowRef: { key: string };
    };
    expect(received).toEqual({ total: 99, sku: "s1", taskToken: TOKEN });
    expect(result.$flowRef.key).toMatch(/^flow\/orders\/exec-1\/Approval\//);
    expect(s3.objects.size).toBe(2);
  });
});

describe("callback invocations through the Middy middleware", () => {
  test("keeps the token on the event and offloads the response", async () => {
    store({ total: 99, sku: "s1" });
    const middleware = flowPayloadMiddleware();
    const request: MiddyRequest = { event: envelope(callbackInput()) };
    await middleware.before(request);
    expect(request.event).toEqual({ total: 99, sku: "s1", taskToken: TOKEN });

    request.response = { big: "x".repeat(300 * 1024) };
    await middleware.after(request);
    expect(request.response).toMatchObject({
      $flowRef: { bucket: BUCKET },
    });
    expect(s3.objects.size).toBe(2);
  });
});
