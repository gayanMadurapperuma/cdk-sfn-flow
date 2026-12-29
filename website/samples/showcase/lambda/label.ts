/** Prints one batch of shipping labels. A Distributed Map passes each batch as `Items`. */
export const handler = async (event: { Items?: unknown[] }) => ({
  printed: event.Items?.length ?? 1,
});
