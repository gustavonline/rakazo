import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import {
  canPublishDurableNarration,
  createReplyState,
  durableProgressAllows,
  naturalBeatDue,
  naturalTurnProgressAllows,
  progressReminderDue,
} from "./run-progress.js";
import {
  NATURAL_PROGRESS_MAX_PER_MESSAGING_RUN,
  NATURAL_PROGRESS_MAX_PER_RUN,
  NATURAL_PROGRESS_MAX_TOTAL,
  NATURAL_PROGRESS_MIN_GAP_MS,
  naturalProgressAllows,
  PROGRESS_REMINDER_MAX_PER_RUN,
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
    progressReminders: 0,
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

describe("one rule for Natural lines after the first minute (Fable wave 2 M1)", () => {
  const minuteOld = { turnStartedAtMs: NOW - 61_000 };

  it("keeps the 45 s gap at turn age 61 s for both message_user and text before a step", () => {
    // One line posted 4 s ago. The usual rule (three lines once the turn is a minute old) would
    // let the next one through; Natural replies' own gap holds it.
    const run = ctx({ ...minuteOld, midTurnProgressCount: 1, lastProgressBeatAt: NOW - 4_000 });
    expect(durableProgressAllows(run)).toBe(false);
    expect(canPublishDurableNarration(run)).toBe(false);
    expect(naturalBeatDue(run, "Second line.")).toBe(false);
    // The same run without Natural replies keeps the usual rule.
    const usual = ctx(
      { ...minuteOld, midTurnProgressCount: 1, lastProgressBeatAt: NOW - 4_000 },
      { natural: false },
    );
    expect(durableProgressAllows(usual)).toBe(true);
    expect(canPublishDurableNarration(usual)).toBe(true);
  });

  it("keeps the ceiling of 10 after budget restarts", () => {
    const run = ctx({
      ...minuteOld,
      midTurnProgressCount: NATURAL_PROGRESS_MAX_TOTAL,
      progressBudgetStart: NATURAL_PROGRESS_MAX_TOTAL,
      lastProgressBeatAt: NOW - 600_000,
    });
    expect(durableProgressAllows(run)).toBe(false);
    expect(canPublishDurableNarration(run)).toBe(false);
  });

  it("still lets the answer to a mid-task message through", () => {
    const run = ctx({
      ...minuteOld,
      midTurnProgressCount: 1,
      lastProgressBeatAt: NOW - 4_000,
      steeringReplyPending: true,
    });
    expect(durableProgressAllows(run)).toBe(true);
    expect(canPublishDurableNarration(run)).toBe(true);
  });
});

describe("a reminded line is never held back (Fable wave 2 M2)", () => {
  it("posts a first line written after five silent steps, with no opening line", () => {
    const run = ctx({ toolCalls: steps(5) });
    expect(progressReminderDue(run, true)).toBeDefined();
    expect(naturalBeatDue(run, "Found the invoices; checking totals next.")).toBe(true);
    // Text spanning lines is no line.
    expect(naturalBeatDue(run, "Found them.\n\nNext: totals.")).toBe(false);
  });
});

describe("reminder limits (Fable wave 2 M3, L1)", () => {
  it("reminds at most PROGRESS_REMINDER_MAX_PER_RUN times a run", () => {
    const run = ctx();
    let given = 0;
    for (let stretch = 1; stretch <= PROGRESS_REMINDER_MAX_PER_RUN + 3; stretch += 1) {
      run.state.reply.toolCalls.push(...steps(stretch * 5).slice((stretch - 1) * 5));
      if (progressReminderDue(run, true)) given += 1;
    }
    expect(given).toBe(PROGRESS_REMINDER_MAX_PER_RUN);
  });
});

describe("a resumed attempt with no reply snapshot (Fable wave 2 re-review 4-L1)", () => {
  it("counts silence from the resume, so its first step after a card is not reminded", async () => {
    // An ACP run paused on a card two minutes into its turn, then resumed: no snapshot is saved.
    const run = { id: "run", startedAt: new Date(NOW - 120_000) };
    const deps = { prisma: { message: { findMany: async () => [] } } };
    const state = await createReplyState(deps as never, run as never, []);
    expect(state.lastWordAt).toBe(NOW);
    const resumed = {
      ...ctx(),
      state: { reply: { ...state, toolCalls: steps(1) } },
    } as unknown as RunContext;
    expect(progressReminderDue(resumed, true)).toBeUndefined();
    vi.setSystemTime(NOW + 90_000);
    expect(progressReminderDue(resumed, true)).toBeDefined();
  });
});
