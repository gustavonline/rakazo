import { describe, expect, it } from "vitest";
import {
  blocksWithoutShownParagraphs,
  isNearRepeat,
  repeatsShownText,
  withoutShownParagraphs,
} from "./shown-text.js";

describe("isNearRepeat", () => {
  it("matches the same words despite Markdown, punctuation, case and emoji", () => {
    expect(
      isNearRepeat("**Blocked:** the login needs a code 🔒", "blocked - the login needs a code."),
    ).toBe(true);
    expect(isNearRepeat("Done.", "done")).toBe(true);
  });

  it("matches a near copy of a longer line", () => {
    expect(
      isNearRepeat(
        "The API changed its auth, so I switched to the export file instead.",
        "The API changed its auth, so I'm switching to the export file instead.",
      ),
    ).toBe(true);
  });

  it("keeps two different short lines apart", () => {
    expect(isNearRepeat("Found it.", "Fixed it.")).toBe(false);
    expect(isNearRepeat("Two of three are done.", "Three of three are done.")).toBe(false);
  });

  it("treats a changed number or a negation as news", () => {
    expect(
      isNearRepeat(
        "The export has 412 rows and all totals match.",
        "The export has 413 rows and all totals match.",
      ),
    ).toBe(false);
    expect(
      isNearRepeat(
        "All twelve tests in the adapter suite pass now.",
        "All twelve tests in the adapter suite do not pass now.",
      ),
    ).toBe(false);
    expect(
      isNearRepeat("Testene kører grønt på main nu.", "Testene kører ikke grønt på main nu."),
    ).toBe(false);
  });
});

describe("repeatsShownText", () => {
  it("compares with whole shown messages and with their paragraphs", () => {
    const shown = ["Fetched January.\n\nBlocked: the bank login needs a code from your phone."];
    expect(repeatsShownText("Blocked: the bank login needs a code from your phone.", shown)).toBe(
      true,
    );
    expect(repeatsShownText("Fetched February.", shown)).toBe(false);
  });
});

describe("withoutShownParagraphs", () => {
  const shown = ["Blocked: the bank login needs a code from your phone."];

  it("drops a repeated paragraph and keeps the rest as written", () => {
    expect(
      withoutShownParagraphs(
        "I fetched January.\n\n- Rows: 12\n- Totals match\n\nBlocked: the bank login needs a code from your phone.",
        shown,
      ),
    ).toBe("I fetched January.\n\n- Rows: 12\n- Totals match");
  });

  it("returns the text unchanged when nothing repeats, and leaves code blocks alone", () => {
    const text = "Something new.\n\nAnd more.";
    expect(withoutShownParagraphs(text, shown)).toBe(text);
    const code = "```\nBlocked: the bank login needs a code from your phone.\n```";
    expect(withoutShownParagraphs(code, shown)).toBe(code);
  });

  it("drops a text block left empty and keeps other blocks", () => {
    expect(
      blocksWithoutShownParagraphs(
        [
          { kind: "text", text: shown[0]! },
          { kind: "tool_call", label: "read_file" },
          { kind: "text", text: "New." },
        ] as never,
        shown,
      ),
    ).toEqual([
      { kind: "tool_call", label: "read_file" },
      { kind: "text", text: "New." },
    ]);
  });
});
