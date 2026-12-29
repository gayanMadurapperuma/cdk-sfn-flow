import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, Step } from "cdk-sfn-flow";

export class OrderStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const validateFn = new lambda.Function(this, "ValidateFn", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "validate.handler",
      code: lambda.Code.fromAsset("lambda"),
    });

    new FlowWorkflow(this, "OrderFlow", {
      steps: [
        Step.task("Validate", { invoke: Invoke.lambda(validateFn) }),
        Step.succeed("Done"),
      ],
    });
  }
}
