/*
 * The data behind the order fulfilment diagram on the docs page. The page renders it with Mermaid,
 * and the tests check it against the state machine that OrderFulfilmentStack synthesises. Node ids
 * are the state names of the top-level steps, plus `Start`.
 */

export type NodeKind = "step" | "fail" | "generated";
export type NodeShape = "rect" | "diamond" | "subroutine" | "stadium" | "circle";

export interface DiagramNode {
  readonly id: string;
  readonly label: string;
  readonly shape?: NodeShape;
  readonly kind?: NodeKind;
}

/**
 * `next`: a plain transition. `branch`: a choice branch, labelled with its condition.
 * `catch`: an error route declared by the workflow. `generated`: a catch the construct adds to
 * every top-level step that has no catch of its own (drawn for one step, see the page).
 */
export type EdgeKind = "next" | "branch" | "catch" | "generated";

export interface DiagramEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: EdgeKind;
  readonly label?: string;
}

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** The nodes the execution visits, in order, starting at `Start`. Each pair must be an edge. */
  readonly path: readonly string[];
  /** What happens at a node, shown when the scenario is selected. */
  readonly notes: Readonly<Record<string, string>>;
}

export const nodes: readonly DiagramNode[] = [
  { id: "Start", label: "start", shape: "circle" },
  { id: "Intake", label: "Intake<br/>Pass: set variables" },
  { id: "LoadCustomer", label: "LoadCustomer<br/>DynamoDB GetItem" },
  { id: "ReadLimit", label: "ReadLimit<br/>SDK: SSM GetParameter" },
  { id: "FraudCheck", label: "FraudCheck<br/>Subflow (child workflow)" },
  { id: "BuildOrder", label: "BuildOrder<br/>Lambda, claim check" },
  { id: "ReserveStock", label: "ReserveStock<br/>Inline map", shape: "subroutine" },
  { id: "Enrich", label: "Enrich<br/>Parallel, 3 branches", shape: "subroutine" },
  { id: "Route", label: "Route<br/>Choice", shape: "diamond" },
  { id: "Approval", label: "Approval<br/>Lambda callback, 2 days" },
  { id: "CoolOff", label: "CoolOff<br/>Wait 300 s", shape: "stadium" },
  { id: "Pay", label: "Pay<br/>Lambda, transient retry" },
  { id: "PaymentChoice", label: "PaymentChoice<br/>Choice", shape: "diamond" },
  { id: "WaitPayment", label: "WaitPayment<br/>Wait 60 s", shape: "stadium" },
  { id: "CheckPayment", label: "CheckPayment<br/>Lambda" },
  { id: "Release", label: "Release<br/>DynamoDB UpdateItem" },
  { id: "PaymentDeclined", label: "PaymentDeclined<br/>Fail", kind: "fail" },
  { id: "PrintLabels", label: "PrintLabels<br/>Distributed map, S3", shape: "subroutine" },
  { id: "Pack", label: "Pack<br/>ECS RunTask .sync" },
  { id: "Ship", label: "Ship<br/>EventBridge PutEvents" },
  { id: "Record", label: "Record<br/>DynamoDB PutItem" },
  { id: "ClearCart", label: "ClearCart<br/>DynamoDB DeleteItem" },
  { id: "Notify", label: "Notify<br/>SNS Publish" },
  { id: "Queue", label: "Queue<br/>SQS, task token" },
  { id: "Audit", label: "Audit<br/>Raw CDK state" },
  { id: "Done", label: "Done<br/>Succeed" },
  { id: "EnrichFailed", label: "EnrichFailed<br/>Fail", kind: "fail" },
  { id: "ApprovalExpired", label: "ApprovalExpired<br/>Fail", kind: "fail" },
  { id: "FlowCaptureFailure", label: "FlowCaptureFailure<br/>keeps the error", kind: "generated" },
  { id: "FlowNotifyFailure", label: "FlowNotifyFailure<br/>SNS Publish", kind: "generated" },
  { id: "FlowFailedAlertError", label: "FlowFailedAlertError<br/>Fail, original error", kind: "generated" },
  { id: "FlowFailed", label: "FlowFailed<br/>Fail", kind: "generated" },
];

export const edges: readonly DiagramEdge[] = [
  { from: "Start", to: "Intake", kind: "next" },
  { from: "Intake", to: "LoadCustomer", kind: "next" },
  { from: "LoadCustomer", to: "ReadLimit", kind: "next" },
  { from: "ReadLimit", to: "FraudCheck", kind: "next" },
  { from: "FraudCheck", to: "BuildOrder", kind: "next" },
  { from: "BuildOrder", to: "ReserveStock", kind: "next" },
  { from: "ReserveStock", to: "Enrich", kind: "next" },
  { from: "Enrich", to: "Route", kind: "next" },
  { from: "Enrich", to: "EnrichFailed", kind: "catch", label: "States.ALL" },
  { from: "Route", to: "Approval", kind: "branch", label: "total > 1000" },
  { from: "Route", to: "Pay", kind: "branch", label: "otherwise" },
  { from: "Approval", to: "CoolOff", kind: "next" },
  { from: "Approval", to: "ApprovalExpired", kind: "catch", label: "States.Timeout" },
  { from: "CoolOff", to: "Pay", kind: "next" },
  { from: "Pay", to: "PaymentChoice", kind: "next" },
  { from: "PaymentChoice", to: "PrintLabels", kind: "branch", label: "CAPTURED" },
  { from: "PaymentChoice", to: "Release", kind: "branch", label: "DECLINED" },
  { from: "PaymentChoice", to: "WaitPayment", kind: "branch", label: "otherwise" },
  { from: "WaitPayment", to: "CheckPayment", kind: "next" },
  { from: "CheckPayment", to: "PaymentChoice", kind: "next" },
  { from: "Release", to: "PaymentDeclined", kind: "next" },
  { from: "PrintLabels", to: "Pack", kind: "next" },
  { from: "Pack", to: "Ship", kind: "next" },
  { from: "Ship", to: "Record", kind: "next" },
  { from: "Record", to: "ClearCart", kind: "next" },
  { from: "ClearCart", to: "Notify", kind: "next" },
  { from: "Notify", to: "Queue", kind: "next" },
  { from: "Queue", to: "Audit", kind: "next" },
  { from: "Audit", to: "Done", kind: "next" },
  { from: "BuildOrder", to: "FlowCaptureFailure", kind: "generated", label: "any other error" },
  { from: "FlowCaptureFailure", to: "FlowNotifyFailure", kind: "next" },
  { from: "FlowNotifyFailure", to: "FlowFailed", kind: "next" },
  { from: "FlowNotifyFailure", to: "FlowFailedAlertError", kind: "catch", label: "alert fails" },
];

const STANDARD_PATH = [
  "Start", "Intake", "LoadCustomer", "ReadLimit", "FraudCheck", "BuildOrder", "ReserveStock",
  "Enrich", "Route", "Pay", "PaymentChoice", "WaitPayment", "CheckPayment", "PaymentChoice",
  "PrintLabels", "Pack", "Ship", "Record", "ClearCart", "Notify", "Queue", "Audit", "Done",
];

const APPROVAL_PATH = [
  "Start", "Intake", "LoadCustomer", "ReadLimit", "FraudCheck", "BuildOrder", "ReserveStock",
  "Enrich", "Route", "Approval", "CoolOff", "Pay", "PaymentChoice", "WaitPayment", "CheckPayment",
  "PaymentChoice", "PrintLabels", "Pack", "Ship", "Record", "ClearCart", "Notify", "Queue", "Audit",
  "Done",
];

export const scenarios: readonly Scenario[] = [
  {
    id: "standard",
    title: "Standard order",
    summary:
      "A small order under the approval limit. Payment settles after one poll, the labels print in batches, and the order is packed, shipped and recorded.",
    path: STANDARD_PATH,
    notes: {
      FraudCheck: "Runs the child workflow and waits for it. Its output is merged into the state.",
      ReadLimit: "Reads one SSM parameter. IAM allows ssm:GetParameter on that parameter only.",
      BuildOrder: "Builds the order lines. The fields in keepInline stay in the state. The rest may move to S3.",
      ReserveStock: "An inline map: one DynamoDB update per SKU, at most 5 at a time.",
      Enrich: "Three branches run at once: price (Lambda), stock (DynamoDB query) and carrier rate (HTTPS). A failure in any branch goes to EnrichFailed.",
      Route: "Totals over 1000 wait for approval. The others go straight to payment.",
      Pay: "Retries only Lambda's own transient errors, so a charge that may have happened is not retried.",
      PaymentChoice: "Branches on the payment status. PENDING goes round the wait-and-poll loop.",
      WaitPayment: "Waits 60 seconds between polls.",
      CheckPayment: "Polls the provider. The loop back to PaymentChoice is allowed because it contains a wait.",
      PrintLabels: "A distributed map: each batch runs as a child execution. Up to 5% of items may fail. Results go to S3.",
      Pack: "Runs an ECS task and waits for it to stop (.sync). The output is the input, so the order data is kept.",
      Record: "Writes the order. Steps that call a service keep their input as their output.",
      Queue: "Sends a message with a task token and waits up to 12 hours for a worker to return it.",
      Audit: "A hand-written CDK state, embedded with Step.raw.",
    },
  },
  {
    id: "large",
    title: "Large order (over 256 KB)",
    summary:
      "With lineCount set to 4000, BuildOrder returns about 480 KB. AUTO stores the lines in S3 and keeps only the fields in keepInline in the state. Reserve, pricing and routing still work without the lines.",
    path: STANDARD_PATH,
    notes: {
      BuildOrder: "The lines are stored in S3. The state holds a reference and the kept fields: orderId, customerId, skus and shippingCountry.",
      ReserveStock: "Reads skus, which are kept inline, so the map runs without loading the lines.",
      Enrich: "The pricing branch reads the lines from S3 through withPayload. GetPrice keeps total inline, so Route can read it.",
      Route: "Reads pricing.total, which stays inline, so no reference has to be resolved here.",
    },
  },
  {
    id: "approval",
    title: "Needs approval (total over 1000)",
    summary:
      "The total is over 1000, so the order waits for an approver. The callback task has a two-day timeout, then the order continues to payment.",
    path: APPROVAL_PATH,
    notes: {
      Route: "The approval branch is taken when pricing.total is over 1000.",
      Approval: "Sends the task token to the approval Lambda. An approver completes the task with SendTaskSuccess. The output is the input, so the order data is kept.",
      CoolOff: "A 300-second pause after approval.",
      Pay: "Payment starts only after approval, so an unapproved order is never charged.",
    },
  },
  {
    id: "approval-timeout",
    title: "Approval times out",
    summary:
      "Nobody approves within two days. The States.Timeout catch on the approval step ends the order, and payment never starts.",
    path: [...APPROVAL_PATH.slice(0, APPROVAL_PATH.indexOf("Approval") + 1), "ApprovalExpired"],
    notes: {
      Approval: "The timeout is caught by the step's own catch, so the generated catch does not run.",
      ApprovalExpired: "Ends the execution with the error ApprovalExpired. The card was never charged.",
    },
  },
  {
    id: "declined",
    title: "Card declined (compensation)",
    summary:
      "The order was approved, but the card was declined. The workflow marks the order DECLINED and fails with PaymentDeclined.",
    path: [
      "Start", "Intake", "LoadCustomer", "ReadLimit", "FraudCheck", "BuildOrder", "ReserveStock",
      "Enrich", "Route", "Approval", "CoolOff", "Pay", "PaymentChoice", "Release", "PaymentDeclined",
    ],
    notes: {
      Pay: "Returns DECLINED for amounts of 10,000 or more. The retry policy does not retry a declined charge.",
      PaymentChoice: "The DECLINED branch takes the compensation path.",
      Release: "Compensation: marks the order DECLINED. A real application would also release the stock that ReserveStock held.",
      PaymentDeclined: "Fails the execution with the error name PaymentDeclined.",
    },
  },
  {
    id: "enrich-failed",
    title: "A pricing, stock or carrier call fails",
    summary:
      "One branch of Enrich fails, so the parallel state fails. Its catch sends the execution to EnrichFailed before anything is charged.",
    path: [
      "Start", "Intake", "LoadCustomer", "ReadLimit", "FraudCheck", "BuildOrder", "ReserveStock",
      "Enrich", "EnrichFailed",
    ],
    notes: {
      Enrich: "The catch is on the parallel state, so a failure in any branch reaches it.",
      EnrichFailed: "Fails the execution. Payment has not started, so nothing is charged.",
    },
  },
  {
    id: "unexpected-error",
    title: "Unexpected error in BuildOrder",
    summary:
      "BuildOrder throws an error that no catch handles. The construct's generated catch keeps the error, publishes an alert, and fails the execution with the same error.",
    path: [
      "Start", "Intake", "LoadCustomer", "ReadLimit", "FraudCheck", "BuildOrder",
      "FlowCaptureFailure", "FlowNotifyFailure", "FlowFailed",
    ],
    notes: {
      BuildOrder: "BuildOrder has no catch of its own, so the generated catch applies. Every top-level step without its own catch has the same route. The diagram draws one of them.",
      FlowNotifyFailure: "Publishes the error to the alerts topic. The alarms on the state machine also fire. If the publish fails, FlowFailedAlertError fails with the original error.",
    },
  },
];

/** The index of each edge that the path takes, in the order the Mermaid source declares them. */
export function pathEdgeIndexes(scenario: Scenario): number[] {
  const indexes = new Set<number>();
  for (let i = 0; i + 1 < scenario.path.length; i++) {
    const from = scenario.path[i];
    const to = scenario.path[i + 1];
    const index = edges.findIndex((e) => e.from === from && e.to === to);
    if (index < 0) {
      throw new Error(`scenario '${scenario.id}' takes ${from} -> ${to}, which is not an edge`);
    }
    indexes.add(index);
  }
  return [...indexes].sort((a, b) => a - b);
}

/** Colour of the path. It is bright enough to show on the light and dark site themes. */
export const HIGHLIGHT = "#3b7dd8";

const OPEN: Record<NodeShape, [string, string]> = {
  rect: ["[", "]"],
  diamond: ["{", "}"],
  subroutine: ["[[", "]]"],
  stadium: ["([", "])"],
  circle: ["((", "))"],
};

function nodeLine(node: DiagramNode): string {
  const [open, close] = OPEN[node.shape ?? "rect"];
  const kindClass = node.kind === "fail" ? ":::fail" : node.kind === "generated" ? ":::generated" : "";
  return `${node.id}${open}"${node.label}"${close}${kindClass}`;
}

function edgeLine(edge: DiagramEdge): string {
  switch (edge.kind) {
    case "next":
      return `${edge.from} --> ${edge.to}`;
    case "branch":
      return `${edge.from} -- "${edge.label}" --> ${edge.to}`;
    case "catch":
    case "generated":
      return `${edge.from} -. "${edge.label}" .-> ${edge.to}`;
  }
}

/**
 * The Mermaid source. With a scenario, the path's edges and nodes are highlighted and the rest
 * are faded. The `linkStyle` indexes follow the order of `edges`.
 */
export function toMermaid(scenario?: Scenario): string {
  const lines = [
    "flowchart TD",
    "  classDef fail fill:#fbeeee,stroke:#b3261e,color:#5c1a14",
    "  classDef generated fill:#f3f4f6,stroke:#6b7280,stroke-dasharray:4 3",
    ...nodes.map((n) => `  ${nodeLine(n)}`),
    ...edges.map((e) => `  ${edgeLine(e)}`),
  ];
  if (scenario) {
    const onPath = new Set(scenario.path);
    lines.push("  linkStyle default stroke:#c4ccd6,stroke-width:1px");
    for (const index of pathEdgeIndexes(scenario)) {
      lines.push(`  linkStyle ${index} stroke:${HIGHLIGHT},stroke-width:3px`);
    }
    for (const node of nodes) {
      lines.push(
        onPath.has(node.id)
          ? `  style ${node.id} stroke:${HIGHLIGHT},stroke-width:3px`
          : `  style ${node.id} opacity:0.4`,
      );
    }
  }
  return lines.join("\n");
}
