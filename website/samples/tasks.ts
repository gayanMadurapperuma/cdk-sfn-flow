import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, RetryPresets, Step } from "cdk-sfn-flow";

export class PricingStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const priceFn = new lambda.Function(this, "PriceFn", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "price.handler",
      code: lambda.Code.fromAsset("lambda"),
    });

    new FlowWorkflow(this, "PriceFlow", {
      steps: [
        Step.task("Price", {
          invoke: Invoke.lambda(priceFn),
          // Send only the fields the function needs, not the whole state.
          input: '{% { "sku": $states.input.sku, "quantity": $states.input.quantity } %}',
          timeout: Duration.seconds(30),
          // Retry only Lambda's own transient errors, five times with exponential backoff.
          retry: {
            errors: RetryPresets.lambdaTransient,
            attempts: 5,
            interval: Duration.seconds(1),
            backoffRate: 2,
          },
          next: "end",
        }),
      ],
    });
  }
}
