import { randomUUID } from "node:crypto";
import type { Actor, ThreadSnapshot } from "@rakazo/contracts";
import { messageSteeringState, reduceThreadSnapshot } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  claimSteering,
  createDb,
  createRepos,
  eventsAfter,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
  sendUserMessage,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { threadSnapshot } from "./thread-snapshot.js";
import { cancelThreadRuns } from "./thread-stop.js";
import { resolveThreadTarget } from "./thread-target.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

/**
 * "Queued" and "Read" under a message sent while the bot works: the snapshot and the live events
 * must agree, and Stop must never leave a message shown as queued.
 */
describe.skipIf(!enabled)("steering receipts (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let provisioned = false;
  let actor: Actor;
  let userId: string;
  let spaceId: string;
  let botId: string;
  const address = `steering-receipts-${randomUUID()}`;

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      try {
        await prisma.$disconnect();
      } finally {
        await db.pool.end();
      }
    };
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address }),
    );
    provisioned = true;
    ({ userId, spaceId } = identity);
    actor = { userId, spaceId, email: "receipts@example.test", isDeploymentOwner: false };
    const bot = await runAsTenant(actor, () =>
      createRepos(prisma).createBot(actor, {
        name: "Ada",
        description: "",
        instructions: "",
        notifyOnFinish: true,
      }),
    );
    botId = bot.id;
  });

  afterAll(async () => {
    try {
      if (prisma && provisioned) {
        await system.messagingIdentity.deleteMany({ where: { provider: "test", address } });
        await system.organization.deleteMany({ where: { id: spaceId } });
        await system.user.deleteMany({ where: { id: userId } });
      }
    } finally {
      await close?.();
    }
  });

  it("marks a message queued, then read by the run, and drops what Stop cancels unread", async () => {
    const target = await runAsTenant(actor, () => resolveThreadTarget(prisma, actor, { botId }));
    if (target.kind !== "bot") throw new Error("expected a bot chat");
    const scope = { spaceId, userId, botId, threadId: target.threadId };
    const task = await system.task.create({
      data: { ...scope, prompt: "Compare the sample prices", status: "running" },
    });
    const run = await system.run.create({
      data: {
        ...scope,
        taskId: task.id,
        status: "running",
        trigger: "user",
        leaseOwner: "worker-1",
        leaseFence: 1,
        startedAt: new Date(),
      },
    });
    const snapshot = () => runAsTenant(actor, () => threadSnapshot({ prisma }, target, userId));
    const send = (text: string) =>
      runAsTenant(actor, () =>
        sendUserMessage(prisma, {
          ...scope,
          blocks: [{ kind: "text", text }],
          prompt: text,
          trigger: "user",
        }),
      );
    let live: ThreadSnapshot | null = await snapshot();
    const follow = async () => {
      const events = await runAsSystem("read events", () =>
        eventsAfter(prisma, target.threadId, live?.cursor ?? -1),
      );
      for (const event of events)
        live = reduceThreadSnapshot(live, {
          type: event.type,
          seq: event.seq,
          threadId: event.threadId,
          botId: event.botId,
          runId: event.runId ?? undefined,
          createdAt: event.createdAt.toISOString(),
          payload: event.payload as Record<string, unknown>,
        });
      return events;
    };

    const first = await send("Also check the shipping cost");
    await follow();
    expect(messageSteeringState(live?.steering, first.messageId)).toBe("queued");
    expect((await snapshot()).steering).toEqual([
      { messageId: first.messageId, botId, state: "queued" },
    ]);

    const claimed = await runAsSystem("claim", () =>
      claimSteering(prisma, {
        threadId: target.threadId,
        botId,
        runId: run.id,
        leaseOwner: "worker-1",
        leaseFence: 1,
        seenIds: [],
      }),
    );
    expect(claimed.map((item) => item.messageId)).toEqual([first.messageId]);
    await follow();
    expect(messageSteeringState(live?.steering, first.messageId)).toBe("read");
    expect((await snapshot()).steering).toEqual([
      { messageId: first.messageId, botId, state: "read", runId: run.id },
    ]);

    const second = await send("And the delivery time");
    await follow();
    expect(messageSteeringState(live?.steering, second.messageId)).toBe("queued");

    await runAsTenant(actor, () =>
      prisma.$transaction(cancelThreadRuns(actor, target), THREAD_LOCK_TRANSACTION_OPTIONS),
    );
    const events = await follow();
    // Only the message no run read is reported as dropped.
    expect(
      events
        .filter((event) => event.type === "run.steering.released")
        .map((event) => event.payload),
    ).toEqual([{ messageIds: [second.messageId], dropped: true }]);
    expect(messageSteeringState(live?.steering, second.messageId)).toBe("stopped");
    // The read message leaves with its stopped run; nothing stays queued.
    expect(messageSteeringState(live?.steering, first.messageId)).toBeUndefined();
    expect((await snapshot()).steering).toEqual([]);
  }, 30_000);
});
