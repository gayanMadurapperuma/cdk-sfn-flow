# Example: order flow

A deployable CDK app for the README workflow, with real Lambda handlers that use
`cdk-sfn-flow-runtime`'s `withPayload`. `Validate` can produce more than 256 KB
(`{"lineCount": 4000}` gives about 480 KB), which `PayloadStrategy.AUTO` offloads to S3.

## Run against the local build

```bash
# at the repository root
npx projen build

cd examples/order-flow
npm run pack-local      # packs ../../ and ../../runtime into .local/
npm install
npm run synth
npm run deploy          # deploys to your default AWS account/region
```

After the packages are published, replace the `file:.local/...` dependencies with versions from npm.

Start an execution:

```bash
aws stepfunctions start-execution \
  --state-machine-arn <OrderFlow state machine ARN> \
  --input '{"orderId":"order-1","sku":"SKU-1","quantity":2,"lineCount":4000}'
```

Seed the stock table first, with an item whose `sku` is `SKU-1`.

## Approving a large order

Orders over 1000 wait for approval. The approval Lambda stores the task token in the approvals table,
not in the logs, because a token lets whoever holds it complete the task. An approver reads it
from the table and completes the task:

```bash
# Find the pending approval for an order (the table is encrypted; the token is only in the item)
aws dynamodb get-item --table-name <approvals table name> --key '{"orderId":{"S":"order-3"}}'

# Complete the task with the token from taskToken.S
aws stepfunctions send-task-success --task-token '<taskToken.S>' --task-output '{"approved":true}'
```

Limit who can read the approvals table: only the approvers' roles should have `dynamodb:GetItem` on it.
The item expires after two days, the same as the approval timeout.

## Integration test

`integ/integ.order-flow.ts` deploys the stack with `@aws-cdk/integ-tests-alpha`, seeds the table, starts
the execution above and waits for `SUCCEEDED`:

```bash
npm run integ           # deploys to your AWS account, then destroys the stack
```
