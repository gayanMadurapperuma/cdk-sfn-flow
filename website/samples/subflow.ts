import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class OrderStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });

    // A reusable child workflow.
    const validation = new FlowWorkflow(this, "ValidationFlow", {
      steps: [Step.task("Check", { invoke: Invoke.lambda(fn("CheckFn")), next: "end" })],
    });

    new FlowWorkflow(this, "OrderFlow", {
      steps: [
        // Runs the child workflow and waits for it to finish. Its output becomes the output of this state.
        Step.subflow("Validate", { workflow: validation, input: "{% $states.input %}", next: "Ship" }),
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
