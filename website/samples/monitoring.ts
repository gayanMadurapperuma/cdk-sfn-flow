import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as sns from "aws-cdk-lib/aws-sns";
import { LogLevel } from "aws-cdk-lib/aws-stepfunctions";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class MonitoredStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });
    const alerts = new sns.Topic(this, "FlowAlerts");

    new FlowWorkflow(this, "OrderFlow", {
      // Logs errors only. Set `includeData: true` only when the data is not sensitive.
      logging: { level: LogLevel.ERROR, includeData: false },
      tracing: true,
      // Alarms on failed and timed-out executions. Failures are also published to `alerts`.
      alarms: { failed: true, timedOut: true, topic: alerts },
      steps: [
        Step.task("Validate", { invoke: Invoke.lambda(fn("ValidateFn")), next: "Ship" }),
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
