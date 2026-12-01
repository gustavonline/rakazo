import { describe, expect, it } from "vitest";
import {
  progressReminderPrompt,
  runReplyGuidance,
  TEAMMATE_RELAY_GUIDANCE,
  turnAcknowledgementGuidance,
  turnAcknowledgementMessagesGuidance,
} from "./run-replies.prompt.js";

describe("Natural replies beats and rhythm", () => {
  it("gives one rule for later lines in chat mode: text before a step or message_user", () => {
    const guidance = turnAcknowledgementGuidance(500);
    expect(guidance).not.toContain("text between tool calls is not shown");
    expect(guidance).toContain(
      "Write such a later line as one line of text before your next tool call, or send it with message_user",
    );
    expect(guidance).toContain("when you finish a milestone, hit a problem, need a decision");
    expect(guidance).toContain("lead with the answer in a sentence or two");
  });

  it("asks for milestone lines through message_user in messages mode", () => {
    expect(turnAcknowledgementMessagesGuidance(500)).toContain(
      "During long work, call message_user again when you finish a milestone",
    );
  });

  it("styles the relay of a teammate's answer to the bot's own request (#7)", () => {
    expect(
      runReplyGuidance("bot_message", "chat", {
        turnAcknowledgement: true,
        peerMessage: { intent: "result", repliesToRequest: true },
      }),
    ).toBe(TEAMMATE_RELAY_GUIDANCE);
    expect(TEAMMATE_RELAY_GUIDANCE).toContain(
      "If more work is needed, carry on and reply when done.",
    );
    expect(TEAMMATE_RELAY_GUIDANCE).toContain(
      "Always put the complete final answer in your normal reply.",
    );
    // A status update has not answered yet.
    expect(
      runReplyGuidance("bot_message", "chat", {
        turnAcknowledgement: true,
        peerMessage: { intent: "status", repliesToRequest: true },
      }),
    ).not.toBe(TEAMMATE_RELAY_GUIDANCE);
    // Without the setting, or for a request from the teammate, nothing changes.
    expect(
      runReplyGuidance("bot_message", "chat", {
        peerMessage: { intent: "result", repliesToRequest: true },
      }),
    ).not.toBe(TEAMMATE_RELAY_GUIDANCE);
    expect(
      runReplyGuidance("bot_message", "chat", {
        turnAcknowledgement: true,
        peerMessage: { intent: "request" },
      }),
    ).not.toBe(TEAMMATE_RELAY_GUIDANCE);
  });

  it("names the way a reminded line reaches the person", () => {
    expect(progressReminderPrompt("chat", false)).toContain(
      "tell them in one short line now, as one line of text before your next tool call:",
    );
    expect(progressReminderPrompt("messages", true)).toContain("now with message_user:");
  });
});
