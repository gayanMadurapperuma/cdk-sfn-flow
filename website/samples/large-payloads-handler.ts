import { withPayload } from "cdk-sfn-flow-runtime";

interface Order {
  orderId: string;
  lines: { sku: string; quantity: number }[];
}

// The handler receives the resolved order, even when the previous step stored it in S3.
// The returned `lines` may be large, so the runtime stores them in S3 and returns a reference.
// `total` stays inline because the choice in the workflow reads it.
export const handler = withPayload(
  async (order: Order) => {
    const total = order.lines.reduce((sum, line) => sum + line.quantity * 12.5, 0);
    return { orderId: order.orderId, lines: order.lines, total };
  },
  { keepInline: ["total"] },
);
