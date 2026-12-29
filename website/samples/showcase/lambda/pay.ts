/**
 * Starts the card charge. A retry sends the same idempotency key (the order id), so a retried
 * request cannot charge twice. In this demo the provider settles asynchronously (PENDING), and
 * rejects amounts of 10,000 or more (DECLINED).
 */
export const handler = async (event: { pricing: { orderId: string; total: number } }) => {
  const { orderId, total } = event.pricing;
  return {
    orderId,
    paymentId: `pay_${orderId}`,
    status: total >= 10000 ? "DECLINED" : "PENDING",
  };
};
