import { randomUUID } from "node:crypto";
import {
  STEERING_CONTINUATION_PROMPT,
  STEERING_INTERRUPTED_CONTINUATION_PROMPT,
} from "@rakazo/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem, runAsSystem } from "../database/row-security.js";
import { provisionMessagingIdentity } from "../messaging/messaging.js";
import { createThreadMessage } from "./messages.js";
import { sendSteeringNow } from "./thread-send-now.js";
import { claimSteering } from "./thread-steering.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE === "1" && databaseUrl ? describe : describe.skip;

describePostgres("Send now (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let provisioned = false;
  let userId: string;
  let spaceId: string;
  let botId: string;
  let threadId: string;
  const address = `+1555${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`;

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      try {
        await db.prisma.$disconnect();
      } finally {
        await db.pool.end();
      }
    };
    ({ userId, spaceId, botId, threadId } = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "sendblue", address }),
    ));
    provisioned = true;
  });

  afterAll(async () => {
    try {
      if (prisma && provisioned) {
        await system.messagingIdentity.deleteMany({ where: { provider: "sendblue", address } });
        await system.organization.deleteMany({ where: { id: spaceId } });
        await system.user.deleteMany({ where: { id: userId } });
      }
    } finally {
      await close?.();
    }
  });

  beforeEach(async () => {
    await system.steeringMessage.deleteMany({ where: { botId } });
    await system.run.updateMany({
      where: { threadId, status: { in: ["queued", "leased", "running", "waiting_input"] } },
      data: { status: "cancelled" },
    });
  });

  async function run(status: string, trigger = "user") {
    const task = await system.task.create({
      data: { spaceId, botId, threadId, userId, prompt: "work", status: "running" },
    });
    return system.run.create({
      data: {
        spaceId,
        botId,
        threadId,
        taskId: task.id,
        userId,
        status,
        trigger,
        startedAt: new Date(),
        leaseOwner: status === "running" ? "worker-1" : null,
        leaseFence: 1,
      },
    });
  }

  async function queued(holdingRunId: string, text = `msg ${randomUUID()}`) {
    const message = await createThreadMessage(system, {
      threadId,
      role: "user",
      blocks: [{ kind: "text", text }],
    });
    return system.steeringMessage.create({
      data: { messageId: message.id, botId, userId, runId: holdingRunId },
    });
  }

  const input = () => ({ spaceId, threadId, botId });

  it("stops only the working turn and answers the queued message at once", async () => {
    const paused = await run("waiting_input");
    const working = await run("running");
    const row = await queued(working.id);

    const result = await sendSteeringNow(system, input());

    expect(result.status).toBe("sent");
    if (result.status !== "sent") return;
    expect(result.cancelledRunId).toBe(working.id);
    const runs = await system.run.findMany({
      where: { id: { in: [paused.id, working.id, result.continuationRunId] } },
      select: { id: true, status: true, error: true, task: { select: { prompt: true } } },
    });
    const byId = new Map(runs.map((found) => [found.id, found]));
    // A paused card stays open: Send now is not Stop.
    expect(byId.get(paused.id)?.status).toBe("waiting_input");
    // The person's own stop: no reason, so the next turn gets no system-stop note.
    expect(byId.get(working.id)).toMatchObject({ status: "cancelled", error: null });
    expect(byId.get(result.continuationRunId)?.status).toBe("queued");
    expect(byId.get(result.continuationRunId)?.task.prompt).toBe(
      STEERING_INTERRUPTED_CONTINUATION_PROMPT,
    );
    expect(STEERING_INTERRUPTED_CONTINUATION_PROMPT).toContain(STEERING_CONTINUATION_PROMPT);
    const moved = await system.steeringMessage.findUniqueOrThrow({ where: { id: row.id } });
    expect(moved).toMatchObject({ runId: result.continuationRunId, claimedAt: null });
    const cancelled = await system.event.findFirst({
      where: { threadId, runId: working.id, type: "run.cancelled" },
    });
    expect(cancelled?.seq).toBe(result.eventSeq);
  });

  it("hands a message the stopped turn claimed but never answered to the new turn", async () => {
    const working = await run("running");
    const row = await queued(working.id);
    await claimSteering(system, {
      threadId,
      botId,
      runId: working.id,
      leaseOwner: "worker-1",
      leaseFence: 1,
      seenIds: [],
    });
    expect(
      (await system.steeringMessage.findUniqueOrThrow({ where: { id: row.id } })).claimedAt,
    ).not.toBeNull();

    const result = await sendSteeringNow(system, input());

    expect(result.status).toBe("sent");
    if (result.status !== "sent") return;
    const moved = await system.steeringMessage.findUniqueOrThrow({ where: { id: row.id } });
    expect(moved).toMatchObject({ runId: result.continuationRunId, claimedAt: null });
  });

  it("leaves a teammate's request running", async () => {
    const teammate = await run("running", "bot_message");
    await queued(teammate.id);

    await expect(sendSteeringNow(system, input())).resolves.toEqual({
      status: "busy_elsewhere",
    });
    const after = await system.run.findUniqueOrThrow({ where: { id: teammate.id } });
    expect(after.status).toBe("running");
  });

  it("does nothing without a queued message", async () => {
    const working = await run("running");

    await expect(sendSteeringNow(system, input())).resolves.toEqual({
      status: "nothing_to_send",
    });
    const after = await system.run.findUniqueOrThrow({ where: { id: working.id } });
    expect(after.status).toBe("running");
  });

  it("undoes the stop when a takeover wait still holds the chat", async () => {
    await run("waiting_takeover");
    const working = await run("running");
    await queued(working.id);

    await expect(sendSteeringNow(system, input())).resolves.toEqual({
      status: "busy_elsewhere",
    });
    const after = await system.run.findUniqueOrThrow({ where: { id: working.id } });
    expect(after.status).toBe("running");
    await system.run.updateMany({
      where: { threadId, status: "waiting_takeover" },
      data: { status: "cancelled" },
    });
  });
});
