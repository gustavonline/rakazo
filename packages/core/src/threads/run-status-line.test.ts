import { describe, expect, it } from "vitest";
import { runWaits, workingElapsedLabel, workingSince } from "./run-status-line.js";
import { reduceThreadSnapshot } from "./thread-snapshot-events.js";

const run = (id: string, status: string, startedAt: string | null = null, userId = "me") => ({
  id,
  botId: `bot-${id}`,
  status,
  startedAt,
  userId,
});

describe("working time on the status line", () => {
  it("counts from the earliest run that is working now", () => {
    expect(
      workingSince([
        run("queued", "queued", "2026-12-01T10:00:00.000Z"),
        run("paused", "waiting_input", "2026-12-01T10:01:00.000Z"),
        run("late", "running", "2026-12-01T10:05:00.000Z"),
        run("early", "running", "2026-12-01T10:03:00.000Z"),
        run("unknown", "running", null),
        run("bad", "running", "not a date"),
      ]),
    ).toBe("2026-12-01T10:03:00.000Z");
    expect(workingSince([run("queued", "queued", "2026-12-01T10:00:00.000Z")])).toBeUndefined();
  });

  it("shows nothing for the first minute, then minutes and seconds, then hours", () => {
    const since = "2026-12-01T10:00:00.000Z";
    const at = (ms: number) => workingElapsedLabel(since, Date.parse(since) + ms);
    expect(at(59_999)).toBeNull();
    expect(at(-5_000)).toBeNull();
    expect(at(60_000)).toBe("1m 00s");
    expect(at(185_400)).toBe("3m 05s");
    expect(at(3_599_000)).toBe("59m 59s");
    expect(at(3_600_000 + 7 * 60_000 + 30_000)).toBe("1h 07m");
    expect(workingElapsedLabel(undefined)).toBeNull();
    expect(workingElapsedLabel("not a date")).toBeNull();
  });

  it("starts counting again when a run resumes after waiting for the person", () => {
    const base = {
      threadId: "thread",
      botId: "bot",
      messages: [],
      run: null,
      activeRuns: [],
      cursor: 0,
    } as never;
    const started = reduceThreadSnapshot(base, {
      type: "run.started",
      runId: "r1",
      botId: "bot",
      seq: 1,
      createdAt: "2026-12-01T10:00:00.000Z",
    });
    // A repeated start of the same working run (a new attempt) moves the working start, as the
    // snapshot's newest run.started does; the first start stays.
    const repeated = reduceThreadSnapshot(started, {
      type: "run.started",
      runId: "r1",
      botId: "bot",
      seq: 2,
      createdAt: "2026-12-01T10:00:30.000Z",
    });
    expect(repeated?.activeRuns?.[0]?.startedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(repeated?.activeRuns?.[0]?.workingSince).toBe("2026-12-01T10:00:30.000Z");
    const waiting = reduceThreadSnapshot(repeated, {
      type: "run.waiting_input",
      runId: "r1",
      botId: "bot",
      seq: 3,
      createdAt: "2026-12-01T10:01:00.000Z",
    });
    expect(workingSince(waiting?.activeRuns ?? [])).toBeUndefined();
    const resumed = reduceThreadSnapshot(waiting, {
      type: "run.started",
      runId: "r1",
      botId: "bot",
      seq: 4,
      createdAt: "2026-12-01T10:20:00.000Z",
    });
    expect(workingSince(resumed?.activeRuns ?? [])).toBe("2026-12-01T10:20:00.000Z");
    // The first start stays, as on the server's run row; only the working start moves.
    expect(resumed?.activeRuns?.[0]?.startedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(resumed?.activeRuns?.[0]?.workingSince).toBe("2026-12-01T10:20:00.000Z");
  });

  it("counts from the working start a snapshot reports, not the first start", () => {
    // After a reload the run row's first start comes with the newest run.started as workingSince,
    // so the clock reads the same as it did live.
    expect(
      workingSince([
        {
          ...run("resumed", "running", "2026-12-01T10:00:00.000Z"),
          workingSince: "2026-12-01T10:20:00.000Z",
        },
      ]),
    ).toBe("2026-12-01T10:20:00.000Z");
  });
});

describe("what a paused run waits for", () => {
  const ask = (runId: string, block: Record<string, unknown>) => ({
    runId,
    blocks: [{ kind: "ask", status: "pending", ...block }],
  });

  it("names an approval, a takeover, and otherwise an answer", () => {
    const snapshot = {
      messages: [
        ask("approve", { approvalEffectId: "effect-1" }),
        ask("secret", { input: "secret" }),
        ask("question", {}),
        { runId: "old", blocks: [{ kind: "ask", status: "answered", approvalEffectId: "e" }] },
      ],
      activeRuns: [
        run("approve", "waiting_input"),
        run("secret", "waiting_input"),
        run("question", "waiting_input"),
        run("screen", "waiting_takeover"),
        run("old", "waiting_input"),
        run("busy", "running", "2026-12-01T10:00:00.000Z"),
        run("other", "waiting_input", null, "someone-else"),
      ],
    };
    expect(runWaits(snapshot, "me")).toEqual([
      { runId: "approve", botId: "bot-approve", kind: "approval", yours: true },
      { runId: "secret", botId: "bot-secret", kind: "answer", yours: true },
      { runId: "question", botId: "bot-question", kind: "answer", yours: true },
      { runId: "screen", botId: "bot-screen", kind: "takeover", yours: true },
      { runId: "old", botId: "bot-old", kind: "answer", yours: true },
      { runId: "other", botId: "bot-other", kind: "answer", yours: false },
    ]);
    expect(runWaits(null)).toEqual([]);
    // Without a known viewer or a known run user, nobody is told the wait is theirs.
    expect(runWaits(snapshot).every((wait) => !wait.yours)).toBe(true);
    expect(
      runWaits(
        { messages: [], activeRuns: [{ id: "x", botId: "b", status: "waiting_input" }] },
        "me",
      ),
    ).toEqual([{ runId: "x", botId: "b", kind: "answer", yours: false }]);
    expect(
      runWaits({ messages: [], run: run("solo", "waiting_takeover") }).map((wait) => wait.kind),
    ).toEqual(["takeover"]);
  });
});
