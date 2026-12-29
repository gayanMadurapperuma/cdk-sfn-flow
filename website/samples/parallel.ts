import { Stack, type StackProps } from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class EnrichStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });
    const stock = new dynamodb.Table(this, "Stock", {
      partitionKey: { name: "sku", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });

    new FlowWorkflow(this, "EnrichFlow", {
      steps: [
        Step.parallel("Enrich", {
          branches: [
            { name: "pricing", steps: [Step.task("GetPrice", { invoke: Invoke.lambda(fn("PriceFn")) })] },
            {
              name: "stock",
              steps: [
                Step.task("GetStock", {
                  invoke: Invoke.dynamoGet(stock, '{% { "Key": { "sku": { "S": $states.input.sku } } } %}'),
                }),
              ],
            },
          ],
          // If any branch fails, the parallel state fails and this catch takes over.
          catchErrors: [{ errors: ["States.ALL"], next: "Unavailable" }],
          next: "Decide",
        }),
        // The output has one key per branch: `pricing` and `stock`.
        Step.choice("Decide", {
          branches: [{ when: "{% $states.input.pricing.total > 1000 %}", next: "Review" }],
          otherwise: "Ship",
        }),
        Step.task("Review", { invoke: Invoke.lambda(fn("ReviewFn")), next: "Ship" }),
        Step.fail("Unavailable", { error: "EnrichmentFailed", cause: "A pricing or stock lookup failed." }),
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
