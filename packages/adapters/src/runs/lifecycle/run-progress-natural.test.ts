import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import { naturalTurnProgressAllows, progressReminderDue } from "./run-progress.js";
import {
  NATURAL_PROGRESS_MAX_PER_MESSAGING_RUN,
  NATURAL_PROGRESS_MAX_PER_RUN,
  NATURAL_PROGRESS_MAX_TOTAL,
  NATURAL_PROGRESS_MIN_GAP_MS,
  naturalProgressAllows,
} from "./user-progress.js";

const NOW = 1_000_000_000;

function reply(overrides: Record<string, unknown> = {}) {
  return {
    midTurnProgressCount: 0,
    progressBudgetStart: 0,
    lastProgressBeatAt: Number.NEGATIVE_INFINITY,
    steeringReplyPending: false,
    toolCalls: [] as { label: string; executionId: string }[],
    toolCallsAtLastWord: 0,
    lastWordAt: 0,
    turnStartedAtMs: NOW,
    ...overrides,
  };
}

function ctx(
  replyOverrides: Record<string, unknown> = {},
  { natural = true, trigger = "user", replyMode = "chat" } = {},
): RunContext {
  return {
    bot: { turnAcknowledgement: natural },
    run: { trigger },
    source: { ownerStartedRun: true, peerMessage: null, voiceCall: false, callEndRun: false },
    state: { reply: reply(replyOverrides) },
    groupReplyOptional: false,
    allowSilentEmptyRun: false,
    replyMode,
  } as unknown as RunContext;
}

const steps = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ label: "Step", executionId: `call-${index}` }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("naturalProgressAllows", () => {
  const base = {
    trigger: "user",
    sinceBudgetStart: 1,
    total: 1,
    lastBeatAtMs: NOW - NATURAL_PROGRESS_MIN_GAP_MS,
    nowMs: NOW,
    steeringReplyPending: false,
  };

  it("posts the first line at once and later ones a gap apart", () => {
    expect(
      naturalProgressAllows({ ...base, sinceBudgetStart: 0, total: 0, lastBeatAtMs: NOW }),
    ).toBe(true);
    expect(naturalProgressAllows(base)).toBe(true);
    expect(naturalProgressAllows({ ...base, lastBeatAtMs: NOW - 10_000 })).toBe(false);
  });

  it("lets the answer to a mid-task message through the gap", () => {
    expect(
      naturalProgressAllows({ ...base, lastBeatAtMs: NOW - 1_000, steeringReplyPending: true }),
    ).toBe(true);
  });

  it("caps lines per budget, lower for a chat app, and in total across restarts", () => {
    expect(naturalProgressAllows({ ...base, sinceBudgetStart: NATURAL_PROGRESS_MAX_PER_RUN })).toBe(
      false,
    );
    expect(
      naturalProgressAllows({
        ...base,
        trigger: "messaging",
        sinceBudgetStart: NATURAL_PROGRESS_MAX_PER_MESSAGING_RUN,
      }),
    ).toBe(false);
    expect(
      naturalProgressAllows({ ...base, sinceBudgetStart: 0, total: NATURAL_PROGRESS_MAX_TOTAL }),
    ).toBe(false);
  });
});

describe("naturalTurnProgressAllows with the gap", () => {
  it("holds a second line written too soon after the first", () => {
    expect(
      naturalTurnProgressAllows(ctx({ midTurnProgressCount: 1, lastProgressBeatAt: NOW - 5_000 })),
    ).toBe(false);
    expect(
      naturalTurnProgressAllows(
        ctx({ midTurnProgressCount: 1, lastProgressBeatAt: NOW - NATURAL_PROGRESS_MIN_GAP_MS }),
      ),
    ).toBe(true);
  });
});

describe("progressReminderDue", () => {
  it("reminds the model after five silent tool steps, once per silent stretch", () => {
    const run = ctx({ toolCalls: steps(5) });
    const reminder = progressReminderDue(run, true);
    expect(reminder).toContain("[Automated message from Rakazo, not from the user]");
    expect(reminder).toContain(
      "as one line of text before your next tool call or with message_user",
    );
    expect(progressReminderDue(run, true)).toBeUndefined();
    run.state.reply.toolCalls.push(...steps(10).slice(5));
    expect(progressReminderDue(run, true)).toBeDefined();
  });

  it("reminds after 90 seconds of silence with at least one step", () => {
    expect(progressReminderDue(ctx({ toolCalls: steps(1) }), true)).toBeUndefined();
    expect(
      progressReminderDue(ctx({ toolCalls: steps(1), turnStartedAtMs: NOW - 90_000 }), true),
    ).toBeDefined();
    expect(progressReminderDue(ctx({ turnStartedAtMs: NOW - 90_000 }), true)).toBeUndefined();
  });

  it("counts silence from the last line posted", () => {
    expect(
      progressReminderDue(
        ctx({ toolCalls: steps(6), toolCallsAtLastWord: 4, lastWordAt: NOW - 10_000 }),
        true,
      ),
    ).toBeUndefined();
  });

  it("stays out when a line could not be posted now", () => {
    expect(
      progressReminderDue(ctx({ toolCalls: steps(5) }, { natural: false }), true),
    ).toBeUndefined();
    expect(
      progressReminderDue(
        ctx({ toolCalls: steps(5), midTurnProgressCount: NATURAL_PROGRESS_MAX_PER_RUN }),
        true,
      ),
    ).toBeUndefined();
    expect(
      progressReminderDue(
        ctx({ toolCalls: steps(5), midTurnProgressCount: 1, lastProgressBeatAt: NOW - 1_000 }),
        true,
      ),
    ).toBeUndefined();
    // A teammate's request: its lines never reach the person.
    expect(
      progressReminderDue(ctx({ toolCalls: steps(5) }, { trigger: "bot_message" }), true),
    ).toBeUndefined();
  });

  it("names message_user in messages mode, and only it", () => {
    const reminder = progressReminderDue(
      ctx({ toolCalls: steps(5) }, { replyMode: "messages" }),
      true,
    );
    expect(reminder).toContain("tell them in one short line now with message_user");
    expect(
      progressReminderDue(ctx({ toolCalls: steps(5) }, { replyMode: "messages" }), false),
    ).toBeUndefined();
  });
});
