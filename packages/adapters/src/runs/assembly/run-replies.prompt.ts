import type { BotMessageIntent, MessageBlock, ReplyMode } from "@rakazo/contracts";
import {
  BACKGROUND_HELPER_TRIGGER,
  HELPER_RESULT_TRIGGER,
  isBackgroundRunTrigger,
  isConversationalRun,
  isQuietPeerUpdate,
} from "@rakazo/core";
import { automated } from "../../messaging/automated-messages.prompt.js";
import { messageUserMaxLength } from "../lifecycle/user-progress.js";
import { NO_RESPONSE } from "./silent-reply.js";

export function longWorkProgressGuidance(maxLength = messageUserMaxLength()): string {
  return `Send progress updates only when the work will take minutes — long computer tasks or multi-step jobs — never for quick replies and never to announce that you are starting. The one exception: once you are working in a browser or on a desktop on a task that will take a few minutes, tell the person right away with message_user that it will take a while. Even then send at most a few brief updates (a sentence or two each), not one per tool call, and do not narrate routine steps. Thinking stays private. message_user is capped at ${maxLength} characters and will be silently cut off if you exceed it \u2014 never put your final answer, a report, or any long-form deliverable in it. Always put the complete final answer in your normal reply, never split across message_user calls, and never assume a message_user update already delivered your content. Never repeat what the person already saw in this turn: the final reply holds only what is new, and Rakazo drops a repeated line or paragraph.`;
}

export function messagesModeReplyGuidance(maxLength = messageUserMaxLength()): string {
  return `Text you write while working is private and never shown to the person. To tell them anything before your final answer, such as what you are starting on, something important you found, or a question, call message_user with one or two short sentences (at most ${maxLength} characters). Your final answer, the text you write after your last tool call, is shown. Put the complete answer there, never in message_user. Never repeat what the person already saw in this turn: the final reply holds only what is new, and Rakazo drops a repeated line or paragraph.`;
}

/**
 * The opt-in natural turn style (turnAcknowledgement), ported from OpenBot's "Natural" response
 * style (STYLE_OPENING and NATURAL_TURN_REMINDER): one line in the bot's own words before the first
 * tool call, which Rakazo posts at once; afterwards a line only for a plan-changing finding, a
 * failure or a need for the person; then a short result. This base names no tool, so it stays
 * when message_user is turned off.
 */
export const TURN_ACKNOWLEDGEMENT_GUIDANCE = `Answer in plain words, shortest complete answer first; no filler, apologies, or recaps. If no tool is needed, just answer. Otherwise write one line before the first tool call: in your own words, not a stock confirmation, what you understood and check first; name the work, not tools; for a long job, add the expected time. When you hand work to a teammate, that line says who gets it and what comes back. Keep it to one line; Rakazo shows it at once unless this turn may end without a reply, such as a group message that named nobody. After it, no preambles. During long work, write one more short line when you finish a milestone, hit a problem, need a decision, or the work will take longer than expected: what is done or wrong and what comes next. Never routine step-by-step progress. End with the result: lead with the answer in a sentence or two, then only what they need; a list only for several separate items, no headings for a short answer; a few words for each technical term, what you could not check, and anything a read-only task still wrote, such as temp files. Until a teammate replies, say you wait; never claim a reply or a check you have no result for. For a quick one-step kickoff, such as handing work to a teammate or a helper or changing a setting, where nothing comes back yet beyond the work having started, say it once: skip the opening line and give one short reply after the step, or, when the opening line already said it all and nothing unexpected happened, make your entire final reply exactly ${NO_RESPONSE}. Keep long tables, logs and diffs in files and name them; the chat gets the summary. Match the person's tone and length; keep the reply short, not the work. Write these lines in the person's reply language. Thinking stays private. The person's instructions come first: when they ask for no status line or progress updates, write none and give only the result.`;

/** The natural turn style in chat mode: the base plus how a later line reaches the person at once. */
export function turnAcknowledgementGuidance(maxLength = messageUserMaxLength()): string {
  return `${TURN_ACKNOWLEDGEMENT_GUIDANCE} Write such a later line as one line of text before your next tool call, or send it with message_user; either way it is one short sentence under ${maxLength} characters, Rakazo shows it at once, and lines too close together wait. Never put the result in such a line. Never repeat what the person already saw in this turn: the final reply holds only what is new, and Rakazo drops a repeated line or paragraph.`;
}

export function turnAcknowledgementMessagesGuidance(maxLength = messageUserMaxLength()): string {
  return `Text you write while working is private and never shown to the person. Answer in plain words, shortest complete answer first; no filler, apologies, or recaps. If no tool is needed, just answer. Otherwise, before the first tool call, call message_user with one line: in your own words, not a stock confirmation, what you understood and check first; name the work, not tools; for a long job, add the expected time. When you hand work to a teammate, that line says who gets it and what comes back. During long work, call message_user again when you finish a milestone, hit a problem, need a decision, or the work will take longer than expected: what is done or wrong and what comes next. Never routine step-by-step progress. Keep each under ${maxLength} characters and in the person's reply language. Your final answer, the text you write after your last tool call, is shown: keep it short, lead with the answer in a sentence or two, use a list only for several separate items, and put the complete result there, never in message_user, with a few words for each technical term and what you could not check. Until a teammate replies, say you wait. For a quick one-step kickoff, such as handing work to a teammate or a helper or changing a setting, where nothing comes back yet beyond the work having started, say it once: either send no opening line and give one short final answer, or, when your opening line already said it all and nothing unexpected happened, make your entire final answer exactly ${NO_RESPONSE}. Keep long tables, logs and diffs in files and name them; the chat gets the summary. The person's instructions come first: when they ask for no status line or progress updates, send none and give only the result. Never repeat what the person already saw in this turn: the final reply holds only what is new, and Rakazo drops a repeated line or paragraph.`;
}

/**
 * A teammate's update this bot did not ask for (a status, result or FYI that ends quietly) woke a
 * bot with the natural turn style on. Routine news ends with NO_RESPONSE; one short line reaches
 * the person at once when the news changes the plan, fails or needs them. Requests, questions and
 * answers to the bot's own request keep the usual guidance: their reply goes to the requester or
 * is relayed to the person.
 */
export function teammateWakeGuidance(maxLength = messageUserMaxLength()): string {
  return `${TEAMMATE_UPDATE_QUIET_GUIDANCE} When it changes the plan, reports a failure, or needs the person's decision, first call message_user with one short line under ${maxLength} characters in the person's reply language: what changed and what you do now. Rakazo shows it at once. Send at most one such line unless something new changes the plan again, and never put a full result or report in it.`;
}

/**
 * A teammate sent the result of this bot's own request, and the bot passes it on (#7). Only for
 * intent `result`: a status update has not answered yet. The final reply gets the natural style;
 * the gate that grants early lines (naturalTurnApplies) stays closed, so this changes only how the
 * relay reads.
 */
export const TEAMMATE_RELAY_GUIDANCE = `A teammate sent the result of a request you made. If it completes what was asked, pass on what the person needs from it in a short reply in their reply language: the outcome in one or two sentences, then only the points they need and what is still open or unchecked. Never paste the teammate's whole report, test tables, logs or diffs into the chat; name the file instead. Do not restate what the person already saw. When the result only confirms what the person was already told in this chat, with no new outcome, failure, decision or action for them, your entire final reply is exactly ${NO_RESPONSE}. If more work is needed, carry on and reply when done. Always put the complete final answer in your normal reply.`;

/**
 * A background helper this bot started finished, and its result woke the bot (C3). With the
 * natural turn style on, a bot that passes the result straight on to keep an autonomous flow
 * going may end without a chat reply; otherwise it reports the verdict briefly.
 */
export const HELPER_RESULT_RELAY_GUIDANCE = `Your background helper finished, and its result is above. If you pass it straight on to keep the work going, such as to a teammate or another helper, and the person needs nothing from you yet, your entire final reply is exactly ${NO_RESPONSE}. Otherwise tell the person in a short reply in their reply language: the verdict in one or two sentences, only the essential points, and any decision they must make. Never paste the helper's whole report, test tables, logs or diffs into the chat; name the file instead. Thinking stays private.`;

/**
 * Natural runs that may end with NO_RESPONSE by the bot's own choice, though someone may be
 * waiting on the news: a teammate's result to the bot's own request (relay) and a background
 * helper's result (helper). Silence there needs the exact sentinel; an empty reply still shows.
 */
export function naturalSilenceByChoice(
  trigger: string,
  turnAcknowledgement: boolean,
  peerMessage?: NaturalPeerMessage | null,
): "relay" | "helper" | null {
  if (!turnAcknowledgement) return null;
  if (trigger === HELPER_RESULT_TRIGGER) return "helper";
  return trigger === "bot_message" &&
    peerMessage?.repliesToRequest === true &&
    peerMessage.intent === "result"
    ? "relay"
    : null;
}

/** A quiet teammate update's ending, without the message_user line. */
export const TEAMMATE_UPDATE_QUIET_GUIDANCE = `A teammate's update you did not ask for woke you, and the person may not be watching. Routine news, acknowledgements and progress need no word to the person: act on the update if it needs action, and when there is nothing to do, your entire final reply is exactly ${NO_RESPONSE}. Otherwise end with a short written note of what you did; the person may not see it.`;

/**
 * Turns the user started and waits on: their message in the app or a chat app they linked, or a
 * follow-up they wrote. Routines, webhooks, bot messages, reactions and call ends are not.
 */
export function turnAcknowledgementApplies(trigger: string, ownerStartedRun: boolean): boolean {
  return (
    ownerStartedRun && (trigger === "user" || trigger === "messaging" || trigger === "follow_up")
  );
}

/** The teammate message a bot_message run woke on, as far as the natural turn style needs it. */
export type NaturalPeerMessage = { intent?: BotMessageIntent; repliesToRequest?: boolean };

/**
 * Runs the natural turn style shapes: turns the user started, and wakes by a teammate's update
 * that ends quietly. A request or question is answered to its sender, and an answer to the bot's
 * own request is relayed in its reply, so neither takes the teammate-wake path.
 */
export function naturalTurnApplies(
  trigger: string,
  ownerStartedRun: boolean,
  peerMessage?: NaturalPeerMessage | null,
): "user_turn" | "teammate_wake" | null {
  if (turnAcknowledgementApplies(trigger, ownerStartedRun)) return "user_turn";
  return trigger === "bot_message" &&
    peerMessage != null &&
    isQuietPeerUpdate(peerMessage.intent, peerMessage.repliesToRequest === true)
    ? "teammate_wake"
    : null;
}

export const ROUTINE_SILENT_REPLY_GUIDANCE = `If this routine's prompt, or the instructions it points to, says to stay silent when there is nothing to report, the entire final assistant reply must be exactly ${NO_RESPONSE} — no surrounding prose, no variants, no progress updates, no all-clear, and no meta note that you are staying silent. An instruction to leave the reply empty or write nothing means the same: reply ${NO_RESPONSE}. Do not call message_user unless you have something to report. Nobody is waiting on this run: call ask_user only for a real decision the person must make, never to end the turn without writing.`;

export const REACTION_SILENT_REPLY_GUIDANCE = `The user reacted with an emoji to your message. Reply only if the reaction calls for it, such as a correction after 👎, a go-ahead on something you proposed, or a question. Otherwise the entire final assistant reply must be exactly ${NO_RESPONSE}, with no message_user call.`;

export const GROUP_UNADDRESSED_REPLY_GUIDANCE = `This message went to every member of the group and names nobody. Members decide at about the same time, so do not count on seeing the others' replies. Before using any tools, decide whether it is for you. Answer when it falls within your own description, or when it asks each member to reply. Stay silent when it fits another member's description better, or when no member's description fits it and you are not the first member listed. To stay silent, the entire final assistant reply must be exactly ${NO_RESPONSE}, with no tool calls, never a dot, a placeholder or an empty message.`;

/** Runs nobody is waiting on: routines, reactions, and deliveries from outside, such as webhooks. */
export function runAllowsSilentEmpty(trigger: string): boolean {
  return (
    trigger === "reaction" ||
    trigger === "routine" ||
    trigger === "webhook" ||
    isBackgroundRunTrigger(trigger)
  );
}

/**
 * Whether text written before a tool call is the person's to see: held as notes, posted ahead of
 * a question, an approval card or a failure, and shown as the working line.
 * Routine, webhook and bot-to-bot runs hold it back, using the last segment as the final reply
 * only when the model supplies none and has not explicitly chosen silence.
 * Background runs never promote it.
 */
export function runPromotesMidTurnNarration(trigger: string): boolean {
  return (
    trigger !== "routine" &&
    trigger !== "webhook" &&
    trigger !== "bot_message" &&
    !isBackgroundRunTrigger(trigger)
  );
}

/**
 * Whether that text may also be posted between steps as its own chat message. A background
 * helper's result never does (comms audit C3); its text still reaches the person ahead of a
 * question, a card or a failure, and as the final reply.
 */
export function runPostsStepNarration(trigger: string): boolean {
  return runPromotesMidTurnNarration(trigger) && trigger !== HELPER_RESULT_TRIGGER;
}

export const TICKET_SILENT_REPLY_GUIDANCE =
  "Ticket work is reported on the board, not in chat. Put updates and results in ticket_comment and keep the ticket status current with ticket_update. Use the existing ask or approval mechanism when user input is needed. Leave the final reply empty.";

/**
 * Messages mode only where a person waits on the reply and the bot can message them; every
 * other run keeps chat mode. A background helper cannot message anyone: its result goes back
 * to the bot.
 */
export function runReplyMode(
  trigger: string,
  botReplyMode: string,
  disabled?: ReadonlySet<string>,
): ReplyMode {
  return botReplyMode === "messages" &&
    isConversationalRun(trigger) &&
    trigger !== "bot_message" &&
    trigger !== BACKGROUND_HELPER_TRIGGER &&
    !runAllowsSilentEmpty(trigger) &&
    !disabled?.has("message_user")
    ? "messages"
    : "chat";
}

export function runReplyGuidance(
  trigger: string,
  replyMode: ReplyMode = "chat",
  options?: {
    turnAcknowledgement?: boolean;
    ownerStartedRun?: boolean;
    peerMessage?: NaturalPeerMessage | null;
  },
): string {
  const natural =
    options?.turnAcknowledgement === true
      ? naturalTurnApplies(trigger, options.ownerStartedRun === true, options.peerMessage)
      : null;
  // A bot message run is always in chat mode (runReplyMode).
  if (natural === "teammate_wake") return teammateWakeGuidance();
  const byChoice = naturalSilenceByChoice(
    trigger,
    options?.turnAcknowledgement === true,
    options?.peerMessage,
  );
  if (byChoice === "relay") return TEAMMATE_RELAY_GUIDANCE;
  if (byChoice === "helper") {
    return replyMode === "messages"
      ? `${messagesModeReplyGuidance()} ${HELPER_RESULT_RELAY_GUIDANCE}`
      : HELPER_RESULT_RELAY_GUIDANCE;
  }
  if (replyMode === "messages") {
    return natural ? turnAcknowledgementMessagesGuidance() : messagesModeReplyGuidance();
  }
  if (natural) return turnAcknowledgementGuidance();
  if (trigger === "reaction") return REACTION_SILENT_REPLY_GUIDANCE;
  if (isBackgroundRunTrigger(trigger)) return TICKET_SILENT_REPLY_GUIDANCE;
  return runAllowsSilentEmpty(trigger) ? ROUTINE_SILENT_REPLY_GUIDANCE : longWorkProgressGuidance();
}

export function replyGuidanceForOfferedTools(
  guidance: string,
  disabled?: ReadonlySet<string>,
): string | undefined {
  if (!disabled?.has("message_user")) return guidance;
  if (guidance === longWorkProgressGuidance()) {
    return "Always put the complete final answer in your normal reply.";
  }
  if (guidance === turnAcknowledgementGuidance()) return TURN_ACKNOWLEDGEMENT_GUIDANCE;
  if (guidance === teammateWakeGuidance()) return TEAMMATE_UPDATE_QUIET_GUIDANCE;
  if (guidance === REACTION_SILENT_REPLY_GUIDANCE) {
    return guidance.replace(", with no message_user call.", ".");
  }
  if (guidance === ROUTINE_SILENT_REPLY_GUIDANCE) {
    return guidance.replace(" Do not call message_user unless you have something to report.", "");
  }
  return guidance.includes("message_user") ? undefined : guidance;
}

export const DELEGATED_EMPTY_NOTICE =
  "The delegated bot completed its turn without a written summary.";

/** Failure used when a tool-bearing turn would otherwise complete as the empty notice. */
export const TOOL_STEPS_WITHOUT_RESPONSE =
  "The model finished its tool steps without a written response.";

/** The message's text blocks joined, untrimmed. */
export function messageBlocksText(blocks: readonly MessageBlock[]): string {
  return blocks
    .filter((block): block is Extract<MessageBlock, { kind: "text" }> => block.kind === "text")
    .map((block) => block.text)
    .join("");
}

/** True when the only written completion is the empty delegated notice after tool steps. */
export function emptyDelegatedToolTurnShouldFail(blocks: MessageBlock[]): boolean {
  const text = messageBlocksText(blocks).trim();
  return text === DELEGATED_EMPTY_NOTICE && blocks.some((block) => block.kind === "steps");
}

export function completionMessageSegments(
  segments: MessageBlock[],
  options?: {
    allowSilentEmpty?: boolean;
    emptyResponseText?: string;
    suppressOutput?: boolean;
    skipEmptyFallback?: boolean;
  },
): MessageBlock[] {
  if (options?.suppressOutput) return [];
  const fallback = options?.emptyResponseText?.trim() || "done.";
  if (segments.length > 0) {
    if (
      !options?.allowSilentEmpty &&
      options?.emptyResponseText !== undefined &&
      !segments.some((segment) => segment.kind === "text" && segment.text)
    ) {
      return [...segments, { kind: "text", text: fallback }];
    }
    return segments;
  }
  if (options?.allowSilentEmpty || options?.skipEmptyFallback) return [];
  return [{ kind: "text", text: fallback }];
}

/**
 * How a message the person sends while the bot works reaches the model: it knows the message
 * came mid-task. The answer goes through message_user, because a plain-text answer ends the
 * turn and the task with it; without that tool it is only asked to take the message into account.
 */
export function midTaskMessagePrompt(text: string, canMessageUser: boolean): string {
  return `The person sent this while you were working:\n\n${text}\n\n${midTaskMessageNote(canMessageUser)}`;
}

/**
 * Ported from OpenBot's steer note (developer-instructions.ts steerNote, HEAD 893efad): the
 * message adds to the work instead of restarting it, and its answer is given once. Rakazo adds
 * where that answer goes, and that the final reply does not give it again.
 */
function midTaskMessageNote(canMessageUser: boolean): string {
  const rest =
    "If it changes or corrects the work, apply the change from this point. Then continue the task where you left off; do not start it again. Stop only when it tells you to stop or to do different work.";
  return canMessageUser
    ? `It adds to your current work and does not cancel it. If it asks something or changes the plan, answer it once, briefly, with message_user; your final reply does not repeat that answer. ${rest}`
    : `It adds to your current work and does not cancel it. Take it into account. ${rest}`;
}

/**
 * Several of the person's messages taken up at once, as OpenBot frames a turn that starts with
 * several queued messages ("This turn starts with N messages. Read all of them before you
 * answer."): one answer for all of them, not one per message.
 */
export function midTaskMessagesNote(count: number): string {
  return `The person's ${count} messages above arrived together. Read all of them before you answer, and answer them together, once.`;
}

/**
 * Messages that arrived after the run's last model call are answered by a continuation run.
 * They came after the reply the person already has, so the continuation answers them together
 * and does not give that reply again.
 */
export function steeringContinuationNote(count: number): string {
  const messages = count === 1 ? "This message" : `These ${count} messages`;
  return `${messages} arrived after your last reply, which the person already has. Read all of ${count === 1 ? "it" : "them"} and answer in one reply; do not repeat what you already told the person.`;
}

const MID_TASK_SOURCES = {
  member: "another member of this chat",
  messaging: "a connected chat",
  webhook: "a webhook",
  routine: "your scheduled task",
} as const;

/** A message from anyone else arrives labelled with where it came from, with no call to reply. */
export function midTaskMessageFromPrompt(
  text: string,
  origin: keyof typeof MID_TASK_SOURCES | undefined,
): string {
  return `A message arrived from ${MID_TASK_SOURCES[origin ?? "member"]} while you were working:\n\n${text}`;
}

/**
 * The silent-step reminder, for the model only (CopilotKit's progress reminder). It says when a
 * line is worth writing and how it reaches the person, which depends on the reply mode.
 */
export function progressReminderPrompt(replyMode: ReplyMode, canMessageUser: boolean): string {
  const how =
    replyMode === "messages"
      ? " with message_user"
      : canMessageUser
        ? ", as one line of text before your next tool call or with message_user"
        : ", as one line of text before your next tool call";
  return automated(
    `You have worked a while without a word to the person. If you reached a milestone, hit a problem, or this will take longer than they would expect, tell them in one short line now${how}: what is done or wrong and what comes next. Otherwise carry on without one; never send routine progress, and never put the result in that line.`,
  );
}
