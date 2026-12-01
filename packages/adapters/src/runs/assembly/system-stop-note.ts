import { BACKGROUND_HELPER_TRIGGER, stuckWorkStatusMessages } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import type { SystemStop } from "./system-stop-note.prompt.js";
import { systemStopNote } from "./system-stop-note.prompt.js";

type StopRun = {
  id: string;
  threadId: string;
  botId: string;
  trigger: string;
  createdAt: Date;
};

/**
 * How the bot's run just before this one in the same chat ended, when Rakazo ended it: an error
 * (`failed`) or a cancellation Rakazo made itself, which is only an expired wait. A Stop from
 * the person gets no note, even when the run still carries an earlier reason such as "Run setup
 * failed; retrying": Stop does not clear `error`, so only the expired-wait messages count. Only the run right before counts, so the note
 * is given once: the next run sees this one, which ended on its own.
 */
export function systemStopOf(previous: {
  status: string;
  error: string | null;
  startedAt: Date | null;
}): SystemStop | undefined {
  const reason = previous.error?.trim();
  if (!reason) return undefined;
  if (previous.status === "cancelled") {
    if (!stuckWorkStatusMessages().includes(reason)) return undefined;
  } else if (previous.status !== "failed") {
    return undefined;
  }
  return { status: previous.status, reason, started: previous.startedAt !== null };
}

export async function loadSystemStopNote(
  prisma: Pick<PrismaClient, "run">,
  run: StopRun,
): Promise<string | undefined> {
  // A helper's run reports to the run that started it, which already sees how it ended.
  if (run.trigger === BACKGROUND_HELPER_TRIGGER) return undefined;
  const previous = await prisma.run.findFirst({
    where: {
      threadId: run.threadId,
      botId: run.botId,
      id: { not: run.id },
      trigger: { not: BACKGROUND_HELPER_TRIGGER },
      createdAt: { lte: run.createdAt },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { status: true, error: true, startedAt: true },
  });
  const stop = previous && systemStopOf(previous);
  return stop ? systemStopNote(stop) : undefined;
}
