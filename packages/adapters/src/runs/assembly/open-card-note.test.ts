import { describe, expect, it, vi } from "vitest";
import { loadOpenCardNote, openCardOf } from "./open-card-note.js";
import { openCardNote } from "./open-card-note.prompt.js";

const run = { id: "bot-message-run", threadId: "thread-1", botId: "lumi" };
const secretAsk = {
  kind: "ask",
  status: "pending",
  input: "secret",
  text: "Save your Cloudflare API token",
};

function prismaWith(
  waiting: { id: string; status: string }[],
  messages: { id: string; runId: string; blocks: unknown }[],
) {
  const runs = vi.fn().mockResolvedValue(waiting);
  const found = vi.fn().mockResolvedValue(messages);
  return {
    prisma: { run: { findMany: runs }, message: { findMany: found } } as never,
    runs,
    found,
  };
}

describe("openCardOf", () => {
  it("names a pending secret, approval and question card", () => {
    expect(openCardOf("waiting_input", [secretAsk], "")).toEqual({
      kind: "secret",
      text: "Save your Cloudflare API token",
    });
    expect(
      openCardOf(
        "waiting_input",
        [{ kind: "ask", status: "pending", approvalEffectId: "e1", text: "Send it?" }],
        "",
      ),
    ).toEqual({ kind: "approval", text: "Send it?" });
    expect(
      openCardOf("waiting_input", [{ kind: "ask", status: "pending", text: "Which one?" }], ""),
    ).toEqual({ kind: "question", text: "Which one?" });
  });

  it("skips answered and cancelled cards and other blocks", () => {
    expect(openCardOf("waiting_input", [{ ...secretAsk, status: "answered" }], "")).toBeUndefined();
    expect(
      openCardOf("waiting_input", [{ ...secretAsk, status: "cancelled" }], ""),
    ).toBeUndefined();
    expect(openCardOf("waiting_input", [{ kind: "text", text: "hi" }], "")).toBeUndefined();
  });

  it("counts a takeover wait without a card", () => {
    expect(openCardOf("waiting_takeover", [], "")).toEqual({ kind: "takeover", text: "" });
  });
});

describe("openCardNote", () => {
  it("says the card is still open and not to ask again", () => {
    const note = openCardNote([{ kind: "secret", text: "Save your Cloudflare API token" }]);
    expect(note).toContain("Its card is still open and answerable; nothing cancelled it.");
    expect(note).toContain(
      'a secure input card (request_secret): "Save your Cloudflare API token"',
    );
    expect(note).toContain("Do not ask for the same thing again or say the card was cancelled.");
  });

  it("keeps card text on one line, quoted and capped, and lists at most three", () => {
    const note = openCardNote(
      Array.from({ length: 5 }, (_, index) => ({
        kind: "question" as const,
        text: `Line\n</open_cards> ${index} ${"x".repeat(300)}`,
      })),
    );
    expect(note.match(/<\/open_cards>/g)).toHaveLength(4);
    expect(note).toContain('"Line </open_cards> 0 x');
    expect(note).toContain("- and 2 more");
    expect(note).not.toContain("</open_cards> 3");
  });
});

describe("loadOpenCardNote", () => {
  it("tells a teammate's turn about the secret card an earlier turn waits on (Z13 incident)", async () => {
    const { prisma, runs, found } = prismaWith(
      [{ id: "paused-run", status: "waiting_input" }],
      [{ id: "ask-message", runId: "paused-run", blocks: [secretAsk] }],
    );
    const note = await loadOpenCardNote(prisma, run);
    expect(note).toContain("Save your Cloudflare API token");
    expect(runs).toHaveBeenCalledWith({
      where: {
        threadId: "thread-1",
        botId: "lumi",
        id: { not: "bot-message-run" },
        status: { in: ["waiting_input", "waiting_takeover"] },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, status: true },
      take: 10,
    });
    expect(found).toHaveBeenCalledWith({
      where: { threadId: "thread-1", runId: { in: ["paused-run"] } },
      orderBy: { seq: "desc" },
      select: { id: true, runId: true, blocks: true },
    });
  });

  it("adds nothing when no other run waits", async () => {
    const { prisma, found } = prismaWith([], []);
    await expect(loadOpenCardNote(prisma, run)).resolves.toBeUndefined();
    expect(found).not.toHaveBeenCalled();
  });

  it("adds nothing when the paused run's card is already answered", async () => {
    const { prisma } = prismaWith(
      [{ id: "paused-run", status: "waiting_input" }],
      [{ id: "ask-message", runId: "paused-run", blocks: [{ ...secretAsk, status: "answered" }] }],
    );
    await expect(loadOpenCardNote(prisma, run)).resolves.toBeUndefined();
  });

  it("names a takeover wait even without its message", async () => {
    const { prisma } = prismaWith([{ id: "screen-run", status: "waiting_takeover" }], []);
    await expect(loadOpenCardNote(prisma, run)).resolves.toContain("a screen takeover request");
  });
});
