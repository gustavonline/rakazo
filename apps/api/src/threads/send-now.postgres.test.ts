import type { SandboxProvider } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { BACKGROUND_HELPER_TRIGGER, STEERING_INTERRUPTED_CONTINUATION_PROMPT } from "@rakazo/core";
import type { ThreadEvents } from "@rakazo/db";
import {
  createDb,
  createRepos,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { sendQueuedNow } from "./thread-stop.js";
import { resolveThreadTarget } from "./thread-target.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("Send now through the API (PostgreSQL)", () => {
  it("stops only the person's working turn, keeps the helper and the card, and wakes the new turn", async () => {
    const { prisma, pool } = createDb(process.env.DATABASE_URL!);
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, {
        provider: "sendblue",
        address: `send-now-fixture-${crypto.randomUUID()}`,
      }),
    );
    const actor: Actor = { ...identity, email: "fixture@example.test", isDeploymentOwner: false };
    try {
      await runAsTenant(actor, async () => {
        const repos = createRepos(prisma);
        const bot = await repos.createBot(actor, {
          description: "",
          instructions: "",
          notifyOnFinish: true,
          name: "Research Helper",
        });
        const target = await resolveThreadTarget(prisma, actor, { botId: bot.id });
        if (target.kind !== "bot") throw new Error("expected the bot's chat");
        const scope = {
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId: bot.id,
          threadId: target.threadId,
        };
        const newRun = async (status: string, trigger: string, threadId = target.threadId) => {
          const task = await prisma.task.create({
            data: { ...scope, threadId, prompt: "work", status: "running" },
          });
          return prisma.run.create({
            data: { ...scope, threadId, taskId: task.id, status, trigger, startedAt: new Date() },
          });
        };
        const paused = await newRun("waiting_input", "user");
        const working = await newRun("running", "user");
        // A background helper works in a thread of its own.
        const helperThread = await prisma.thread.create({
          data: { spaceId: actor.spaceId, userId: actor.userId, helperBotId: bot.id },
        });
        const helper = await newRun("running", BACKGROUND_HELPER_TRIGGER, helperThread.id);
        const message = await createThreadMessage(prisma, {
          threadId: target.threadId,
          role: "user",
          authorUserId: actor.userId,
          blocks: [{ kind: "text", text: "Use Celsius please" }],
        });
        await prisma.steeringMessage.create({
          data: { messageId: message.id, botId: bot.id, userId: actor.userId },
        });
        const notify = vi.fn().mockResolvedValue(undefined);
        const enqueue = vi.fn().mockResolvedValue(undefined);
        const deps = {
          prisma,
          sandbox: {} as SandboxProvider,
          events: {
            notify,
            publishSpaceChange: vi.fn().mockResolvedValue(undefined),
          } as unknown as ThreadEvents,
          jobs: { enqueue },
        };

        await expect(sendQueuedNow(deps, actor, target)).resolves.toEqual({ status: "sent" });

        const runs = await prisma.run.findMany({
          where: { threadId: { in: [target.threadId, helperThread.id] } },
          select: { id: true, status: true, task: { select: { prompt: true } } },
        });
        const byId = new Map(runs.map((run) => [run.id, run]));
        expect(byId.get(working.id)?.status).toBe("cancelled");
        expect(byId.get(paused.id)?.status).toBe("waiting_input");
        expect(byId.get(helper.id)?.status).toBe("running");
        const continuation = runs.find(
          (run) => run.task.prompt === STEERING_INTERRUPTED_CONTINUATION_PROMPT,
        );
        expect(continuation?.status).toBe("queued");
        expect(JSON.stringify(enqueue.mock.calls)).toContain(continuation!.id);
        expect(notify).toHaveBeenCalled();

        // Pressed again with nothing new: nothing is stopped.
        enqueue.mockClear();
        await expect(sendQueuedNow(deps, actor, target)).resolves.toEqual({
          status: "nothing_to_send",
        });
        expect(enqueue).not.toHaveBeenCalled();
      });
    } finally {
      await runAsSystem("test fixture cleanup", async () => {
        await prisma.organization.delete({ where: { id: identity.spaceId } });
        await prisma.user.delete({ where: { id: identity.userId } });
      });
      await prisma.$disconnect();
      await pool.end();
    }
  });
});
