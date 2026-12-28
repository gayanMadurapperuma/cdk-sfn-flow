import * as sns from "aws-cdk-lib/aws-sns";
import { fn, synth } from "./util";
import { Invoke, RetryPresets, Step } from "../src";
import { DEFAULT_RETRY_ERRORS, resolveRetry } from "../src/defaults";

/* eslint-disable @typescript-eslint/no-explicit-any */

describe("failure alert", () => {
  const build = () =>
    synth((stack) => ({
      alarms: { topic: new sns.Topic(stack, "Alerts") },
      steps: [Step.task("Work", { invoke: Invoke.lambda(fn(stack, "Fn")) })],
    }));

  test("the error is captured before the alert is sent", () => {
    const { asl } = build();
    expect(asl.States.FlowCaptureFailure).toMatchObject({
      Type: "Pass",
      Assign: { failure: "{% $states.input %}" },
      Next: "FlowNotifyFailure",
    });
    expect(asl.States.Work.Catch).toEqual([
      expect.objectContaining({ Next: "FlowCaptureFailure" }),
    ]);
  });

  test("a failed alert ends with the original error, not the publish error", () => {
    const { asl } = build();
    expect(asl.States.FlowNotifyFailure.Catch).toEqual([
      expect.objectContaining({ Next: "FlowFailedAlertError" }),
    ]);
    expect(asl.States.FlowFailedAlertError).toMatchObject({
      Type: "Fail",
      Error: "{% $failure.Error %}",
      Cause: "{% $failure.Cause %}",
    });
    expect(asl.States.FlowNotifyFailure.Next).toBe("FlowFailed");
  });

  test("without an alert topic there is no capture state", () => {
    const { asl } = synth((stack) => ({
      steps: [Step.task("Work", { invoke: Invoke.lambda(fn(stack, "Fn")) })],
    }));
    expect(asl.States.FlowCaptureFailure).toBeUndefined();
  });
});

describe("retry presets", () => {
  test("the transient preset lists only Lambda-raised errors", () => {
    expect(RetryPresets.lambdaTransient).toEqual([
      "Lambda.ServiceException",
      "Lambda.SdkClientException",
      "Lambda.TooManyRequestsException",
    ]);
    expect(RetryPresets.lambdaTransient).not.toContain("States.TaskFailed");
  });

  test("the default retry errors are unchanged", () => {
    expect(DEFAULT_RETRY_ERRORS).toContain("States.TaskFailed");
    expect(resolveRetry({}, {})?.errors).toEqual(DEFAULT_RETRY_ERRORS);
  });

  test("a step can opt in to the preset", () => {
    const retry = resolveRetry(
      {},
      { retry: { errors: RetryPresets.lambdaTransient } },
    );
    expect(retry?.errors).toEqual(RetryPresets.lambdaTransient);
    expect(retry?.maxAttempts).toBe(3);
  });
});
