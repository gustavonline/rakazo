import { WAITING_ON_USER_RUN_STATUSES } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { storedMessageBlocks } from "@rakazo/db";
import type { OpenCard } from "./open-card-note.prompt.js";
import { openCardNote } from "./open-card-note.prompt.js";

type CardRun = { id: string; threadId: string; botId: string };

type CardBlock = {
  kind: string;
  status?: string;
  text?: string;
  input?: string;
  approvalEffectId?: string;
};

/** The open card a paused run's message holds, if any. */
export function openCardOf(
  status: string,
  blocks: readonly CardBlock[],
  fallbackText: string,
): OpenCard | undefined {
  if (status === "waiting_takeover") return { kind: "takeover", text: fallbackText };
  const ask = blocks.find(
    (block) => block.kind === "ask" && block.status !== "answered" && block.status !== "cancelled",
  );
  if (!ask) return undefined;
  const kind: OpenCard["kind"] = ask.approvalEffectId
    ? "approval"
    : ask.input === "secret"
      ? "secret"
      : "question";
  return { kind, text: ask.text ?? "" };
}

/**
 * Cards this bot's other runs in the chat still wait on. Only runs paused on the person count:
 * their card is answerable while this turn runs (`waiting_input` holds no queue).
 */
export async function loadOpenCardNote(
  prisma: Pick<PrismaClient, "run" | "message">,
  run: CardRun,
): Promise<string | undefined> {
  const waiting = await prisma.run.findMany({
    where: {
      threadId: run.threadId,
      botId: run.botId,
      id: { not: run.id },
      status: { in: [...WAITING_ON_USER_RUN_STATUSES] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, status: true },
    take: 10,
  });
  if (waiting.length === 0) return undefined;
  const messages = await prisma.message.findMany({
    where: { threadId: run.threadId, runId: { in: waiting.map((paused) => paused.id) } },
    orderBy: { seq: "desc" },
    select: { id: true, runId: true, blocks: true },
  });
  const cards: OpenCard[] = [];
  for (const paused of waiting) {
    const own = messages.filter((message) => message.runId === paused.id);
    const card = own
      .map((message) => openCardOf(paused.status, storedMessageBlocks(message) as CardBlock[], ""))
      .find((found) => found !== undefined && (found.kind === "takeover" || found.text));
    if (card) cards.push(card);
    else if (paused.status === "waiting_takeover") cards.push({ kind: "takeover", text: "" });
  }
  return cards.length > 0 ? openCardNote(cards) : undefined;
}
