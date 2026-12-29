/** The fraud check, run by the child workflow. */
export const handler = async (event: { customerId: string }) => ({
  risk: event.customerId === "cust-blocked" ? 90 : 12,
});
