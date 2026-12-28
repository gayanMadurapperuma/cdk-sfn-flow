import { fn, infosFor, synth, warningsFor } from "./util";
import { Invoke, PayloadStrategy, Step } from "../src";

/** A parallel of two branches whose Lambda task keeps `total` inline, and a choice on the result. */
function parallelThenChoice(keep: string[] | undefined, read: string) {
  return synth((s) => ({
    payload: { strategy: PayloadStrategy.S3 },
    steps: [
      Step.parallel("Enrich", {
        branches: [
          {
            name: "pricing",
            steps: [
              Step.task("GetPrice", {
                invoke: Invoke.lambda(fn(s, "Price")),
                keepInline: keep,
              }),
            ],
          },
          { name: "stock", steps: [Step.pass("GetStock")] },
        ],
      }),
      Step.choice("Route", {
        branches: [{ when: `{% ${read} > 1 %}`, next: "Done" }],
        otherwise: "Done",
      }),
      Step.succeed("Done"),
    ],
  })).stack;
}

describe("keepInline analysis", () => {
  test("a field kept on one branch does not cover a read of another branch", () => {
    // The old check matched `total` anywhere in the path, so this read was silently accepted.
    const stack = parallelThenChoice(["total"], "$states.input.stock.total");
    expect(warningsFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
    expect(infosFor(stack, "ChoiceReadsOffloadedInput")).toEqual([
      expect.stringContaining("reads $states.input.stock.total after Enrich"),
    ]);
  });

  test("a read of a kept branch field is covered", () => {
    const stack = parallelThenChoice(["total"], "$states.input.pricing.total");
    expect(warningsFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
    expect(infosFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
  });

  test("a field name that appears deeper in a path does not cover the read", () => {
    const { stack } = synth((s) => ({
      payload: { strategy: PayloadStrategy.S3 },
      steps: [
        Step.task("Score", {
          invoke: Invoke.lambda(fn(s, "Fn")),
          keepInline: ["total"],
        }),
        Step.choice("Route", {
          branches: [
            { when: "{% $states.input.order.total > 1 %}", next: "Done" },
          ],
          otherwise: "Done",
        }),
        Step.succeed("Done"),
      ],
    }));
    expect(warningsFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
    expect(infosFor(stack, "ChoiceReadsOffloadedInput")).toEqual([
      expect.stringContaining("reads $states.input.order.total after Score"),
    ]);
  });

  test("a read of a field kept at the top level is covered by its parent", () => {
    const { stack } = synth((s) => ({
      payload: { strategy: PayloadStrategy.S3 },
      steps: [
        Step.task("Score", {
          invoke: Invoke.lambda(fn(s, "Fn")),
          keepInline: ["order"],
        }),
        Step.choice("Route", {
          branches: [
            { when: "{% $states.input.order.total > 1 %}", next: "Done" },
          ],
          otherwise: "Done",
        }),
        Step.succeed("Done"),
      ],
    }));
    expect(warningsFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
    expect(infosFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
  });

  test("a read nothing keeps inline is still a warning", () => {
    const stack = parallelThenChoice(undefined, "$states.input.pricing.total");
    expect(warningsFor(stack, "ChoiceReadsOffloadedInput")).toEqual([
      expect.stringContaining("reads $states.input.pricing.total after Enrich"),
    ]);
    expect(infosFor(stack, "ChoiceReadsOffloadedInput")).toEqual([]);
  });
});
