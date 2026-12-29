import { withPayload } from "cdk-sfn-flow-runtime";

/** Unit prices. A real service would read them from a price list. */
const UNIT_PRICE: Record<string, number> = { "SKU-1": 12.5, "SKU-2": 40 };

/**
 * Prices the order. It runs in a parallel branch. Its input may be an S3 reference
 * (the order lines), and `withPayload` resolves it before the handler runs.
 */
export const handler = withPayload(
  async (order: { orderId: string; items: { sku: string; quantity: number }[] }) => ({
    orderId: order.orderId,
    total: order.items.reduce((sum, item) => sum + item.quantity * (UNIT_PRICE[item.sku] ?? 0), 0),
  }),
);
