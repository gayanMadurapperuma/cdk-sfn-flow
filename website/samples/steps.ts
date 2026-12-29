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

    new FlowWorkflow(this, "OrderFlow", {
      steps: [
        // Steps without `next` run in the order they are listed: Validate, then Ship.
        Step.task("Validate", { invoke: Invoke.lambda(fn("ValidateFn")) }),
        // `next: "end"` finishes the workflow after this step.
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
