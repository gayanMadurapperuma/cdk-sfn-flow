import { Stack, type StackProps } from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as sqs from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class OrdersStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const orders = new dynamodb.Table(this, "Orders", {
      partitionKey: { name: "orderId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });
    const shipments = new sqs.Queue(this, "Shipments");
    const limitParameter = this.formatArn({ service: "ssm", resource: "parameter", resourceName: "orders/limit" });

    new FlowWorkflow(this, "OrdersFlow", {
      steps: [
        // Reads one item. The result is in `$states.input.Item`.
        Step.task("Load", {
          invoke: Invoke.dynamoGet(orders, '{% { "Key": { "orderId": { "S": $states.input.orderId } } } %}'),
          next: "Queue",
        }),
        Step.task("Queue", {
          invoke: Invoke.sqs(shipments, "{% $string($states.input.Item) %}"),
          next: "ReadLimit",
        }),
        // Reads one parameter. The IAM permission is limited to this parameter.
        Step.task("ReadLimit", {
          invoke: Invoke.sdk({
            service: "ssm",
            action: "getParameter",
            iamResources: [limitParameter],
            paramsExpr: '{% { "Name": "orders/limit" } %}',
          }),
          next: "Publish",
        }),
        Step.task("Publish", {
          invoke: Invoke.eventBridge({
            source: "orders",
            detailType: "OrderReady",
            detailExpr: "{% $states.input %}",
          }),
          next: "end",
        }),
      ],
    });
  }
}
