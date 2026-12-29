# cdk-sfn-flow

[![build](https://github.com/gayanMadurapperuma/cdk-sfn-flow/actions/workflows/build.yml/badge.svg)](https://github.com/gayanMadurapperuma/cdk-sfn-flow/actions/workflows/build.yml)
[![npm](https://img.shields.io/npm/v/cdk-sfn-flow)](https://www.npmjs.com/package/cdk-sfn-flow)
[![downloads](https://img.shields.io/npm/dm/cdk-sfn-flow)](https://www.npmjs.com/package/cdk-sfn-flow)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**Describe behaviour, not states.** `cdk-sfn-flow` is an AWS CDK construct for Step Functions. You describe what each
step does in a small, typed config. It generates the state machine, its IAM role, the retries and catches, and, when
you turn it on, the handling of payloads larger than the 256 KB limit.

[Documentation](https://gayanmadurapperuma.github.io/cdk-sfn-flow/) ·
[Interactive demo](https://gayanmadurapperuma.github.io/cdk-sfn-flow/examples/order-fulfilment/) ·
[API reference](https://gayanmadurapperuma.github.io/cdk-sfn-flow/reference/api/constructs/) ·
[Examples](https://github.com/gayanMadurapperuma/cdk-sfn-flow/tree/main/examples/order-flow)

## Why use it

The same order workflow is **116 lines** in plain CDK and **64 lines** with `FlowWorkflow`. The 64 lines also get
validation, payload warnings, scoped grants and a generated global catch. The
[full comparison](https://github.com/gayanMadurapperuma/cdk-sfn-flow/blob/main/docs/plain-cdk-comparison.md) shows both.

- **Behaviour, not states.** Steps run in the order you list them. `next` jumps to another step, and `choice` can loop.
- **Least-privilege IAM.** Each task is granted only the action it calls, on the resources you pass.
- **Retries on by default.** Failed tasks are retried with a built-in policy. Set retries, catches and timeouts once for
  the whole workflow, and override them for any step.
- **Large payloads.** Data over the 256 KB limit can go to S3 and come back as a reference. A small runtime helper
  resolves it inside your Lambda handlers.
- **Inline or distributed Map.** Choose the mode per map, with S3 item readers and result writers.
- **Errors at synth, not in production.** Configuration problems fail `cdk synth` with the step path, such as
  `Enrich > pricing > GetPrice`.
- **Observable.** Error logs and X-Ray tracing are on by default. CloudWatch alarms are one prop away.
- **TypeScript and Python**, from one construct library.

## Install

```bash
npm install cdk-sfn-flow                 # TypeScript / JavaScript
pip install cdk-sfn-flow                 # Python
npm install cdk-sfn-flow-runtime         # Lambda handlers (only for PayloadStrategy.S3 / AUTO)
```

`aws-cdk-lib` (v2.273.0 or later) and `constructs` (v10) are peer dependencies.

## Quick start

```ts
import { Duration } from 'aws-cdk-lib';
import { FlowWorkflow, Invoke, PayloadStrategy, Step, TaskPattern } from 'cdk-sfn-flow';

new FlowWorkflow(this, 'OrderFlow', {
  payload: { strategy: PayloadStrategy.AUTO },
  defaults: { retry: { attempts: 3, backoffRate: 2 }, timeout: Duration.minutes(2) },
  alarms: { failed: true, topic: alertTopic },
  steps: [
    Step.task('Validate', { invoke: Invoke.lambda(validateFn), keepInline: ['sku'] }),
    Step.parallel('Enrich', {
      branches: [
        { name: 'pricing', steps: [Step.task('GetPrice', { invoke: Invoke.lambda(priceFn), keepInline: ['total'] })] },
        { name: 'stock', steps: [Step.task('GetStock', { invoke: Invoke.dynamoGet(stockTable,
            '{% { "Key": { "sku": { "S": $states.input.sku } } } %}') })] },
      ],
      catchErrors: [{ errors: ['States.ALL'], next: 'Failed' }],
    }),
    Step.choice('Route', {
      branches: [{ when: '{% $states.input.pricing.total > 1000 %}', next: 'Approval' }],
      otherwise: 'Ship',
    }),
    Step.task('Approval', { invoke: Invoke.lambda(notifyFn), pattern: TaskPattern.CALLBACK,
      timeout: Duration.days(2), next: 'CoolOff' }),
    Step.wait('CoolOff', { seconds: 300 }),
    Step.task('Ship', { invoke: Invoke.eventBridge({ source: 'orders', detailType: 'OrderReady',
      detailExpr: '{% $states.input %}' }), next: 'end' }),
    Step.fail('Failed', { error: 'OrderFailed' }),
  ],
});
```

This example is synthesised and snapshot-tested in `test/readme-example.test.ts`. It produces a single warning:
`Ship` sends the whole input, which may contain S3 references, to EventBridge (see
[large payloads](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/large-payloads/)).
[`examples/order-flow`](https://github.com/gayanMadurapperuma/cdk-sfn-flow/tree/main/examples/order-flow) shows the fix,
which sends only fields that are kept inline.

Python:

```python
from cdk_sfn_flow import FlowWorkflow, Invoke, PayloadStrategy, Step, PayloadConfig

FlowWorkflow(self, "OrderFlow",
    payload=PayloadConfig(strategy=PayloadStrategy.AUTO),
    steps=[
        Step.task("Validate", invoke=Invoke.lambda_(validate_fn)),
        Step.succeed("Done"),
    ],
)
```

## What it builds

![The quick start's workflow: validate, parallel enrichment, an approval branch, shipping and failure notification](https://raw.githubusercontent.com/gayanMadurapperuma/cdk-sfn-flow/main/docs/images/order-flow.png)

The [interactive demo](https://gayanmadurapperuma.github.io/cdk-sfn-flow/examples/order-fulfilment/) walks through a
larger order workflow, with a diagram for each path an order can take.

## Comparison

| | Plain CDK | `@matthewbonig/state-machine` | ASL `DefinitionBody.fromFile` | **cdk-sfn-flow** |
|---|---|---|---|---|
| Authoring model | state by state | ASL JSON/YAML + overrides | ASL JSON | behaviour config |
| Typed (TS / Python) | yes | partly | no | yes |
| Automatic IAM | yes | manual | manual | yes, least privilege |
| Retry/catch defaults | manual | manual | manual | yes |
| Large payloads (S3 claim check) | manual | manual | manual | **built in** |
| Inline vs. Distributed Map choice | manual | manual | manual | **automatic** |
| Synth-time flow validation | CDK graph checks | no | no | **yes, with step paths** |
| Alarms and logging | manual | manual | manual | yes |
| Escape hatch | — | — | — | `Step.raw` |

## Learn more

- [Install](https://gayanmadurapperuma.github.io/cdk-sfn-flow/getting-started/install/) and
  [quick start](https://gayanmadurapperuma.github.io/cdk-sfn-flow/getting-started/quick-start/)
- Guides: [steps](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/steps/),
  [tasks and integrations](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/integrations/),
  [parallel](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/parallel/),
  [map](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/map/),
  [callbacks and approvals](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/callbacks/),
  [errors and retries](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/errors-and-retries/),
  [large payloads](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/large-payloads/) and
  [monitoring](https://gayanmadurapperuma.github.io/cdk-sfn-flow/guides/monitoring/)
- Reference: [configuration](https://gayanmadurapperuma.github.io/cdk-sfn-flow/reference/configuration/),
  [validation rules](https://gayanmadurapperuma.github.io/cdk-sfn-flow/reference/validation/) and
  [security and IAM](https://gayanmadurapperuma.github.io/cdk-sfn-flow/operations/security/)

## Roadmap

- YAML/JSON config loader
- Python port of `cdk-sfn-flow-runtime`
- More invoke targets (Glue, Batch, Bedrock, CodeBuild)
- `middy-store` reference adapter
- Optional association of subflow executions with the parent (`AWS_STEP_FUNCTIONS_STARTED_BY_EXECUTION_ID`)

JSONPath, Activities and Step Functions Local are not planned.

## Contributing

See [CONTRIBUTING.md](https://github.com/gayanMadurapperuma/cdk-sfn-flow/blob/main/CONTRIBUTING.md). `npx projen build`
compiles with jsii (TypeScript and Python), lints, tests the library and the runtime, synthesises the example and audits
dependencies. Security reports are covered in
[SECURITY.md](https://github.com/gayanMadurapperuma/cdk-sfn-flow/blob/main/SECURITY.md).

## License

Apache-2.0
