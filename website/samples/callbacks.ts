import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step, TaskPattern } from "cdk-sfn-flow";

export class ApprovalStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = (name: string) =>
      new lambda.Function(this, name, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromAsset("lambda"),
      });

    new FlowWorkflow(this, "ApprovalFlow", {
      steps: [
        // The workflow pauses here until someone calls SendTaskSuccess with the task token.
        Step.task("Approval", {
          invoke: Invoke.lambda(fn("NotifyFn")),
          pattern: TaskPattern.CALLBACK,
          // Required for callbacks. Without it the execution can wait for up to a year.
          timeout: Duration.days(2),
          next: "Ship",
        }),
        Step.task("Ship", { invoke: Invoke.lambda(fn("ShipFn")), next: "end" }),
      ],
    });
  }
}
