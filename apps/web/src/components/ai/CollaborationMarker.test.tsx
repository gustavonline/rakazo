import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveBotGlyph, CollaborationMarker, WaitingBotLine } from "./CollaborationMarker";

describe("collaboration transcript markers", () => {
  it("shows a centred peer event with its avatar and full label", () => {
    const html = renderToString(
      <CollaborationMarker
        peerName="Research"
        color="#14B8A6"
        identity="research"
        label="Message from Research"
        onClick={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="peer-receipt-chip"');
    expect(html).toContain('aria-label="Message from Research"');
    expect(html).toContain('class="flex min-w-0 max-w-full justify-center"');
    expect(html).toContain('class="inline-flex max-w-full');
    expect(html).toContain("truncate font-medium");
    expect(html).toContain("rakazo-organic-avatar");
    expect(html).toContain("Message from Research");
    expect(html).not.toContain("{peer}");
    expect(html).not.toContain("peer-replies-toggle");
  });

  it("animates the active bot glyph from its run status", () => {
    const html = renderToString(
      <ActiveBotGlyph
        bots={[{ botId: "research", color: "#14B8A6", status: "running" }]}
        label="Searching the web: injury news"
      />,
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('data-working="true"');
    expect(html).toContain("rakazo-mascot-avatar-body-working");
    expect(html).toContain('<span class="text-shimmer">Searching the web: injury news</span>');
  });

  describe("working time", () => {
    afterEach(() => vi.useRealTimers());
    const glyph = (since?: string) =>
      renderToString(
        <ActiveBotGlyph
          bots={[{ botId: "research", color: "#14B8A6", status: "running" }]}
          label="Reading the page"
          since={since}
        />,
      );

    it("shows how long the work has run once it passes a minute, outside the announced text", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-01T10:03:05.000Z"));
      expect(glyph("2026-12-01T10:00:00.000Z")).toContain(
        '<span aria-hidden="true" data-testid="working-elapsed" class="shrink-0 text-body-sm tabular-nums text-muted-foreground">3m 05s</span>',
      );
      expect(glyph("2026-12-01T10:02:30.000Z")).not.toContain("working-elapsed");
      expect(glyph()).not.toContain("working-elapsed");
    });
  });

  it("says what a paused bot waits for, without the working shimmer", () => {
    const html = renderToString(
      <WaitingBotLine
        bot={{ botId: "lumi", color: "#8B5CF6", status: "waiting_input" }}
        label="Waiting for your answer"
      />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('data-testid="waiting-line"');
    expect(html).toContain("Waiting for your answer");
    expect(html).not.toContain("text-shimmer");
    expect(html).not.toContain('data-working="true"');
  });
});
