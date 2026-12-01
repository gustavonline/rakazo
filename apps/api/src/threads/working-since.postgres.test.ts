import type { Actor } from "@rakazo/contracts";
import { reduceThreadSnapshot, workingSince } from "@rakazo/core";
import {
  appendEventInTransaction,
  createDb,
  createGroupRepos,
  createRepos,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { threadSnapshot } from "./thread-snapshot.js";
import { resolveThreadTarget } from "./thread-target.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("working clock after a reload (PostgreSQL)", () => {
  it("reports a resumed run's newest start, as the live reducer counts it", async () => {
    const { prisma, pool } = createDb(process.env.DATABASE_URL!);
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, {
        provider: "sendblue",
        address: `working-since-${crypto.randomUUID()}`,
      }),
    );
    const actor: Actor = { ...identity, email: "fixture@example.test", isDeploymentOwner: false };
    try {
      await runAsTenant(actor, async () => {
        const repos = createRepos(prisma);
        const groups = createGroupRepos(prisma);
        const input = { title: "", description: "", instructions: "", notifyOnFinish: true };
        const bot = await repos.createBot(actor, { ...input, name: "Research Helper" });
        const peer = await repos.createBot(actor, { ...input, name: "Writing Helper" });
        const group = await groups.createGroup(actor, {
          name: "Sample team",
          botIds: [bot.id, peer.id],
        });
        const target = await resolveThreadTarget(prisma, actor, { botId: bot.id });
        const groupTarget = await resolveThreadTarget(prisma, actor, { groupId: group.id });
        const scope = {
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId: bot.id,
          threadId: target.threadId,
        };
        const task = await prisma.task.create({
          data: { ...scope, prompt: "Inspect sample files", status: "running" },
        });
        // The run row keeps its first start, as resumed attempts do.
        const firstStart = new Date(Date.now() - 30 * 60_000);
        const run = await prisma.run.create({
          data: {
            ...scope,
            taskId: task.id,
            status: "running",
            trigger: "user",
            startedAt: firstStart,
            createdAt: firstStart,
          },
        });
        const started = (createdAt: Date) =>
          prisma.$transaction(async (tx) => {
            const event = await appendEventInTransaction(tx, {
              ...scope,
              runId: run.id,
              type: "run.started",
              payload: { trigger: "user", userId: actor.userId },
            });
            return tx.event.update({ where: { id: event.id }, data: { createdAt } });
          });
        await started(firstStart);
        const resumedAt = new Date(Date.now() - 2 * 60_000);
        const resumed = await started(resumedAt);

        const snapshot = await threadSnapshot({ prisma }, target, actor.userId);
        expect(snapshot.activeRuns?.[0]).toMatchObject({
          id: run.id,
          startedAt: firstStart.toISOString(),
          workingSince: resumedAt.toISOString(),
        });
        expect(snapshot.run).toMatchObject({ workingSince: resumedAt.toISOString() });
        expect(workingSince(snapshot.activeRuns ?? [])).toBe(resumedAt.toISOString());

        // The live path: the same starts, with the pause between them, give the same clock.
        const base = {
          threadId: target.threadId,
          botId: bot.id,
          messages: [],
          run: null,
          activeRuns: [],
          cursor: 0,
        } as never;
        const steps: Array<{ type: string; createdAt: Date }> = [
          { type: "run.started", createdAt: firstStart },
          { type: "run.waiting_input", createdAt: new Date(firstStart.getTime() + 60_000) },
          { type: "run.started", createdAt: resumed.createdAt },
        ];
        const live = steps.reduce<ReturnType<typeof reduceThreadSnapshot>>(
          (prev, event, index) =>
            reduceThreadSnapshot(prev, {
              type: event.type,
              runId: run.id,
              botId: bot.id,
              seq: index + 1,
              createdAt: event.createdAt.toISOString(),
            }),
          base,
        );
        expect(workingSince(live?.activeRuns ?? [])).toBe(workingSince(snapshot.activeRuns ?? []));

        // Group chats report it as well.
        const groupRun = await prisma.run.create({
          data: {
            ...scope,
            threadId: groupTarget.threadId,
            taskId: task.id,
            status: "running",
            trigger: "user",
            startedAt: firstStart,
          },
        });
        await prisma.$transaction(async (tx) => {
          const event = await appendEventInTransaction(tx, {
            ...scope,
            threadId: groupTarget.threadId,
            runId: groupRun.id,
            type: "run.started",
            payload: { trigger: "user", userId: actor.userId },
          });
          await tx.event.update({ where: { id: event.id }, data: { createdAt: resumedAt } });
        });
        const grouped = await threadSnapshot({ prisma }, groupTarget, actor.userId);
        expect(grouped.activeRuns?.find((row) => row.id === groupRun.id)).toMatchObject({
          startedAt: firstStart.toISOString(),
          workingSince: resumedAt.toISOString(),
        });

        // A paused run has no working start.
        await prisma.run.update({ where: { id: run.id }, data: { status: "waiting_input" } });
        const paused = await threadSnapshot({ prisma }, target, actor.userId);
        expect(paused.activeRuns?.[0]?.workingSince).toBeUndefined();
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
