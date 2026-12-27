import { Duration } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { allScopes, allSteps, dataPredecessors } from "./graph";
import { payloadEnvironment, PayloadStore } from "./payload";
import type { ValidationWarning } from "./validator";
import { TaskPattern } from "../invoke/task-pattern";
import { readsStateInput } from "../jsonata";
import type { ChoiceBuilder } from "../steps/choice";
import type { MapBuilder } from "../steps/map";
import type { ParallelBuilder } from "../steps/parallel";
import type { PassBuilder } from "../steps/pass";
import type { Step } from "../steps/step";
import { StepType } from "../steps/step-type";
import type { TaskBuilder } from "../steps/task";
import type { WaitBuilder } from "../steps/wait";
import type { DefaultsConfig } from "../types";

/** The Lambda function of a request-response Lambda task, whose output the runtime may offload. */
function offloadingLambda(step: Step): lambda.IFunction | undefined {
  if (step.type !== StepType.TASK) return undefined;
  const task = step._builder as TaskBuilder;
  return task.pattern === TaskPattern.REQUEST_RESPONSE
    ? task.props.invoke._target.lambdaFunction
    : undefined;
}

/** All Lambda functions referenced by the workflow (any pattern). */
function referencedLambdas(steps: Step[]): lambda.IFunction[] {
  const functions = new Set<lambda.IFunction>();
  for (const step of allSteps(steps)) {
    if (step.type === StepType.TASK) {
      const fn = (step._builder as TaskBuilder).props.invoke._target
        .lambdaFunction;
      if (fn) functions.add(fn);
    }
  }
  return [...functions];
}

/**
 * Grants every referenced Lambda read/write on `flow/<workflow-name>/*` and sets the
 * `FLOW_PAYLOAD_*` environment. Returns warnings for functions it cannot grant.
 */
export function wirePayloadInfrastructure(
  steps: Step[],
  store: PayloadStore,
): ValidationWarning[] {
  if (!store.offloads) return [];
  const warnings: ValidationWarning[] = [];
  const bucket = store.bucket();
  const env = payloadEnvironment(store);

  for (const fn of referencedLambdas(steps)) {
    iam.Grant.addToPrincipal({
      grantee: fn,
      actions: ["s3:GetObject", "s3:PutObject"],
      resourceArns: [store.objectsArn()],
    });
    bucket.encryptionKey?.grantEncryptDecrypt(fn);
    // Imported functions have no role in this app, so the grant cannot be added.
    if (fn.role === undefined) {
      warnings.push({
        rule: "PayloadGrantSkipped",
        message: `Lambda ${fn.node.path} has no role in this app; grant it s3:GetObject and s3:PutObject on ${store.prefix}/* of the payload bucket`,
      });
    }
    // Runtimes from 0.2 on read the settings from the envelope. The variables are still
    // set where possible for handlers that bundle cdk-sfn-flow-runtime 0.1.x.
    if (fn instanceof lambda.Function) {
      for (const [name, value] of Object.entries(env)) {
        fn.addEnvironment(name, value);
      }
    }
  }
  return warnings;
}

/** `$states.input.a.b` paths read by an expression, as segment lists. */
function inputPaths(expression: string): string[][] {
  return [
    ...expression.matchAll(/\$states\.input((?:\.[A-Za-z_$][\w$]*)+)/g),
  ].map((m) => m[1].slice(1).split("."));
}

/**
 * Fields known to stay inline in the output of a step: the `keepInline` of a Lambda task,
 * or of every Lambda task nested in a parallel/map.
 */
function keptFields(step: Step): Set<string> {
  const fields = new Set<string>();
  for (const s of [
    step,
    ...step._builder.children().flatMap((c) => allSteps(c.steps)),
  ]) {
    if (s.type === StepType.TASK) {
      ((s._builder as TaskBuilder).props.keepInline ?? []).forEach((f) =>
        fields.add(f),
      );
    }
  }
  return fields;
}

/** True when the step's output may contain S3 references. */
function mayBeOffloaded(step: Step): boolean {
  if (offloadingLambda(step)) return true;
  if (step.type === StepType.PARALLEL || step.type === StepType.MAP) {
    return step._builder
      .children()
      .some((c) =>
        allSteps(c.steps).some((s) => offloadingLambda(s) !== undefined),
      );
  }
  return false;
}

/** True for steps that pass their input through unchanged (spec: wait, pass and choice keep refs). */
function passesThrough(step: Step): boolean {
  switch (step.type) {
    case StepType.CHOICE:
      return (step._builder as ChoiceBuilder).props.output === undefined;
    case StepType.WAIT:
      return (step._builder as WaitBuilder).props.output === undefined;
    case StepType.PASS:
      return (step._builder as PassBuilder).props.output === undefined;
    default:
      return false;
  }
}

/**
 * Steps whose possibly offloaded output reaches `id`, looking through
 * pass-through steps (choice, wait, pass without output).
 */
function offloadingSources(
  id: string,
  preds: Map<string, Step[]>,
  seen = new Set<string>(),
): Step[] {
  const sources: Step[] = [];
  for (const pred of preds.get(id) ?? []) {
    if (seen.has(pred.id)) continue;
    seen.add(pred.id);
    if (mayBeOffloaded(pred)) {
      sources.push(pred);
    } else if (passesThrough(pred)) {
      sources.push(...offloadingSources(pred.id, preds, seen));
    }
  }
  return sources;
}

/** `keepInline` fields of a Lambda task, or none for other steps. */
function keepInlineOf(step: Step): string[] {
  return step.type === StepType.TASK
    ? [...((step._builder as TaskBuilder).props.keepInline ?? [])]
    : [];
}

/**
 * Paths of `step`'s output that stay inline, as dotted names: `score` for a Lambda task,
 * `pricing.total` for a branch of a parallel whose last step keeps `total`. Anything the
 * construct cannot place exactly (a parallel with its own output, a map) yields no paths.
 */
function keptPaths(step: Step): string[] {
  if (step.type === StepType.TASK) return keepInlineOf(step);
  if (step.type === StepType.PARALLEL) {
    const props = (step._builder as ParallelBuilder).props;
    if (props.output !== undefined) return [];
    return step._builder.children().flatMap((branch) => {
      const last = branch.steps[branch.steps.length - 1];
      return last ? keepInlineOf(last).map((f) => `${branch.name}.${f}`) : [];
    });
  }
  return [];
}

/** True when the dotted `kept` path covers a read of `path` (equal, or a parent). */
function covers(path: string[], kept: string[]): boolean {
  const text = path.join(".");
  return kept.some((k) => text === k || text.startsWith(`${k}.`));
}

/** The reads of one expression, as dotted paths: `warn` are not covered by any kept field, `info` only on some paths. */
interface Reads {
  readonly warn: string[];
  readonly info: string[];
  /** The expression reads the whole `$states.input` rather than fields of it. */
  readonly whole: boolean;
}

/**
 * Warnings for states that read data a previous Lambda may have offloaded to S3 (spec 5.5).
 *
 * A read is a warning when the field is not kept inline on any path (the same check as
 * before). A read that is covered only by a field kept on another branch, or on only some
 * of the paths that reach the state, is reported as info, so builds with `--strict` do not
 * start to fail.
 */
export function analyzePayload(
  steps: Step[],
  store: PayloadStore,
): ValidationWarning[] {
  if (!store.offloads) return [];
  const warnings: ValidationWarning[] = [];

  for (const scope of allScopes(steps)) {
    const preds = dataPredecessors(scope.steps);
    for (const step of scope.steps) {
      const offloaders = offloadingSources(step.id, preds);
      if (offloaders.length === 0) continue;
      const legacyKept = new Set(offloaders.flatMap((p) => [...keptFields(p)]));
      const keptByOffloader = offloaders.map((p) => keptPaths(p));
      const reads = (expression: string | undefined): Reads => {
        const result = { warn: [] as string[], info: [] as string[] };
        if (expression === undefined) return { ...result, whole: false };
        const paths = inputPaths(expression);
        for (const path of paths) {
          const text = path.join(".");
          if (!path.some((segment) => legacyKept.has(segment))) {
            result.warn.push(text);
          } else if (!keptByOffloader.every((kept) => covers(path, kept))) {
            result.info.push(text);
          }
        }
        return {
          warn: [...new Set(result.warn)],
          info: [...new Set(result.info)],
          whole: readsStateInput(expression) && paths.length === 0,
        };
      };
      const path = [...scope.path, step.id].join(" > ");
      const from = offloaders.map((p) => p.id).join(", ");
      const push = (
        rule: string,
        severity: "warning" | "info",
        message: string,
      ) => warnings.push({ rule, severity, message: `${path}: ${message}` });

      if (step.type === StepType.CHOICE) {
        const reading = (step._builder as ChoiceBuilder).props.branches.map(
          (b) => reads(b.when),
        );
        const warn = [...new Set(reading.flatMap((r) => r.warn))];
        const info = [...new Set(reading.flatMap((r) => r.info))].filter(
          (f) => !warn.includes(f),
        );
        if (warn.length > 0) {
          push(
            "ChoiceReadsOffloadedInput",
            "warning",
            `reads $states.input.${warn.join(", $states.input.")} after ${from}, whose output may be offloaded to S3; add the field to 'keepInline' on ${from}`,
          );
        }
        if (info.length > 0) {
          push(
            "ChoiceReadsOffloadedInput",
            "info",
            `reads $states.input.${info.join(", $states.input.")} after ${from}; the field is kept inline on only some paths to this state, so check 'keepInline' on ${from}`,
          );
        }
      } else if (
        step.type === StepType.TASK &&
        offloadingLambda(step) === undefined
      ) {
        const task = step._builder as TaskBuilder;
        const target = task.props.invoke._target;
        if (target.lambdaFunction) continue;
        const results = Object.values(target.expressions).map((e) => reads(e));
        if (results.some((r) => r.whole || r.warn.length > 0)) {
          push(
            "NonLambdaReadsOffloadedInput",
            "warning",
            `${target.name} cannot resolve S3 references but reads $states.input after ${from}; keep the fields inline with 'keepInline' or pass them via 'assign' variables`,
          );
        } else if (results.some((r) => r.info.length > 0)) {
          push(
            "NonLambdaReadsOffloadedInput",
            "info",
            `${target.name} reads $states.input after ${from}; the field is kept inline on only some paths to this state, so check 'keepInline' on ${from}`,
          );
        }
      } else if (step.type === StepType.MAP) {
        const map = step._builder as MapBuilder;
        const items = map.itemsExpression;
        if (!map.distributed && items !== undefined && readsStateInput(items)) {
          const r = reads(items);
          if (r.whole || r.warn.length > 0) {
            push(
              "InlineMapOverOffloadedItems",
              "warning",
              `iterates over $states.input after ${from}, whose output may be offloaded to S3; use MapItems.fromS3 or keep the array inline with 'keepInline'`,
            );
          } else if (r.info.length > 0) {
            push(
              "InlineMapOverOffloadedItems",
              "info",
              `iterates over $states.input after ${from}; the array is kept inline on only some paths to this state, so check 'keepInline' on ${from}`,
            );
          }
        }
      }
    }
  }
  return warnings;
}

/** What `retentionWarnings` needs to know about the workflow. */
export interface RetentionOptions {
  /** The workflow timeout. */
  readonly timeout?: Duration;
  readonly defaults: DefaultsConfig;
}

/**
 * Warnings for executions that can outlive their offloaded payloads: the generated
 * bucket deletes objects after `retentionDays`, and a reference that is resolved after
 * that fails with NoSuchKey.
 */
export function retentionWarnings(
  steps: Step[],
  store: PayloadStore,
  options: RetentionOptions,
): ValidationWarning[] {
  if (!store.offloads || !store.managesRetention) return [];
  const limit = store.retentionDays * 24 * 60 * 60;
  const warnings: ValidationWarning[] = [];
  const warn = (where: string, what: string, seconds: number) => {
    if (seconds > limit) {
      warnings.push({
        rule: "PayloadRetentionTooShort",
        message: `${where}: ${what} (${Duration.seconds(seconds).toHumanString()}) is longer than payload.retentionDays (${store.retentionDays}); offloaded payloads may expire before a later step reads them, so raise 'payload.retentionDays'`,
      });
    }
  };

  if (options.timeout) {
    warn("(workflow)", "'timeout'", options.timeout.toSeconds());
  }
  for (const scope of allScopes(steps)) {
    for (const step of scope.steps) {
      const path = [...scope.path, step.id].join(" > ");
      if (step.type === StepType.TASK) {
        const task = step._builder as TaskBuilder;
        const timeout = task.props.timeout ?? options.defaults.timeout;
        if (task.pattern === TaskPattern.CALLBACK && timeout) {
          warn(path, "the callback 'timeout'", timeout.toSeconds());
        }
      } else if (step.type === StepType.WAIT) {
        const seconds = (step._builder as WaitBuilder).props.seconds;
        if (seconds !== undefined) {
          warn(path, "the wait", seconds);
        }
      }
    }
  }
  return warnings;
}
