import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, PayloadStrategy, Step } from "cdk-sfn-flow";

export class PricingStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const priceFn = new lambda.Function(this, "PriceFn", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "price.handler",
      code: lambda.Code.fromAsset("lambda"),
    });
    const reviewFn = new lambda.Function(this, "ReviewFn", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "review.handler",
      code: lambda.Code.fromAsset("lambda"),
    });

    new FlowWorkflow(this, "PricingFlow", {
      payload: { strategy: PayloadStrategy.AUTO, thresholdKb: 200, retentionDays: 7 },
      steps: [
        // `total` is read by the choice below, so it stays inline when the output is offloaded.
        Step.task("Price", { invoke: Invoke.lambda(priceFn), keepInline: ["total"] }),
        Step.choice("Route", {
          branches: [{ when: "{% $states.input.total > 1000 %}", next: "Review" }],
          otherwise: "Done",
        }),
        Step.task("Review", { invoke: Invoke.lambda(reviewFn) }),
        Step.succeed("Done"),
      ],
    });
  }
}
