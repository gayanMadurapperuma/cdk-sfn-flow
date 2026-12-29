import { Duration, SecretValue, Stack, type StackProps } from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as events from "aws-cdk-lib/aws-events";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sns from "aws-cdk-lib/aws-sns";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import type { Construct } from "constructs";
import {
  FlowWorkflow,
  Invoke,
  MapItems,
  MapMode,
  MapResults,
  PayloadStrategy,
  RetryPresets,
  Step,
  TaskPattern,
} from "cdk-sfn-flow";

export interface OrderFulfilmentStackProps extends StackProps {
  /** Code for the handlers in `lambda/`. Defaults to that folder. */
  readonly lambdaCode?: lambda.Code;
}

/**
 * An order fulfilment workflow that uses every step type and most invoke targets, and shows the
 * problems the construct handles: IAM, retries, catches, large payloads, map modes and alarms.
 */
export class OrderFulfilmentStack extends Stack {
  public readonly flow: FlowWorkflow;

  constructor(scope: Construct, id: string, props: OrderFulfilmentStackProps = {}) {
    super(scope, id, props);

    const code = props.lambdaCode ?? lambda.Code.fromAsset("lambda");
    const fn = (name: string, handler: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: `${handler}.handler`,
        code,
        memorySize: 256,
        timeout: Duration.seconds(30),
      });

    // Data
    const customers = new dynamodb.Table(this, "Customers", {
      partitionKey: { name: "customerId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });
    const stock = new dynamodb.Table(this, "Stock", {
      partitionKey: { name: "sku", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });
    const carts = new dynamodb.Table(this, "Carts", {
      partitionKey: { name: "customerId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });
    const orders = new dynamodb.Table(this, "Orders", {
      partitionKey: { name: "orderId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    });

    // Messaging, storage and external services
    const orderEvents = new sns.Topic(this, "OrderEvents");
    const alerts = new sns.Topic(this, "Alerts");
    const warehouse = new sqs.Queue(this, "Warehouse");
    const labels = new s3.Bucket(this, "Labels", {
      enforceSSL: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
    });
    const carrier = new events.Connection(this, "Carrier", {
      authorization: events.Authorization.apiKey(
        "x-api-key",
        SecretValue.secretsManager("carrier/api-key"),
      ),
    });
    const limitParameter = this.formatArn({
      service: "ssm",
      resource: "parameter",
      resourceName: "orders/limit",
    });

    // Packing runs as an ECS task that the workflow waits for.
    const vpc = new ec2.Vpc(this, "Vpc", { maxAzs: 2 });
    const cluster = new ecs.Cluster(this, "Packing", { vpc });
    const packTask = new ecs.FargateTaskDefinition(this, "PackTask", {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    packTask.addContainer("pack", {
      image: ecs.ContainerImage.fromRegistry("public.ecr.aws/amazonlinux/amazonlinux:2023"),
    });

    // A reusable child workflow, run as a subflow.
    const fraudCheck = new FlowWorkflow(this, "FraudCheck", {
      steps: [Step.task("Score", { invoke: Invoke.lambda(fn("ScoreFn", "score")) })],
    });

    // The audit state is hand-written CDK. Step.raw embeds it.
    const audit = sfn.Pass.jsonata(this, "Audit", {
      outputs: '{% $merge([$states.input, { "audited": true }]) %}',
    });

    this.flow = new FlowWorkflow(this, "OrderFlow", {
      timeout: Duration.days(3),
      payload: {
        strategy: PayloadStrategy.AUTO,
        thresholdKb: 200,
        retentionDays: 7,
      },
      defaults: {
        retry: { attempts: 3, backoffRate: 2 },
        timeout: Duration.minutes(2),
      },
      logging: { level: sfn.LogLevel.ERROR, includeData: false },
      alarms: { failed: true, timedOut: true, topic: alerts },
      steps: [
        // Variables for later steps. JSONata variables are visible in every state after this one.
        Step.pass("Intake", {
          assign: {
            orderId: "{% $states.input.orderId %}",
            customerId: "{% $states.input.customerId %}",
          },
        }),
        Step.task("LoadCustomer", {
          invoke: Invoke.dynamoGet(
            customers,
            '{% { "Key": { "customerId": { "S": $customerId } } } %}',
          ),
          output: '{% { "customerId": $customerId, "tier": $states.result.Item.tier.S } %}',
        }),
        Step.task("ReadLimit", {
          invoke: Invoke.sdk({
            service: "ssm",
            action: "getParameter",
            iamResources: [limitParameter],
            paramsExpr: '{% { "Name": "orders/limit" } %}',
          }),
          output: '{% $merge([$states.input, { "limit": $number($states.result.Parameter.Value) }]) %}',
        }),
        Step.subflow("FraudCheck", {
          workflow: fraudCheck,
          output: '{% $merge([$states.input, { "fraud": $states.result.Output }]) %}',
        }),
        // The output can be large, so the construct may store it in S3. The keepInline
        // fields stay in the state for the steps that read them.
        Step.task("BuildOrder", {
          invoke: Invoke.lambda(fn("BuildOrderFn", "build-order")),
          // The parallel branches read skus and shippingCountry from the state. The validator does not
          // check reads inside parallel branches, so these fields are kept inline by hand.
          keepInline: ["orderId", "customerId", "skus", "shippingCountry"],
        }),
        // An inline map over a list that is kept inline. `output` keeps the input, so the
        // order data reaches the steps after the map.
        Step.map("ReserveStock", {
          items: MapItems.fromExpr("{% $states.input.skus %}"),
          mode: MapMode.INLINE,
          concurrency: 5,
          steps: [
            Step.task("ReserveSku", {
              invoke: Invoke.dynamoUpdate(
                stock,
                '{% { "Key": { "sku": { "S": $states.input } }, "UpdateExpression": "ADD reserved :one", "ExpressionAttributeValues": { ":one": { "N": "1" } } } %}',
              ),
            }),
          ],
          output: "{% $states.input %}",
        }),
        Step.parallel("Enrich", {
          branches: [
            {
              name: "pricing",
              steps: [
                Step.task("GetPrice", {
                  invoke: Invoke.lambda(fn("PriceFn", "price")),
                  keepInline: ["orderId", "total"],
                }),
              ],
            },
            {
              name: "stock",
              steps: [
                Step.task("QueryStock", {
                  invoke: Invoke.dynamoQuery(
                    stock,
                    '{% { "KeyConditionExpression": "sku = :sku", "ExpressionAttributeValues": { ":sku": { "S": $states.input.skus[0] } } } %}',
                  ),
                }),
              ],
            },
            {
              name: "shipping",
              steps: [
                Step.task("CarrierRate", {
                  invoke: Invoke.http(
                    carrier,
                    "https://api.carrier.example.com/v1/rates",
                    "POST",
                    { body: '{% $string({ "country": $states.input.shippingCountry }) %}' },
                  ),
                }),
              ],
            },
          ],
          catchErrors: [{ errors: ["States.ALL"], next: "EnrichFailed" }],
        }),
        Step.choice("Route", {
          branches: [{ when: "{% $states.input.pricing.total > 1000 %}", next: "Approval" }],
          otherwise: "Pay",
        }),
        Step.task("Approval", {
          invoke: Invoke.lambda(fn("ApprovalFn", "approval")),
          pattern: TaskPattern.CALLBACK,
          timeout: Duration.days(2),
          output: "{% $states.input %}",
          catchErrors: [{ errors: ["States.Timeout"], next: "ApprovalExpired" }],
          next: "CoolOff",
        }),
        Step.wait("CoolOff", { seconds: 300, next: "Pay" }),
        // Retrying a charge can charge twice. Only Lambda's own transient errors are retried.
        Step.task("Pay", {
          invoke: Invoke.lambda(fn("PayFn", "pay")),
          retry: { errors: RetryPresets.lambdaTransient, attempts: 2 },
          keepInline: ["orderId", "paymentId", "status"],
        }),
        Step.choice("PaymentChoice", {
          branches: [
            { when: "{% $states.input.status = 'CAPTURED' %}", next: "PrintLabels" },
            { when: "{% $states.input.status = 'DECLINED' %}", next: "Release" },
          ],
          otherwise: "WaitPayment",
        }),
        Step.wait("WaitPayment", { seconds: 60, next: "CheckPayment" }),
        Step.task("CheckPayment", {
          invoke: Invoke.lambda(fn("CheckPaymentFn", "check-payment")),
          keepInline: ["orderId", "paymentId", "status"],
          next: "PaymentChoice",
        }),
        // Compensation: the card was declined, so the order is marked as declined.
        Step.task("Release", {
          invoke: Invoke.dynamoUpdate(
            orders,
            '{% { "Key": { "orderId": { "S": $states.input.orderId } }, "UpdateExpression": "SET #s = :s", "ExpressionAttributeNames": { "#s": "status" }, "ExpressionAttributeValues": { ":s": { "S": "DECLINED" } } } %}',
          ),
          next: "PaymentDeclined",
        }),
        Step.fail("PaymentDeclined", {
          error: "PaymentDeclined",
          cause: "The payment provider declined the charge.",
        }),
        // A Distributed Map reads one item per label file from S3 and runs them in child executions.
        Step.map("PrintLabels", {
          items: MapItems.fromS3({ bucket: labels, prefix: "labels/" }),
          mode: MapMode.DISTRIBUTED,
          concurrency: 20,
          batch: { maxItems: 100 },
          toleratedFailurePercentage: 5,
          steps: [Step.task("PrintLabel", { invoke: Invoke.lambda(fn("LabelFn", "label")) })],
          results: MapResults.toS3({ bucket: labels, prefix: "label-results/" }),
          output: "{% $states.input %}",
        }),
        Step.task("Pack", {
          invoke: Invoke.ecsRunTask({ cluster, taskDefinition: packTask }),
          pattern: TaskPattern.SYNC,
          timeout: Duration.minutes(30),
          output: "{% $states.input %}",
        }),
        Step.task("Ship", {
          invoke: Invoke.eventBridge({
            source: "orders",
            detailType: "OrderShipped",
            detailExpr: '{% { "orderId": $states.input.orderId } %}',
          }),
          output: "{% $states.input %}",
        }),
        Step.task("Record", {
          invoke: Invoke.dynamoPut(
            orders,
            '{% { "Item": { "orderId": { "S": $states.input.orderId }, "paymentId": { "S": $states.input.paymentId }, "status": { "S": "FULFILLED" } } } %}',
          ),
          output: "{% $states.input %}",
        }),
        Step.task("ClearCart", {
          invoke: Invoke.dynamoDelete(
            carts,
            '{% { "Key": { "customerId": { "S": $customerId } } } %}',
          ),
          output: "{% $states.input %}",
        }),
        Step.task("Notify", {
          invoke: Invoke.sns(
            orderEvents,
            '{% $string({ "orderId": $states.input.orderId, "status": "FULFILLED" }) %}',
            { subject: "Order fulfilled" },
          ),
          output: "{% $states.input %}",
        }),
        // Waits for a warehouse worker to return the task token. The timeout stops the wait.
        Step.task("Queue", {
          invoke: Invoke.sqs(warehouse, '{% { "orderId": $states.input.orderId } %}'),
          pattern: TaskPattern.CALLBACK,
          timeout: Duration.hours(12),
          output: "{% $states.input %}",
        }),
        Step.raw("Audit", audit, { next: "Done" }),
        Step.succeed("Done"),
        Step.fail("EnrichFailed", {
          error: "EnrichFailed",
          cause: "A pricing, stock or carrier call failed.",
        }),
        Step.fail("ApprovalExpired", {
          error: "ApprovalExpired",
          cause: "No approver answered within two days.",
        }),
      ],
    });
  }
}
