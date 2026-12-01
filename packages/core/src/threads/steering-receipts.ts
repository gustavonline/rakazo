import type { SteeringReceipt } from "@rakazo/contracts";

/**
 * "Queued" and "Read" under a message the person sent while a bot was busy. The server marks the
 * message queued when it holds it for the bot, read when a run takes it up, and released when Stop
 * drops it before any run read it. A finished run answered what it read, so its receipts go.
 */

type ReceiptEvent = {
  type: string;
  botId?: string;
  runId?: string;
  payload?: Record<string, unknown>;
};

export type SteeringReceiptState = SteeringReceipt["state"];

function messageIds(payload: Record<string, unknown> | undefined): string[] {
  const ids = payload?.messageIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

function upsert(
  receipts: readonly SteeringReceipt[],
  ids: readonly string[],
  botId: string,
  next: (current: SteeringReceipt | undefined, messageId: string) => SteeringReceipt | undefined,
): SteeringReceipt[] {
  const wanted = new Set(ids);
  const result: SteeringReceipt[] = [];
  const seen = new Set<string>();
  for (const receipt of receipts) {
    if (receipt.botId !== botId || !wanted.has(receipt.messageId)) {
      result.push(receipt);
      continue;
    }
    seen.add(receipt.messageId);
    const updated = next(receipt, receipt.messageId);
    if (updated) result.push(updated);
  }
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const created = next(undefined, id);
    if (created) result.push(created);
  }
  return result;
}

/** The receipts after one live event, or the same list when the event changes none. */
export function applySteeringReceiptEvent(
  receipts: readonly SteeringReceipt[],
  event: ReceiptEvent,
): SteeringReceipt[] {
  const unchanged = receipts as SteeringReceipt[];
  const botId = event.botId;
  const payload = event.payload;
  if (event.type === "thread.cleared") return receipts.length ? [] : unchanged;
  if (
    event.type === "thread.message.created" &&
    payload?.role === "user" &&
    payload.queued === true &&
    typeof payload.messageId === "string"
  ) {
    // A group message names every member holding it; the event itself carries one bot.
    const queuedBotIds = Array.isArray(payload.queuedBotIds)
      ? payload.queuedBotIds.filter((id): id is string => typeof id === "string")
      : botId
        ? [botId]
        : [];
    let next = receipts as SteeringReceipt[];
    for (const queuedBotId of queuedBotIds) {
      // A read receipt that arrived first stays read.
      next = upsert(next, [payload.messageId], queuedBotId, (current, messageId) =>
        current?.state === "read" ? current : { messageId, botId: queuedBotId, state: "queued" },
      );
    }
    return queuedBotIds.length ? next : unchanged;
  }
  if (event.type === "run.steering.claimed" && botId) {
    const ids = messageIds(payload);
    if (!ids.length) return unchanged;
    return upsert(receipts, ids, botId, (_current, messageId) => ({
      messageId,
      botId,
      state: "read",
      ...(event.runId ? { runId: event.runId } : {}),
    }));
  }
  if (event.type === "run.steering.released" && botId) {
    const ids = messageIds(payload);
    if (!ids.length) return unchanged;
    const dropped = payload?.dropped === true;
    return upsert(receipts, ids, botId, (current, messageId) =>
      // A message read before the stop was read; only one no run took up was not.
      current?.state === "read" && dropped
        ? current
        : { messageId, botId, state: dropped ? "stopped" : "queued" },
    );
  }
  if (
    event.runId &&
    (event.type === "run.completed" ||
      event.type === "run.failed" ||
      event.type === "run.cancelled")
  ) {
    const kept = receipts.filter(
      (receipt) => !(receipt.state === "read" && receipt.runId === event.runId),
    );
    return kept.length === receipts.length ? unchanged : kept;
  }
  return unchanged;
}

/**
 * A refresh knows only what the server still holds, and Stop deletes what it drops; keep showing
 * that a dropped message was not read until the chat reloads.
 */
export function keepStoppedReceipts(
  previous: readonly SteeringReceipt[] | undefined,
  next: readonly SteeringReceipt[] | undefined,
): SteeringReceipt[] | undefined {
  const stopped = (previous ?? []).filter(
    (receipt) =>
      receipt.state === "stopped" &&
      !next?.some(
        (candidate) =>
          candidate.messageId === receipt.messageId && candidate.botId === receipt.botId,
      ),
  );
  return stopped.length ? [...(next ?? []), ...stopped] : (next as SteeringReceipt[] | undefined);
}

/**
 * One label for a message, across the bots it was for: queued while any bot still holds it,
 * stopped when Stop dropped it, read once every bot has taken it up.
 */
export function messageSteeringState(
  receipts: readonly SteeringReceipt[] | undefined,
  messageId: string,
): SteeringReceiptState | undefined {
  let state: SteeringReceiptState | undefined;
  for (const receipt of receipts ?? []) {
    if (receipt.messageId !== messageId) continue;
    if (receipt.state === "queued") return "queued";
    if (receipt.state === "stopped") state = "stopped";
    else state ??= "read";
  }
  return state;
}
