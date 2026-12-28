import jsonata from "jsonata";
import { fn, synth } from "./util";
import { Invoke, PayloadStrategy, Step, TaskPattern } from "../src";

/* eslint-disable @typescript-eslint/no-explicit-any */

const TOKEN = "token-NEW-123";
const OFFLOADED = {
  $flowRef: {
    bucket: "payloads",
    key: "flow/orders/exec-1/ProcessOrder/a.json",
    size: 9,
  },
};

/** The Lambda payload expression of the Approve state, without its `{% %}` wrapper. */
function payloadExpression(asl: any, state: string): string {
  const payload: string = asl.States[state].Arguments.Payload;
  return payload
    .replace(/^\s*\{%/, "")
    .replace(/%\}\s*$/, "")
    .trim();
}

/** Evaluates the generated payload as Step Functions would, for a given state input. */
async function evaluatePayload(
  expression: string,
  input: unknown,
): Promise<any> {
  // Bindings are named without the `$`: `$states` in the expression is the binding `states`.
  return jsonata(expression).evaluate(
    {},
    {
      states: {
        input,
        context: {
          Task: { Token: TOKEN },
          Execution: { Name: "exec-1" },
          State: { Name: "Approve" },
        },
      },
    },
  );
}

function callbackWorkflow(input?: string) {
  return synth((stack) => ({
    payload: { strategy: PayloadStrategy.S3 },
    steps: [
      Step.task("ProcessOrder", {
        invoke: Invoke.lambda(fn(stack, "Process")),
      }),
      Step.task("Approve", {
        invoke: Invoke.lambda(fn(stack, "Approval")),
        pattern: TaskPattern.CALLBACK,
        input,
        timeout: undefined,
      }),
    ],
  }));
}

describe("callback tasks with offloaded payloads", () => {
  test("the envelope data merges the token into the input", () => {
    const { asl } = callbackWorkflow();
    expect(payloadExpression(asl, "Approve")).toContain(
      '"data": $merge([$states.input, { "taskToken": $states.context.Task.Token }])',
    );
  });

  test("the evaluated payload keeps the reference and the token together", async () => {
    const { asl } = callbackWorkflow();
    const payload = await evaluatePayload(
      payloadExpression(asl, "Approve"),
      OFFLOADED,
    );
    expect(payload.data).toEqual({ ...OFFLOADED, taskToken: TOKEN });
    expect(payload.$flow.execution).toBe("exec-1");
    expect(payload.$flow.step).toBe("Approve");
  });

  test("a business field named taskToken in the previous output is replaced by the real token", async () => {
    const { asl } = callbackWorkflow();
    const input = { ...OFFLOADED, taskToken: "business-value" };
    const payload = await evaluatePayload(
      payloadExpression(asl, "Approve"),
      input,
    );
    expect(payload.data.taskToken).toBe(TOKEN);
  });

  test("a custom input expression keeps the reference nested and the token at the top", async () => {
    const { asl } = callbackWorkflow('{% { "order": $states.input } %}');
    const payload = await evaluatePayload(
      payloadExpression(asl, "Approve"),
      OFFLOADED,
    );
    expect(payload.data).toEqual({ order: OFFLOADED, taskToken: TOKEN });
  });

  test("an inline previous output (no reference) keeps its fields and the token", async () => {
    const { asl } = callbackWorkflow();
    const payload = await evaluatePayload(payloadExpression(asl, "Approve"), {
      total: 99,
      sku: "s1",
    });
    expect(payload.data).toEqual({ total: 99, sku: "s1", taskToken: TOKEN });
  });
});
