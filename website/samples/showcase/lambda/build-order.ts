import { withPayload } from "cdk-sfn-flow-runtime";

/** The state input: the order, the customer and the limit read from SSM. */
interface Input {
  orderId: string;
  customerId: string;
  shippingCountry: string;
  items: { sku: string; quantity: number }[];
  /** Maximum units per order, from the SSM parameter. */
  limit: number;
  /** Number of order lines to generate. A large value makes the output bigger than 256 KB. */
  lineCount?: number;
}

/**
 * Builds the order lines. With a large `lineCount`, the output is larger than the Step Functions
 * limit. `withPayload` then stores `lines` in S3 and returns a reference. The fields that the
 * task lists in `keepInline` stay in the state, so the workflow can read them.
 */
export const handler = withPayload(async (order: Input) => {
  if (order.items.length === 0) {
    throw new Error("EmptyOrder");
  }
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
  if (units > order.limit) {
    throw new Error("OrderOverLimit");
  }
  const count = order.lineCount ?? order.items.length;
  const lines = Array.from({ length: count }, (_, i) => ({
    line: i + 1,
    sku: order.items[i % order.items.length].sku,
    note: `line ${i + 1} of order ${order.orderId}`.padEnd(80, "."),
  }));
  return {
    orderId: order.orderId,
    customerId: order.customerId,
    shippingCountry: order.shippingCountry,
    skus: [...new Set(order.items.map((item) => item.sku))],
    items: order.items,
    lines,
  };
});
