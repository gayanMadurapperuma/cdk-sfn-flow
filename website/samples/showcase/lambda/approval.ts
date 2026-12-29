/**
 * Requests a manual approval. The task token is a credential: whoever holds it can complete the
 * task. This handler does not log it. A real handler stores it somewhere only approvers can read
 * (see examples/order-flow/lambda/approval.ts).
 */
export const handler = async (event: {
  taskToken: string;
  pricing: { orderId: string; total: number };
}) => {
  console.log(
    JSON.stringify({
      message: "approval requested",
      orderId: event.pricing.orderId,
      total: event.pricing.total,
    }),
  );
  return { requested: true };
};
