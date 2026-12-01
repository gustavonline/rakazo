import { describe, expect, it, vi } from "vitest";
import { waitingLabel } from "./run-wait-label";

vi.mock("@lingui/core/macro", () => ({
  t: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
}));

describe("waitingLabel", () => {
  it("says what the paused run waits for, and whether it waits for you", () => {
    expect(waitingLabel("answer", true)).toBe("Waiting for your answer");
    expect(waitingLabel("approval", true)).toBe("Waiting for your approval");
    expect(waitingLabel("takeover", true)).toBe("Waiting for you to take over the screen");
    expect(waitingLabel("answer", false)).toBe("Waiting for an answer");
    expect(waitingLabel("approval", false)).toBe("Waiting for approval");
    expect(waitingLabel("takeover", false)).toBe("Waiting for a takeover");
  });
});
