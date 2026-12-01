import { isConversationalRun, WORKING_RUN_STATUSES } from "@rakazo/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import { THREAD_LOCK_TRANSACTION_OPTIONS } from "../database/transaction-retry.js";
import { cancelRunsInTransaction } from "../runs/cancel-runs.js";
import { appendEventInTransaction, transientRunEventsWhere } from "./events.js";
import { createPendingSteeringRun, discardAnsweredSteering } from "./thread-steering.js";

export type SendSteeringNowResult =
  | {
      status: "sent";
      cancelledRunId: string;
      continuationRunId: string;
      eventSeq: number;
      /** Read before commit, as Stop does: once the run reads cancelled its worker may let go. */
      leases: { computerId: string; botId: string; runId: string; fence: number }[];
      computers: { id: string; homeKey: string; kind: string; providerRef: string | null }[];
    }
  /** No working turn holds the messages back, or none are waiting. */
  | { status: "nothing_to_send" }
  /**
   * The bot is working on something that is not this conversation (a teammate's request, a
   * routine): stopping it would drop that work with no one to hand it back to, so it runs on.
   */
  | { status: "busy_elsewhere" };

/**
 * "Send now": stop only the bot's working turn in this chat and answer the messages that queued
 * behind it at once. Unlike Stop it leaves every other run alone: a turn paused on a card
 * (`waiting_input`, `waiting_takeover`), background helpers, and turns that are not this
 * conversation. Messages the stopped turn claimed but never answered go back to the queue with
 * the unclaimed ones, and the new turn is told the stopped work is unfinished.
 *
 * Runs under the thread lock in the caller's transaction. After commit the caller notifies the
 * thread, wakes `continuationRunId`, and tears down the cancelled run's computer work as Stop does.
 */
export async function sendSteeringNowInTransaction(
  tx: Prisma.TransactionClient,
  input: { spaceId: string; threadId: string; botId: string },
  now: Date = new Date(),
): Promise<SendSteeringNowResult> {
  await tx.$queryRaw`SELECT id FROM threads WHERE id = ${input.threadId} FOR UPDATE`;
  const working = await tx.run.findMany({
    where: {
      threadId: input.threadId,
      botId: input.botId,
      status: { in: [...WORKING_RUN_STATUSES] },
    },
    select: { id: true, taskId: true, userId: true, spaceId: true, trigger: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (working.length === 0) return { status: "nothing_to_send" };
  const holding = working.find((run) => isConversationalRun(run.trigger));
  if (!holding) return { status: "busy_elsewhere" };
  const waiting = await tx.steeringMessage.count({
    where: {
      botId: input.botId,
      message: { threadId: input.threadId },
      OR: [{ runId: null }, { runId: holding.id }],
    },
  });
  if (waiting === 0) return { status: "nothing_to_send" };
  // Claimed messages the turn already answered stay answered; the rest are released.
  await discardAnsweredSteering(tx, { threadId: input.threadId, runId: holding.id });
  await tx.steeringMessage.updateMany({
    where: { runId: holding.id },
    data: { runId: null, claimedAt: null },
  });
  const leases = await tx.computerExecutionLease.findMany({
    where: { runId: holding.id },
    select: { computerId: true, botId: true, runId: true, fence: true },
  });
  const computers = leases.length
    ? await tx.computer.findMany({
        where: { id: { in: [...new Set(leases.map((lease) => lease.computerId))] } },
        select: { id: true, homeKey: true, kind: true, providerRef: true },
      })
    : [];
  const [stopped] = await cancelRunsInTransaction(tx, [holding], now);
  // It finished between the read and the update: its own continuation answers the messages.
  if (!stopped) return { status: "nothing_to_send" };
  const event = await appendEventInTransaction(tx, {
    spaceId: input.spaceId,
    threadId: input.threadId,
    botId: input.botId,
    runId: holding.id,
    type: "run.cancelled",
    payload: {},
  });
  await tx.event.deleteMany({ where: { ...transientRunEventsWhere(), runId: holding.id } });
  const continuationRunId = await createPendingSteeringRun(tx, input, { interrupted: true });
  // Another run still holds the chat, such as a takeover wait: undo the stop, the messages wait.
  if (!continuationRunId) throw new SendNowHeldBack();
  return {
    status: "sent",
    cancelledRunId: holding.id,
    continuationRunId,
    eventSeq: event.seq,
    leases,
    computers,
  };
}

class SendNowHeldBack extends Error {}

/** {@link sendSteeringNowInTransaction} in its own transaction under the thread lock. */
export async function sendSteeringNow(
  prisma: Pick<PrismaClient, "$transaction">,
  input: { spaceId: string; threadId: string; botId: string },
  now?: Date,
): Promise<SendSteeringNowResult> {
  try {
    return await prisma.$transaction(
      (tx) => sendSteeringNowInTransaction(tx, input, now),
      THREAD_LOCK_TRANSACTION_OPTIONS,
    );
  } catch (error) {
    if (error instanceof SendNowHeldBack) return { status: "busy_elsewhere" };
    throw error;
  }
}
