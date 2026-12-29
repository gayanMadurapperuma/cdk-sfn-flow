import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class DeliveryStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });

    new FlowWorkflow(this, "DeliveryFlow", {
      steps: [
        Step.task("Submit", { invoke: Invoke.lambda(fn("SubmitFn")), next: "Cooldown" }),
        // A fixed delay of five minutes.
        Step.wait("Cooldown", { seconds: 300, next: "Slot" }),
        // Wait until a timestamp held in the state input, such as "2027-01-05T09:00:00Z".
        Step.wait("Slot", { untilExpr: "{% $states.input.deliverAt %}", next: "Ship" }),
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
