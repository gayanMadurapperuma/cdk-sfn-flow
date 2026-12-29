import type { Stack } from "aws-cdk-lib";
import type * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";
import { FlowWorkflow, Invoke, MapItems, MapMode, Step } from "cdk-sfn-flow";

/**
 * A workflow with three mistakes. `cdk synth` reports all of them together, each with the
 * step path where it is.
 */
export function brokenFlow(stack: Stack, handler: lambda.IFunction): FlowWorkflow {
  const imports = new s3.Bucket(stack, "Imports");
  return new FlowWorkflow(stack, "Broken", {
    steps: [
      // 1. The target does not exist.
      Step.task("Validate", { invoke: Invoke.lambda(handler), next: "Nowhere" }),
      Step.parallel("Enrich", {
        branches: [
          {
            name: "pricing",
            // 2. A branch cannot jump to a step outside the branch.
            steps: [Step.task("GetPrice", { invoke: Invoke.lambda(handler), next: "Ship" })],
          },
          { name: "stock", steps: [Step.task("GetStock", { invoke: Invoke.lambda(handler) })] },
        ],
      }),
      // 3. An inline map cannot read its items from S3.
      Step.map("Each", {
        items: MapItems.fromS3({ bucket: imports, prefix: "in/" }),
        mode: MapMode.INLINE,
        steps: [Step.task("Process", { invoke: Invoke.lambda(handler) })],
      }),
      Step.task("Ship", { invoke: Invoke.lambda(handler), next: "end" }),
    ],
  });
}
