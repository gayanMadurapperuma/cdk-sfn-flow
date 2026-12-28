import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { withPayload } from "cdk-sfn-flow-runtime";

const client = new DynamoDBClient({});

/** The approval waits as long as the Approval task's timeout (2 days). */
const TTL_SECONDS = 2 * 24 * 60 * 60;

/**
 * Requests manual approval. The task token is a credential: anyone who holds it can
 * complete the task. It is therefore stored in the approvals table, never logged. An
 * approver reads it from the table and calls SendTaskSuccess (see the README).
 */
export const handler = withPayload(
  async (event: {
    taskToken: string;
    pricing?: { orderId?: string; total?: number };
  }) => {
    const orderId = event.pricing?.orderId;
    if (!orderId) {
      throw new Error("the order has no orderId, so no approval can be requested");
    }
    await client.send(
      new PutItemCommand({
        TableName: process.env.APPROVALS_TABLE,
        Item: {
          orderId: { S: orderId },
          taskToken: { S: event.taskToken },
          total: { N: String(event.pricing?.total ?? 0) },
          requestedAt: { S: new Date().toISOString() },
          expiresAt: {
            N: String(Math.floor(Date.now() / 1000) + TTL_SECONDS),
          },
        },
      }),
    );
    // The order and the table only. The token is never logged.
    console.log(
      JSON.stringify({
        message: "approval requested",
        orderId,
        total: event.pricing?.total,
        table: process.env.APPROVALS_TABLE,
      }),
    );
    return { requested: true };
  },
);
