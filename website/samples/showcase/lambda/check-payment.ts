/** Polls the provider. In this demo the charge has settled by the second poll. */
export const handler = async (event: { orderId: string; paymentId: string; status: string }) => ({
  ...event,
  status: "CAPTURED",
});
