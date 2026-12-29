import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class RouteStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });

    new FlowWorkflow(this, "RouteFlow", {
      steps: [
        Step.choice("Route", {
          // The first branch whose condition is true wins. `otherwise` always applies when none does.
          branches: [
            { when: "{% $states.input.total > 1000 %}", next: "Review" },
            { when: "{% $states.input.express = true %}", next: "Express" },
          ],
          otherwise: "Standard",
        }),
        Step.task("Review", { invoke: Invoke.lambda(fn("ReviewFn")), next: "Ship" }),
        Step.task("Express", { invoke: Invoke.lambda(fn("ExpressFn")), next: "Ship" }),
        Step.task("Standard", { invoke: Invoke.lambda(fn("StandardFn")), next: "Ship" }),
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
