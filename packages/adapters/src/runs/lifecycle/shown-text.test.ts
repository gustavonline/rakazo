import { describe, expect, it } from "vitest";
import {
  blocksWithoutShownParagraphs,
  isRepeat,
  repeatsShownText,
  shownSinceLastMessage,
  withoutShownParagraphs,
} from "./shown-text.js";

describe("isRepeat", () => {
  it("matches the same words despite Markdown, punctuation, case and line endings", () => {
    expect(
      isRepeat("**Blocked:** the login needs a code 🔒", "blocked - the login needs a code 🔒."),
    ).toBe(true);
    expect(isRepeat("> - Build ✅️", "build ✅!")).toBe(true);
    expect(isRepeat("## Status", "Status")).toBe(true);
    expect(isRepeat("Done.", "done")).toBe(true);
    expect(isRepeat("Line one\r\nline two", "line one\nline two")).toBe(true);
  });

  it("keeps two different short lines apart", () => {
    expect(isRepeat("Found it.", "Fixed it.")).toBe(false);
    expect(isRepeat("Two of three are done.", "Three of three are done.")).toBe(false);
  });

  // Fable's review: every one of these differs by a word or two, and each is news.
  it.each([
    [
      "The tests pass on main after the rebase.",
      "Checking the tests pass on main after the rebase",
    ],
    [
      "The build failed on the second attempt today",
      "The build passed on the second attempt today",
    ],
    [
      "Jeg har afsluttet deploy af side panel på Z13",
      "Jeg har startet deploy af side panel på Z13",
    ],
    [
      "Rebasen er rød, og alle tests kører igennem uden fejl",
      "Rebasen er grøn, og alle tests kører igennem uden fejl",
    ],
    ["Tests are red on the main branch now", "Tests are green on the main branch now"],
    ["Deployed to https://a.example.com/bar", "Deployed to https://a.example.com/foo"],
    [
      "Research is done with the rebase on the Z13 host",
      "Developer is done with the rebase on the Z13 host",
    ],
    [
      "Du skal vælge mulighed B til dit setup på Z13",
      "Du skal vælge mulighed A til dit setup på Z13",
    ],
    [
      "Mødet er flyttet til onsdag klokken ti i næste uge",
      "Mødet er flyttet til tirsdag klokken ti i næste uge",
    ],
    [
      "The deploy cannot go out before the tests are green",
      "The deploy can go out before the tests are green",
    ],
    [
      "Jeg kan næppe nå det inden fredag, hvis du vil",
      "Jeg kan godt nå det inden fredag, hvis du vil",
    ],
    [
      "Med fejl kørte alle tests igennem på main i dag",
      "Uden fejl kørte alle tests igennem på main i dag",
    ],
    ["Alice owes Bob money for the trip to Aarhus", "Bob owes Alice money for the trip to Aarhus"],
    ["I found the bug in the parser module, fixed now", "I found the bug in the parser module"],
    [
      "The export has 412 rows and all totals match.",
      "The export has 413 rows and all totals match.",
    ],
  ])("treats %j as new after %j", (text, shown) => {
    expect(isRepeat(text, shown)).toBe(false);
    expect(repeatsShownText(text, [shown])).toBe(false);
    expect(withoutShownParagraphs(text, [shown])).toBe(text);
  });

  // Fable's post-deploy review: lines that differ only in a symbol, an emoji or the sign of a
  // number carry different news.
  it.each([
    ["Build ✅", "Build ⏳"],
    ["Tests ❌", "Tests ✅"],
    ["Deploy: ✅", "Deploy: ⏳"],
    ["Temp is 5", "Temp is -5"],
    ["Temp is -5", "Temp is 5"],
    ["a < b", "a > b"],
    ["x == y", "x != y"],
    ["x = y", "x != y"],
    ["1 - 1", "1 + 1"],
    ["€5", "$5"],
    ["50", "50%"],
    ["C", "C++"],
    ["C", "C#"],
    ["C#", "C++"],
    ["1. Done", "2. Done"],
  ])("treats %j as new after %j", (text, shown) => {
    expect(isRepeat(text, shown)).toBe(false);
    expect(repeatsShownText(text, [shown])).toBe(false);
    expect(withoutShownParagraphs(text, [shown])).toBe(text);
  });

  it("never throws on input that is not text", () => {
    expect(isRepeat(undefined as unknown as string, "x")).toBe(false);
    expect(repeatsShownText(undefined as unknown as string, ["x"])).toBe(false);
    expect(repeatsShownText("x", [undefined as unknown as string])).toBe(false);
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

  it("splits shown messages written with CRLF into paragraphs", () => {
    expect(repeatsShownText("Second part.", ["First part.\r\n\r\nSecond part."])).toBe(true);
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

  it("drops a repeated paragraph from a reply written with CRLF", () => {
    expect(
      withoutShownParagraphs(
        "Blocked: the bank login needs a code from your phone.\r\n\r\nI fetched January.",
        shown,
      ),
    ).toBe("I fetched January.");
  });

  it("returns the text unchanged when nothing repeats, and leaves code fences alone", () => {
    const text = "Something new.\n\nAnd more.";
    expect(withoutShownParagraphs(text, shown)).toBe(text);
    const backticks = "```\nBlocked: the bank login needs a code from your phone.\n```";
    expect(withoutShownParagraphs(backticks, shown)).toBe(backticks);
    const tildes = "~~~\nyes\n\nyes\n~~~";
    expect(withoutShownParagraphs(tildes, ["yes"])).toBe(tildes);
  });

  it("keeps quotes, list items, table rows and indented code", () => {
    for (const text of [
      "> Blocked: the bank login needs a code from your phone.\n\nThat was before the reset.",
      "- a\n\n- Rebase er færdig nu\n\n- c",
      "| Blocked: the bank login needs a code from your phone. |\n\nAfter.",
      "    yes\n\nyes is what the parser prints.",
    ]) {
      expect(withoutShownParagraphs(text, [...shown, "Rebase er færdig nu", "yes"])).toBe(text);
    }
  });

  it("keeps headings and labels, which belong to what follows them", () => {
    expect(withoutShownParagraphs("Status:\n\n- alt grønt", ["Status:\n\n- tests kører"])).toBe(
      "Status:\n\n- alt grønt",
    );
    expect(withoutShownParagraphs("## Status\n\nAlt er grønt.", ["Status"])).toBe(
      "## Status\n\nAlt er grønt.",
    );
    // A plain repeated sentence is still dropped next to them.
    expect(withoutShownParagraphs("Done.\n\nStatus:\n\n- ok", ["Done."])).toBe("Status:\n\n- ok");
  });

  it("keeps the indentation of the first kept paragraph", () => {
    expect(withoutShownParagraphs("Done.\n\n    const a = 1;\n\nNew note.", ["Done."])).toBe(
      "    const a = 1;\n\nNew note.",
    );
  });

  it("returns empty text only when every paragraph repeats exactly", () => {
    expect(withoutShownParagraphs("Ja.", ["Ja"])).toBe("");
    expect(withoutShownParagraphs("Ja, main er også ok.", ["Ja"])).toBe("Ja, main er også ok.");
  });

  it("drops a text block left empty and keeps other blocks", () => {
    expect(
      blocksWithoutShownParagraphs(
        [
          { kind: "text", text: "Blocked: the bank login needs a code from your phone." },
          { kind: "text", text: "New." },
        ],
        shown,
      ),
    ).toEqual([{ kind: "text", text: "New." }]);
  });
});

describe("shownSinceLastMessage", () => {
  it("counts only what was shown after the person's latest mid-task message", () => {
    expect(
      shownSinceLastMessage({ midTurnUserTexts: ["Ja.", "Checking main."], shownTextsFrom: 1 }),
    ).toEqual(["Checking main."]);
    expect(shownSinceLastMessage({ midTurnUserTexts: ["Ja."] })).toEqual(["Ja."]);
  });
});
