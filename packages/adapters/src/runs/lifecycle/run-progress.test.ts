import { describe, expect, it } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import { naturalTurnProgressAllows } from "./run-progress.js";

type NaturalCtx = Parameters<typeof naturalTurnProgressAllows>[0];

function ctx(source: Partial<RunContext["source"]> = {}): NaturalCtx {
  return {
    bot: { turnAcknowledgement: true },
    run: { trigger: "user" },
    source: {
      ownerStartedRun: true,
      peerMessage: null,
      voiceCall: false,
      callEndRun: false,
      ...source,
    },
    state: { reply: { midTurnProgressCount: 0, progressBudgetStart: 0 } },
    groupReplyOptional: false,
    allowSilentEmptyRun: false,
  } as unknown as NaturalCtx;
}

describe("naturalTurnProgressAllows", () => {
  it("posts at once in a turn the person started", () => {
    expect(naturalTurnProgressAllows(ctx())).toBe(true);
  });

  // The caller hears the run's latest finished message, so an early line would be said instead
  // of the answer.
  it("keeps the usual timing on a live call, but not on the hang-up run", () => {
    expect(naturalTurnProgressAllows(ctx({ voiceCall: true }))).toBe(false);
    expect(naturalTurnProgressAllows(ctx({ voiceCall: true, callEndRun: true }))).toBe(true);
  });
});
