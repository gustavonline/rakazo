import type { SteeringReceipt } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  applySteeringReceiptEvent,
  keepStoppedReceipts,
  messageSteeringState,
} from "./steering-receipts.js";
import type { LiveThreadSnapshot } from "./thread-snapshot-events.js";
import { mergeThreadSnapshot, reduceThreadSnapshot } from "./thread-snapshot-events.js";

const queuedMessage = (messageId: string, botId = "ada") => ({
  type: "thread.message.created",
  botId,
  runId: "run-1",
  payload: { messageId, role: "user", queued: true, blocks: [] },
});
const claimed = (messageIds: string[], runId = "run-1", botId = "ada") => ({
  type: "run.steering.claimed",
  botId,
  runId,
  payload: { steeringIds: messageIds.map((id) => `s-${id}`), messageIds, nextMessageSeq: 9 },
});
const released = (messageIds: string[], dropped: boolean, botId = "ada") => ({
  type: "run.steering.released",
  botId,
  payload: { messageIds, dropped },
});

function apply(events: Parameters<typeof applySteeringReceiptEvent>[1][]) {
  return events.reduce<SteeringReceipt[]>(
    (receipts, event) => applySteeringReceiptEvent(receipts, event),
    [],
  );
}

describe("steering receipts", () => {
  it("queues a message sent to a busy bot and marks it read when a run takes it up", () => {
    const receipts = apply([queuedMessage("m1"), queuedMessage("m2"), claimed(["m1"])]);
    expect(receipts).toEqual([
      { messageId: "m1", botId: "ada", state: "read", runId: "run-1" },
      { messageId: "m2", botId: "ada", state: "queued" },
    ]);
    expect(messageSteeringState(receipts, "m1")).toBe("read");
    expect(messageSteeringState(receipts, "m2")).toBe("queued");
    expect(messageSteeringState(receipts, "m3")).toBeUndefined();
  });

  it("queues a group message for every member holding it, though the event names one bot", () => {
    const receipts = apply([
      {
        type: "thread.message.created",
        botId: "ada",
        payload: { messageId: "m1", role: "user", queued: true, queuedBotIds: ["ada", "grace"] },
      },
      claimed(["m1"], "run-1", "ada"),
    ]);
    expect(receipts).toEqual([
      { messageId: "m1", botId: "ada", state: "read", runId: "run-1" },
      { messageId: "m1", botId: "grace", state: "queued" },
    ]);
    // Still queued while one member has not read it.
    expect(messageSteeringState(receipts, "m1")).toBe("queued");
  });

  it("turns a read message back to queued when its failed run releases it", () => {
    const receipts = apply([
      queuedMessage("m1"),
      claimed(["m1"]),
      released(["m1"], false),
      { type: "run.failed", runId: "run-1" },
    ]);
    expect(receipts).toEqual([{ messageId: "m1", botId: "ada", state: "queued" }]);
  });

  it("ignores messages the bot was not busy for and events about no message", () => {
    const none: SteeringReceipt[] = [];
    for (const event of [
      { type: "thread.message.created", botId: "ada", payload: { messageId: "m1", role: "user" } },
      { type: "thread.message.created", botId: "ada", payload: { role: "user", queued: true } },
      { type: "thread.message.created", payload: { messageId: "m1", role: "user", queued: true } },
      {
        type: "thread.message.created",
        botId: "ada",
        payload: { messageId: "m1", role: "bot", queued: true },
      },
      { type: "run.steering.claimed", botId: "ada", payload: { steeringIds: ["s1"] } },
      { type: "run.steering.released", botId: "ada", payload: { messageIds: [7] } },
      { type: "run.started", botId: "ada", runId: "run-1", payload: {} },
    ])
      expect(applySteeringReceiptEvent(none, event)).toBe(none);
  });

  it("keeps a read message read when its queued event arrives late", () => {
    expect(apply([claimed(["m1"]), queuedMessage("m1")])).toEqual([
      { messageId: "m1", botId: "ada", state: "read", runId: "run-1" },
    ]);
  });

  it("shows what Stop dropped unread as stopped, and leaves a read message read", () => {
    const receipts = apply([
      queuedMessage("m1"),
      queuedMessage("m2"),
      claimed(["m1"]),
      released(["m1", "m2"], true),
    ]);
    expect(messageSteeringState(receipts, "m1")).toBe("read");
    expect(messageSteeringState(receipts, "m2")).toBe("stopped");
    // A claim given back without dropping the message queues it again.
    expect(messageSteeringState(apply([claimed(["m3"]), released(["m3"], false)]), "m3")).toBe(
      "queued",
    );
  });

  it("drops the receipts of what a finished run read, and everything when the chat is cleared", () => {
    const receipts = apply([
      queuedMessage("m1"),
      queuedMessage("m2"),
      claimed(["m1"]),
      claimed(["m2"], "run-2"),
    ]);
    for (const type of ["run.completed", "run.failed", "run.cancelled"])
      expect(applySteeringReceiptEvent(receipts, { type, runId: "run-1" })).toEqual([
        { messageId: "m2", botId: "ada", state: "read", runId: "run-2" },
      ]);
    expect(applySteeringReceiptEvent(receipts, { type: "run.completed", runId: "run-9" })).toBe(
      receipts,
    );
    expect(applySteeringReceiptEvent(receipts, { type: "thread.cleared" })).toEqual([]);
  });

  it("labels a message for several bots queued until every one has read it", () => {
    const both = [queuedMessage("m1", "ada"), queuedMessage("m1", "ben")];
    expect(messageSteeringState(apply([...both, claimed(["m1"], "run-1", "ada")]), "m1")).toBe(
      "queued",
    );
    expect(
      messageSteeringState(
        apply([...both, claimed(["m1"], "run-1", "ada"), claimed(["m1"], "run-2", "ben")]),
        "m1",
      ),
    ).toBe("read");
    expect(
      messageSteeringState(
        apply([...both, claimed(["m1"], "run-1", "ada"), released(["m1"], true, "ben")]),
        "m1",
      ),
    ).toBe("stopped");
  });

  it("keeps stopped receipts across a refresh that no longer has the dropped rows", () => {
    const stopped: SteeringReceipt = { messageId: "m2", botId: "ada", state: "stopped" };
    const fresh: SteeringReceipt[] = [{ messageId: "m3", botId: "ada", state: "queued" }];
    expect(keepStoppedReceipts([stopped], fresh)).toEqual([...fresh, stopped]);
    expect(keepStoppedReceipts([], fresh)).toBe(fresh);
    expect(keepStoppedReceipts([stopped], [{ ...stopped, state: "queued" }])).toEqual([
      { ...stopped, state: "queued" },
    ]);
  });
});

describe("steering receipts in the thread snapshot", () => {
  const base: LiveThreadSnapshot = {
    threadId: "thread",
    botId: "ada",
    cursor: 4,
    olderCursor: null,
    messages: [],
    run: null,
    activeRuns: [],
  };

  it("applies receipt events once, advancing the cursor, and skips replayed ones", () => {
    const queued = reduceThreadSnapshot(base, {
      ...queuedMessage("m1"),
      seq: 5,
      threadId: "thread",
    });
    const read = reduceThreadSnapshot(queued, { ...claimed(["m1"]), seq: 6, threadId: "thread" });
    expect(read?.cursor).toBe(6);
    expect(messageSteeringState(read?.steering, "m1")).toBe("read");
    // A replay of the older queued event changes nothing.
    expect(reduceThreadSnapshot(read, { ...queuedMessage("m1"), seq: 5, threadId: "thread" })).toBe(
      read,
    );
    const withQueued: LiveThreadSnapshot = {
      ...base,
      steering: [{ messageId: "m2", botId: "ada", state: "queued" }],
    };
    const stopped = reduceThreadSnapshot(withQueued, {
      ...released(["m2"], true),
      seq: 5,
      threadId: "thread",
    });
    expect(messageSteeringState(stopped?.steering, "m2")).toBe("stopped");
    const refreshed = mergeThreadSnapshot(stopped, { ...base, cursor: 9, steering: [] });
    expect(messageSteeringState(refreshed.steering, "m2")).toBe("stopped");
    expect(
      mergeThreadSnapshot(stopped, { ...base, threadId: "other", cursor: 9 }).steering,
    ).toBeUndefined();
  });
});
