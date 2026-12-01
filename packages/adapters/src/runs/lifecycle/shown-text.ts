import type { MessageBlock } from "@rakazo/contracts";

/**
 * Rakazo never shows a person the same news twice in one run: a message_user line, a posted
 * opening line or a paragraph of the final reply that repeats what this run already posted is
 * dropped. Only an exact repeat counts: the same words in the same order once case, punctuation,
 * Markdown, emoji and spacing are set aside. A line that changes even one word is new.
 */

/** Lowercased words only: Markdown, punctuation, emoji and spacing don't make a text new. */
function shownKey(text: string): string {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ");
}

/** True when `text` says word for word what `shown` already said. */
export function isRepeat(text: string, shown: string): boolean {
  if (typeof text !== "string" || typeof shown !== "string") return false;
  const key = shownKey(text);
  return key !== "" && key === shownKey(shown);
}

/** Blank lines between paragraphs. The next paragraph's own indentation stays with it. */
const PARAGRAPH_BREAK = /(\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*)/;

function paragraphsOf(text: string): string[] {
  return text
    .split(PARAGRAPH_BREAK)
    .filter((_part, index) => index % 2 === 0)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The keys of every shown message and of each of its paragraphs, built once per comparison. */
function shownKeys(shown: readonly string[]): Set<string> {
  const keys = new Set<string>();
  for (const message of shown) {
    if (typeof message !== "string") continue;
    const whole = shownKey(message);
    if (whole) keys.add(whole);
    for (const paragraph of paragraphsOf(message)) {
      const key = shownKey(paragraph);
      if (key) keys.add(key);
    }
  }
  return keys;
}

/** True when `text` repeats one of the shown messages, or one of their paragraphs, exactly. */
export function repeatsShownText(text: string, shown: readonly string[]): boolean {
  if (typeof text !== "string" || !text.trim() || shown.length === 0) return false;
  const key = shownKey(text);
  return key !== "" && shownKeys(shown).has(key);
}

/**
 * Paragraphs that are never dropped: quotes (they may quote a shown line on purpose), list items,
 * table rows and indented code. Their meaning depends on what is around them.
 */
function protectedParagraph(paragraph: string): boolean {
  return /^(?:[ \t]*(?:>|[-*+]\s|\d+[.)]\s|\|)|(?: {4}|\t))/.test(paragraph);
}

/**
 * `text` without the paragraphs that repeat what the run already showed. Text with a code fence
 * is left whole, and so are quotes, list items, tables and indented code. Kept paragraphs keep
 * their own spacing and indentation.
 */
export function withoutShownParagraphs(text: string, shown: readonly string[]): string {
  if (typeof text !== "string") return text;
  if (shown.length === 0 || !text.trim() || /```|~~~/.test(text)) return text;
  const keys = shownKeys(shown);
  if (keys.size === 0) return text;
  const parts = text.split(PARAGRAPH_BREAK);
  const kept: string[] = [];
  let dropped = false;
  for (let index = 0; index < parts.length; index += 2) {
    const paragraph = parts[index] ?? "";
    if (!paragraph.trim()) continue;
    const key = shownKey(paragraph);
    if (key && keys.has(key) && !protectedParagraph(paragraph)) {
      dropped = true;
      continue;
    }
    if (kept.length > 0) kept.push(parts[index - 1] ?? "\n\n");
    kept.push(paragraph);
  }
  if (!dropped) return text;
  // Only the blank lines around what was dropped go; a kept indented paragraph stays indented.
  return kept
    .join("")
    .replace(/^(?:[ \t]*\r?\n)+/, "")
    .trimEnd();
}

/** The reply's text blocks without repeated paragraphs; a text block left empty is dropped. */
export function blocksWithoutShownParagraphs(
  blocks: readonly MessageBlock[],
  shown: readonly string[],
): MessageBlock[] {
  if (shown.length === 0) return [...blocks];
  const result: MessageBlock[] = [];
  for (const block of blocks) {
    if (block.kind !== "text") {
      result.push(block);
      continue;
    }
    const text = withoutShownParagraphs(block.text, shown);
    if (text === block.text) result.push(block);
    else if (text.trim()) result.push({ ...block, text });
  }
  return result;
}

/**
 * What the run showed since the person's latest mid-task message. An answer to a new question
 * may be the same as an earlier one ("Ja"), so only what was posted after that message counts.
 */
export function shownSinceLastMessage(reply: {
  midTurnUserTexts: readonly string[];
  shownTextsFrom?: number;
}): string[] {
  return reply.midTurnUserTexts.slice(reply.shownTextsFrom ?? 0);
}
