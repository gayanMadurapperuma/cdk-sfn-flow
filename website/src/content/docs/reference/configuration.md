---
title: Configuration reference
description: The props of FlowWorkflow, the fields every step shares, and the step and invoke types.
sidebar:
  order: 1
---

This page lists the options in one place. The [API reference](../api/constructs/) has the same options as generated
from the source, and the guides explain how to use them.

## `FlowWorkflow`

| Prop | Type | Default |
|---|---|---|
| `steps` | `Step[]` | required |
| `workflowType` | `WorkflowType.STANDARD \| EXPRESS` | `STANDARD` |
| `name` | `string` | generated |
| `timeout` | `Duration` | none |
| `payload` | `{ strategy, thresholdKb, retentionDays, bucket, restrictBuckets }` | `INLINE`, 200 KB, 7 days, created bucket |
| `defaults` | `{ retry, disableRetry, catchErrors, timeout }` | built-in retry |
| `logging` | `{ level, includeData, retention, removalPolicy, destination }` | `ERROR`, `false`, 30 days, `RETAIN` |
| `tracing` | `boolean` | `true` |
| `encryptionKey` | `kms.IKey` | AWS owned key |
| `alarms` | `{ failed, timedOut, throttled, topic, period }` | no alarms; when set: `true`, `true`, `false`, none, 5 min |

The workflow exposes `stateMachine`, `role`, `logGroup`, `alarms`, `payloadBucket`, `workflowName` and `workflowType`.

## Shared step fields

| Field | Applies to | Notes |
|---|---|---|
| `next` | all except `choice`, `succeed`, `fail` | step id, or `'end'` |
| `comment` | all | |
| `assign` | all except `fail` | `{ name: '{% expr %}' }` JSONata variables |
| `output` | all except `fail` | JSONata output |
| `retry`, `disableRetry`, `catchErrors` | `task`, `parallel`, `map`, `subflow` | merged over `defaults`; only tasks retry by default |

## Step types

| Factory | Specific props |
|---|---|
| `Step.task(id, …)` | `invoke`, `pattern` (`REQUEST_RESPONSE` · `SYNC` · `CALLBACK`), `input` (Lambda), `timeout`, `heartbeat`, `keepInline` (Lambda) |
| `Step.wait(id, …)` | exactly one of `seconds`, `secondsExpr`, `untilExpr` |
| `Step.choice(id, …)` | `branches: [{ when, next, output?, assign? }]`, `otherwise` |
| `Step.parallel(id, …)` | `branches: [{ name, steps }]` (at least 2); output is `{ <name>: result }` merged with `output` |
| `Step.map(id, …)` | `items` (`MapItems.fromExpr` · `MapItems.fromS3`), `steps`, `mode` (`AUTO` · `INLINE` · `DISTRIBUTED`), `concurrency`, `itemSelector`, `batch`, `toleratedFailurePercentage`, `toleratedFailureCount`, `childWorkflowType`, `results` (`MapResults.S3` · `MapResults.toS3({…})`) |
| `Step.pass(id, …)` | shared fields only |
| `Step.succeed(id, …)` | `output`, `comment` |
| `Step.fail(id, …)` | `error`, `cause` (literals or JSONata) |
| `Step.subflow(id, …)` | `workflow` (FlowWorkflow) or `stateMachine`, `waitForCompletion` (default `true`; output is the child output), `input`, `timeout` |
| `Step.raw(id, chainable)` | escape hatch for hand-written JSONata CDK states |

## Invokes

| Factory | Patterns | IAM |
|---|---|---|
| `Invoke.lambda(fn)` | request-response, callback | `lambda:InvokeFunction` |
| `Invoke.dynamoGet/Put/Update/Delete(table, paramsExpr)` | request-response | exactly `dynamodb:<Op>Item` on the table |
| `Invoke.dynamoQuery(table, paramsExpr)` | request-response | `dynamodb:Query` on the table and its indexes |
| `Invoke.sqs(queue, bodyExpr, opts?)` | request-response, callback | `sqs:SendMessage` (+ KMS) |
| `Invoke.sns(topic, messageExpr, opts?)` | request-response, callback | `sns:Publish` |
| `Invoke.eventBridge({ bus?, source, detailType, detailExpr })` | request-response, callback | `events:PutEvents` on the bus |
| `Invoke.ecsRunTask({ cluster, taskDefinition, … })` | request-response, sync | `ecs:RunTask`, `iam:PassRole` (+ sync permissions) |
| `Invoke.http(connection, url, method, opts?)` | request-response | connection secret, `states:InvokeHTTPEndpoint` (condition-scoped) |
| `Invoke.sdk({ service, action, iamResources, paramsExpr?, iamAction? })` | request-response | exactly `service:Action` on `iamResources` |

For callback tasks the task token is merged into the payload as `taskToken`. DynamoDB `paramsExpr` is merged with
`TableName`, which always is the table you passed.
