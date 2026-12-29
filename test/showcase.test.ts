import { App, Stack } from "aws-cdk-lib";
import { Annotations, Match, Template } from "aws-cdk-lib/assertions";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { definition } from "./util";
import { brokenFlow } from "../website/samples/showcase/broken";
import {
  edges,
  nodes,
  pathEdgeIndexes,
  scenarios,
  toMermaid,
} from "../website/samples/showcase/diagram";
import { OrderFulfilmentStack } from "../website/samples/showcase/stack";

// The samples import the library by its package name. Point that name at the source.
jest.mock("cdk-sfn-flow", () => jest.requireActual("../src"), {
  virtual: true,
});

/* eslint-disable @typescript-eslint/no-explicit-any */

const env = { account: "111111111111", region: "us-east-1" };
const inline = () =>
  lambda.Code.fromInline("exports.handler = async (e) => e;");

/** The top-level states of the order flow, from the synthesised definition. */
function synthOrderFlow() {
  const stack = new OrderFulfilmentStack(new App(), "Order", {
    env,
    lambdaCode: inline(),
  });
  const template = Template.fromStack(stack);
  return { stack, template, asl: definition(template, "OrderFlow") };
}

/** Every state, including the nested branch, iterator and child states. */
function allStates(asl: any): [string, any][] {
  const found: [string, any][] = [];
  const visit = (states: Record<string, any>) => {
    for (const [name, state] of Object.entries(states)) {
      found.push([name, state]);
      if (state.Branches) state.Branches.forEach((b: any) => visit(b.States));
      if (state.ItemProcessor) visit(state.ItemProcessor.States);
    }
  };
  visit(asl.States);
  return found;
}

/** The transitions of the top-level states, as `From->To`. */
function transitions(asl: any): Set<string> {
  const found = new Set<string>([`Start->${asl.StartAt}`]);
  for (const [name, state] of Object.entries<any>(asl.States)) {
    const targets: string[] = [];
    if (state.Next) targets.push(state.Next);
    if (state.Default) targets.push(state.Default);
    for (const choice of state.Choices ?? []) targets.push(choice.Next);
    for (const catcher of state.Catch ?? []) targets.push(catcher.Next);
    for (const target of targets) found.add(`${name}->${target}`);
  }
  return found;
}

describe("order fulfilment showcase", () => {
  test("synthesises with no cdk-sfn-flow warnings", () => {
    const { stack, template } = synthOrderFlow();
    // One state machine for the order flow and one for the fraud check.
    template.resourceCountIs("AWS::StepFunctions::StateMachine", 2);
    const warnings = Annotations.fromStack(stack)
      .findWarning("*", Match.stringLikeRegexp("cdk-sfn-flow:"))
      .map((w) => String(w.entry.data));
    expect(warnings).toEqual([]);
  });

  test("the diagram nodes are exactly the top-level states", () => {
    const { asl } = synthOrderFlow();
    expect(asl.StartAt).toBe("Intake");
    const drawn = nodes.map((n) => n.id).filter((id) => id !== "Start");
    expect(new Set(Object.keys(asl.States))).toEqual(new Set(drawn));
  });

  test("the diagram draws every transition and nothing else", () => {
    const { asl } = synthOrderFlow();
    // Routes into FlowCaptureFailure come from the generated catch. The diagram draws one of them.
    const actual = [...transitions(asl)].filter(
      (t) => !t.endsWith("->FlowCaptureFailure"),
    );
    const drawn = edges
      .filter((e) => e.kind !== "generated")
      .map((e) => `${e.from}->${e.to}`);
    expect(new Set(actual)).toEqual(new Set(drawn));
  });

  test("the generated catch is drawn from one step, and every failable step has a catch", () => {
    const { asl } = synthOrderFlow();
    const failable = Object.entries<any>(asl.States).filter(([, s]) =>
      ["Task", "Parallel", "Map"].includes(s.Type),
    );
    for (const [name, state] of failable) {
      expect({ name, catches: (state.Catch ?? []).length > 0 }).toEqual({
        name,
        catches: true,
      });
    }
    // Enrich and Approval have their own catches, and so does the generated FlowNotifyFailure.
    // Every other failable step gets the generated catch.
    const ownCatch = new Set(["Enrich", "Approval", "FlowNotifyFailure"]);
    const generatedCatch = failable
      .filter(([, s]) =>
        s.Catch.some((c: any) => c.Next === "FlowCaptureFailure"),
      )
      .map(([name]) => name)
      .sort();
    expect(generatedCatch).toEqual(
      failable
        .map(([name]) => name)
        .filter((n) => !ownCatch.has(n))
        .sort(),
    );
    const drawn = edges.filter((e) => e.kind === "generated");
    expect(drawn.map((e) => e.from)).toEqual(["BuildOrder"]);
    expect(generatedCatch).toContain("BuildOrder");
  });

  test("the workflow uses every step type and the invoke targets it documents", () => {
    const { asl } = synthOrderFlow();
    const states = allStates(asl).map(([, s]) => s);
    const types = new Set(states.map((s) => s.Type));
    for (const type of [
      "Task",
      "Choice",
      "Wait",
      "Parallel",
      "Map",
      "Pass",
      "Succeed",
      "Fail",
    ]) {
      expect(types).toContain(type);
    }
    const resources = states
      .filter((s) => s.Resource)
      .map((s) => String(s.Resource));
    const expected = [
      "lambda:invoke",
      "lambda:invoke.waitForTaskToken",
      "dynamodb:getItem",
      "dynamodb:putItem",
      "dynamodb:updateItem",
      "dynamodb:deleteItem",
      "aws-sdk:dynamodb:query",
      "aws-sdk:ssm:getParameter",
      "sns:publish",
      "sqs:sendMessage.waitForTaskToken",
      "events:putEvents",
      "ecs:runTask.sync",
      "http:invoke",
      "states:startExecution.sync",
    ];
    for (const fragment of expected) {
      expect(resources.some((r) => r.includes(fragment))).toBe(true);
    }
    // One distributed map reads from S3 and writes its results there. The other is inline.
    const maps = states.filter((s) => s.Type === "Map");
    expect(maps.some((m) => m.ItemReader && m.ResultWriter)).toBe(true);
    expect(maps.some((m) => !m.ItemReader && m.ItemProcessor)).toBe(true);
  });

  test("every scenario is a real path through the diagram", () => {
    const { asl } = synthOrderFlow();
    const ids = new Set(nodes.map((n) => n.id));
    for (const scenario of scenarios) {
      // Throws if a step of the path is not an edge.
      expect(pathEdgeIndexes(scenario).length).toBeGreaterThan(0);
      for (const node of scenario.path) expect(ids.has(node)).toBe(true);
      for (const note of Object.keys(scenario.notes)) {
        expect(scenario.path).toContain(note);
      }
      const last = scenario.path[scenario.path.length - 1];
      const type = asl.States[last]?.Type;
      expect({
        scenario: scenario.id,
        last,
        ends: ["Succeed", "Fail"].includes(type),
      }).toEqual({
        scenario: scenario.id,
        last,
        ends: true,
      });
      const mermaid = toMermaid(scenario);
      const highlighted = mermaid
        .split("\n")
        .filter((l) => /^ {2}linkStyle \d+ stroke:#3b7dd8/.test(l));
      expect(highlighted.length).toBe(pathEdgeIndexes(scenario).length);
    }
  });

  test("the broken variant reports every mistake with its step path", () => {
    const stack = new Stack(new App(), "Demo", { env });
    let message = "";
    try {
      brokenFlow(
        stack,
        new lambda.Function(stack, "Fn", {
          runtime: lambda.Runtime.NODEJS_22_X,
          handler: "index.handler",
          code: inline(),
        }),
      );
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain(
      "FlowWorkflow 'Demo/Broken' has 3 configuration error(s):",
    );
    expect(message).toContain(
      "  - Validate: 'next' target 'Nowhere' does not exist",
    );
    expect(message).toContain(
      "  - Enrich > pricing > GetPrice: 'next' target 'Ship' is in a different scope (Ship); targets must be in the same step list",
    );
    expect(message).toContain(
      "  - Each: MapMode.INLINE cannot read items from S3; use MapMode.AUTO or MapMode.DISTRIBUTED",
    );
  });
});
