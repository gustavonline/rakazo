import {
  isConversationalRun,
  QUEUE_HOLDING_RUN_STATUSES,
  WORKING_RUN_STATUSES,
} from "@rakazo/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import { THREAD_LOCK_TRANSACTION_OPTIONS } from "../database/transaction-retry.js";
import { cancelRunsInTransaction } from "../runs/cancel-runs.js";
import { HOLDS_CHAT } from "../runs/chat-holding-runs.js";
import { appendEventInTransaction, transientRunEventsWhere } from "./events.js";
import {
  announceReleasedSteering,
  createPendingSteeringRun,
  discardAnsweredSteering,
} from "./thread-steering.js";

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
  /** No working turn holds the messages back, or none of the person's are waiting. */
  | { status: "nothing_to_send" }
  /**
   * The bot is working on something that is not this person's conversation (a teammate's
   * request, a routine, another member's turn), or a paused turn holds the chat: stopping it
   * would drop that work with no one to hand it back to, so it runs on.
   */
  | { status: "busy_elsewhere" };

type SendNowInput = { spaceId: string; threadId: string; botId: string; userId: string };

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
  input: SendNowInput,
  now: Date = new Date(),
): Promise<SendSteeringNowResult> {
  await tx.$queryRaw`SELECT id FROM threads WHERE id = ${input.threadId} FOR UPDATE`;
  const working = await tx.run.findMany({
    where: {
      threadId: input.threadId,
      botId: input.botId,
      status: { in: [...WORKING_RUN_STATUSES] },
    },
    select: {
      id: true,
      taskId: true,
      userId: true,
      spaceId: true,
      trigger: true,
      sourceMessage: { select: { seq: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (working.length === 0) return { status: "nothing_to_send" };
  const holding = working.find((run) => isConversationalRun(run.trigger));
  // Only the person's own turn: another member's turn acts with their accounts and is theirs.
  if (!holding || holding.userId !== input.userId) return { status: "busy_elsewhere" };
  // A paused turn (a takeover wait) would hold the chat after the stop, so nothing would start.
  const blocker = await tx.run.findFirst({
    where: {
      threadId: input.threadId,
      botId: input.botId,
      id: { not: holding.id },
      status: { in: [...QUEUE_HOLDING_RUN_STATUSES] },
      ...HOLDS_CHAT,
    },
    select: { id: true },
  });
  if (blocker) return { status: "busy_elsewhere" };
  if ((await countNewSteering(tx, input, holding)) === 0) return { status: "nothing_to_send" };
  // Claimed messages the turn already answered stay answered; the rest are released.
  await discardAnsweredSteering(tx, { threadId: input.threadId, runId: holding.id });
  // Everything new may have been answered meanwhile: then there is nothing to send now.
  if ((await countNewSteering(tx, input, holding)) === 0)
    throw new SendNowRolledBack("nothing_to_send");
  // What the turn had read goes back to the queue: the chat is told below, so "Read" turns back
  // into "Queued" live as it does after a reload.
  const released = await tx.steeringMessage.findMany({
    where: { runId: holding.id, claimedAt: { not: null } },
    select: { botId: true, messageId: true },
  });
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
  // Only a turn still working: one that just paused on a card or a takeover keeps waiting.
  const [stopped] = await cancelRunsInTransaction(tx, [holding], now, WORKING_RUN_STATUSES);
  // It finished or paused between the read and the update: undo the release, it answers them.
  if (!stopped) throw new SendNowRolledBack("nothing_to_send");
  const event = await appendEventInTransaction(tx, {
    spaceId: input.spaceId,
    threadId: input.threadId,
    botId: input.botId,
    runId: holding.id,
    type: "run.cancelled",
    payload: {},
  });
  await tx.event.deleteMany({ where: { ...transientRunEventsWhere(), runId: holding.id } });
  // After run.cancelled, which clears the stopped turn's "Read" labels live.
  const releasedSeq = released.length ? await announceReleasedSteering(tx, input, released) : null;
  const continuationRunId = await createPendingSteeringRun(tx, input, {
    interrupted: true,
    userId: input.userId,
  });
  // Another run still holds the chat, or none of the presser's messages wait: undo the stop.
  if (!continuationRunId) throw new SendNowRolledBack("busy_elsewhere");
  return {
    status: "sent",
    cancelledRunId: holding.id,
    continuationRunId,
    eventSeq: releasedSeq ?? event.seq,
    leases,
    computers,
  };
}

/** Ends the transaction without its writes, with the status to report. */
class SendNowRolledBack extends Error {
  constructor(readonly status: "nothing_to_send" | "busy_elsewhere") {
    super(status);
  }
}

/**
 * The person's own messages from the app that the stop would answer: waiting unclaimed, or
 * claimed by the turn but newer than the message it started from. A continuation keeps the
 * messages it was made for bound to itself until it answers them; those are not new.
 */
function countNewSteering(
  tx: Prisma.TransactionClient,
  input: SendNowInput,
  holding: { id: string; sourceMessage: { seq: number } | null },
): Promise<number> {
  return tx.steeringMessage.count({
    where: {
      botId: input.botId,
      userId: input.userId,
      originTrigger: null,
      message: { threadId: input.threadId },
      OR: [
        { runId: null },
        {
          runId: holding.id,
          ...(holding.sourceMessage && { message: { seq: { gt: holding.sourceMessage.seq } } }),
        },
      ],
    },
  });
}

/** {@link sendSteeringNowInTransaction} in its own transaction under the thread lock. */
export async function sendSteeringNow(
  prisma: Pick<PrismaClient, "$transaction">,
  input: SendNowInput,
  now?: Date,
): Promise<SendSteeringNowResult> {
  try {
    return await prisma.$transaction(
      (tx) => sendSteeringNowInTransaction(tx, input, now),
      THREAD_LOCK_TRANSACTION_OPTIONS,
    );
  } catch (error) {
    if (error instanceof SendNowRolledBack) return { status: error.status };
    throw error;
  }
}
