---
title: Install
description: Install cdk-sfn-flow and the runtime for your Lambda handlers.
---

Install the construct in your CDK app, and the runtime in the project that contains your Lambda handlers.

```bash
npm install cdk-sfn-flow cdk-sfn-flow-runtime
```

## Requirements

- Node.js 20 or later
- `aws-cdk-lib` 2.273.0 or later, and `constructs` 10.8.1 or later. The construct declares them as peer dependencies, so your app provides them.
- `cdk-sfn-flow-runtime` is bundled into each Lambda function. Your Lambda handlers import it, and the `@aws-sdk/client-s3` peer dependency is used only when a payload is offloaded.

## Versions

Both packages follow [semantic versioning](https://semver.org/). Releases are not breaking: a new minor version adds
options, and existing workflows keep their behaviour. The runtime is upgraded separately, and an older runtime keeps
working with a newer construct. The [changelog](https://github.com/gayanMadurapperuma/cdk-sfn-flow/releases) lists
every release.

## Next

Build a first workflow in the [quick start](../quick-start/).
