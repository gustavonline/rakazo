/**
 * What the chat's status line says about the runs working or waiting in it: how long the current
 * work has run, and what a paused run waits for. Clients word it; this decides it, so web and
 * mobile agree.
 */

type StatusRun = {
  id: string;
  botId?: string;
  status: string;
  userId?: string;
  startedAt?: string | null;
  workingSince?: string | null;
};

type StatusSnapshot = {
  messages: readonly {
    runId?: string | null;
    blocks: readonly { kind: string; status?: string; approvalEffectId?: string }[];
  }[];
  run?: StatusRun | null;
  activeRuns?: readonly StatusRun[];
};

/** The working line shows how long the work has run only once it has run this long. */
export const WORKING_ELAPSED_AFTER_MS = 60_000;

/**
 * When the longest-running current work started: the earliest working start of a run that is
 * running now. A queued run has not started, and a run paused for the person is not working; a
 * resumed run counts from its newest start ({@link StatusRun.workingSince}), live and after a reload.
 */
export function workingSince(runs: readonly StatusRun[]): string | undefined {
  let since: string | undefined;
  for (const run of runs) {
    const start = run.workingSince ?? run.startedAt;
    if (run.status !== "running" || !start || Number.isNaN(Date.parse(start))) continue;
    if (!since || Date.parse(start) < Date.parse(since)) since = start;
  }
  return since;
}

/** "1m 05s", then "1h 05m" from an hour; none before {@link WORKING_ELAPSED_AFTER_MS}. */
export function workingElapsedLabel(
  since: string | undefined,
  now: number = Date.now(),
): string | null {
  if (!since) return null;
  const elapsed = now - Date.parse(since);
  if (!Number.isFinite(elapsed) || elapsed < WORKING_ELAPSED_AFTER_MS) return null;
  const totalSeconds = Math.floor(elapsed / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}h ${String(minutes).padStart(2, "0")}m`
    : `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export type RunWaitKind = "answer" | "approval" | "takeover";

export interface RunWait {
  runId: string;
  botId: string;
  kind: RunWaitKind;
  /** The person viewing is the one the run waits for. */
  yours: boolean;
}

/**
 * The runs paused for someone, and what each waits for: an approval when its open card approves
 * an action, a takeover of the screen, otherwise an answer (a question or a secret).
 */
export function runWaits(snapshot: StatusSnapshot | null, userId?: string): RunWait[] {
  if (!snapshot) return [];
  const runs = snapshot.activeRuns ?? (snapshot.run ? [snapshot.run] : []);
  const waits: RunWait[] = [];
  for (const run of runs) {
    if ((run.status !== "waiting_input" && run.status !== "waiting_takeover") || !run.botId)
      continue;
    // Unknown on either side reads as someone else's wait, so nobody is told it waits for them
    // when it may not.
    const yours = Boolean(userId && run.userId && run.userId === userId);
    if (run.status === "waiting_takeover") {
      waits.push({ runId: run.id, botId: run.botId, kind: "takeover", yours });
      continue;
    }
    const approval = snapshot.messages.some(
      (message) =>
        message.runId === run.id &&
        message.blocks.some(
          (block) =>
            block.kind === "ask" && block.status !== "answered" && Boolean(block.approvalEffectId),
        ),
    );
    waits.push({ runId: run.id, botId: run.botId, kind: approval ? "approval" : "answer", yours });
  }
  return waits;
}
