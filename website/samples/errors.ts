import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, RetryPresets, Step } from "cdk-sfn-flow";

export class PaymentStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });

    new FlowWorkflow(this, "PaymentFlow", {
      defaults: {
        retry: { attempts: 3, interval: Duration.seconds(2), backoffRate: 2 },
        timeout: Duration.minutes(2),
        // Applies to top-level steps that do not set their own catchErrors.
        catchErrors: [{ errors: ["States.ALL"], next: "Failed" }],
      },
      steps: [
        Step.task("Charge", {
          invoke: Invoke.lambda(fn("ChargeFn")),
          // Retry only Lambda's transient errors. Charging twice is worse than failing.
          retry: { errors: RetryPresets.lambdaTransient, attempts: 2 },
          // This list replaces the default catches for this step, so it also lists States.ALL.
          catchErrors: [
            { errors: ["PaymentDeclined"], next: "Declined" },
            { errors: ["States.ALL"], next: "Failed" },
          ],
          next: "Receipt",
        }),
        Step.task("Receipt", { invoke: Invoke.lambda(fn("ReceiptFn")), next: "end" }),
        Step.fail("Declined", { error: "PaymentDeclined", cause: "The card was declined." }),
        Step.fail("Failed", { error: "PaymentFailed", cause: "The payment could not be completed." }),
      ],
    });
  }
}
