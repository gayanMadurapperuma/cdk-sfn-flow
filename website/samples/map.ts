import { Stack, type StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";
import { FlowWorkflow, Invoke, MapItems, MapMode, MapResults, Step } from "cdk-sfn-flow";

export class LinesStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const checkFn = new lambda.Function(this, "CheckFn", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "check.handler",
      code: lambda.Code.fromAsset("lambda"),
    });
    const imports = new s3.Bucket(this, "Imports", {
      enforceSSL: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    });

    new FlowWorkflow(this, "LinesFlow", {
      steps: [
        // Inline map: the iterations run inside this execution, up to `concurrency` at a time.
        // Suitable for lists of a few thousand items at most.
        Step.map("CheckLines", {
          items: MapItems.fromExpr("{% $states.input.lines %}"),
          mode: MapMode.INLINE,
          concurrency: 10,
          steps: [Step.task("CheckLine", { invoke: Invoke.lambda(checkFn) })],
          next: "ImportRows",
        }),
        // Distributed map: reads the items from S3 and runs each one in a child execution.
        // Suitable for very large inputs. Failures can be tolerated up to a percentage.
        Step.map("ImportRows", {
          items: MapItems.fromS3({ bucket: imports, prefix: "imports/" }),
          mode: MapMode.DISTRIBUTED,
          concurrency: 20,
          toleratedFailurePercentage: 5,
          steps: [Step.task("ImportRow", { invoke: Invoke.lambda(checkFn) })],
          results: MapResults.toS3({ bucket: imports, prefix: "results/" }),
          next: "end",
        }),
      ],
    });
  }
}
