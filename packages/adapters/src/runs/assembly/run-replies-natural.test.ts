import { describe, expect, it } from "vitest";
import {
  HELPER_RESULT_RELAY_GUIDANCE,
  messagesModeReplyGuidance,
  naturalSilenceByChoice,
  progressReminderPrompt,
  runPostsStepNarration,
  runPromotesMidTurnNarration,
  runReplyGuidance,
  TEAMMATE_RELAY_GUIDANCE,
  TURN_ACKNOWLEDGEMENT_GUIDANCE,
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

  it("lets a relay of a teammate's result end with NO_RESPONSE when it adds nothing new (C1)", () => {
    expect(TEAMMATE_RELAY_GUIDANCE).toContain(
      "When the result only confirms what the person was already told in this chat, with no new outcome, failure, decision or action for them, your entire final reply is exactly NO_RESPONSE.",
    );
  });

  it("keeps relays short and out of whole reports (C4)", () => {
    expect(TEAMMATE_RELAY_GUIDANCE).toContain("the outcome in one or two sentences");
    expect(TEAMMATE_RELAY_GUIDANCE).toContain(
      "Never paste the teammate's whole report, test tables, logs or diffs into the chat; name the file instead.",
    );
  });

  it("says a quick kickoff once, in chat and messages mode (C2)", () => {
    expect(TURN_ACKNOWLEDGEMENT_GUIDANCE).toContain(
      "For a quick one-step kickoff, such as handing work to a teammate or a helper or changing a setting",
    );
    expect(TURN_ACKNOWLEDGEMENT_GUIDANCE).toContain(
      "when the opening line already said it all and nothing unexpected happened, make your entire final reply exactly NO_RESPONSE.",
    );
    expect(turnAcknowledgementMessagesGuidance(500)).toContain(
      "when your opening line already said it all and nothing unexpected happened, make your entire final answer exactly NO_RESPONSE.",
    );
  });

  it("gives a helper's result its own short relay with a silent handoff (C3)", () => {
    expect(runReplyGuidance("helper_result", "chat", { turnAcknowledgement: true })).toBe(
      HELPER_RESULT_RELAY_GUIDANCE,
    );
    expect(runReplyGuidance("helper_result", "messages", { turnAcknowledgement: true })).toBe(
      `${messagesModeReplyGuidance()} ${HELPER_RESULT_RELAY_GUIDANCE}`,
    );
    expect(runReplyGuidance("helper_result", "chat")).not.toBe(HELPER_RESULT_RELAY_GUIDANCE);
    expect(HELPER_RESULT_RELAY_GUIDANCE).toContain(
      "your entire final reply is exactly NO_RESPONSE",
    );
    expect(runPostsStepNarration("helper_result")).toBe(false);
    // Text before a question, a card or a failure still reaches the person (M2).
    expect(runPromotesMidTurnNarration("helper_result")).toBe(true);
  });

  it("names which runs may end silent by choice", () => {
    expect(naturalSilenceByChoice("helper_result", true)).toBe("helper");
    expect(
      naturalSilenceByChoice("bot_message", true, { intent: "result", repliesToRequest: true }),
    ).toBe("relay");
    expect(
      naturalSilenceByChoice("bot_message", true, { intent: "status", repliesToRequest: true }),
    ).toBeNull();
    expect(naturalSilenceByChoice("bot_message", true, { intent: "result" })).toBeNull();
    expect(naturalSilenceByChoice("helper_result", false)).toBeNull();
    expect(naturalSilenceByChoice("user", true)).toBeNull();
  });
});
