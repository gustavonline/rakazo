import type { MessageBlock } from "@rakazo/contracts";

/**
 * Rakazo never shows a person the same news twice in one run: a message_user line, a posted
 * opening line or a paragraph of the final reply that repeats what this run already posted is
 * dropped. These helpers decide what counts as a repeat.
 */

/** Below this many words, only the same words in the same order count as a repeat. */
const NEAR_REPEAT_MIN_WORDS = 4;

/** Share of words two longer texts must have in common (Dice coefficient) to count as a repeat. */
const NEAR_REPEAT_MIN_OVERLAP = 0.85;

/** Lowercased words only: Markdown, punctuation, emoji and spacing don't make a text new. */
function shownWords(text: string): string[] {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** Words whose change turns a line into new news: numbers and negations (English and Danish). */
const NEGATIONS = new Set([
  "not",
  "no",
  "never",
  "none",
  "nothing",
  "nobody",
  "t",
  "ikke",
  "aldrig",
  "ingen",
  "intet",
  "ej",
]);

function keyWords(words: readonly string[]): string {
  return words
    .filter((word) => /\p{N}/u.test(word) || NEGATIONS.has(word))
    .sort()
    .join(" ");
}

/** True when `text` says what `shown` already said, word for word or nearly so. */
export function isNearRepeat(text: string, shown: string): boolean {
  const a = shownWords(text);
  const b = shownWords(shown);
  if (a.length === 0 || b.length === 0) return false;
  if (a.join(" ") === b.join(" ")) return true;
  if (Math.min(a.length, b.length) < NEAR_REPEAT_MIN_WORDS) return false;
  // A changed number or a negation is news, however similar the rest.
  if (keyWords(a) !== keyWords(b)) return false;
  const counts = new Map<string, number>();
  for (const word of b) counts.set(word, (counts.get(word) ?? 0) + 1);
  let common = 0;
  for (const word of a) {
    const left = counts.get(word) ?? 0;
    if (left > 0) {
      common += 1;
      counts.set(word, left - 1);
    }
  }
  return (2 * common) / (a.length + b.length) >= NEAR_REPEAT_MIN_OVERLAP;
}

const PARAGRAPH_BREAK = /(\n[ \t]*\n\s*)/;

function paragraphsOf(text: string): string[] {
  return text
    .split(PARAGRAPH_BREAK)
    .filter((_part, index) => index % 2 === 0)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** True when `text` repeats one of the shown messages, or one of their paragraphs. */
export function repeatsShownText(text: string, shown: readonly string[]): boolean {
  if (!text.trim()) return false;
  return shown.some(
    (message) =>
      isNearRepeat(text, message) ||
      paragraphsOf(message).some((paragraph) => isNearRepeat(text, paragraph)),
  );
}

/**
 * `text` without the paragraphs that repeat what the run already showed. Code blocks are kept
 * whole, and the spacing between kept paragraphs stays as written.
 */
export function withoutShownParagraphs(text: string, shown: readonly string[]): string {
  if (shown.length === 0 || !text.trim() || text.includes("```")) return text;
  const parts = text.split(PARAGRAPH_BREAK);
  const kept: string[] = [];
  let dropped = false;
  for (let index = 0; index < parts.length; index += 2) {
    const paragraph = parts[index] ?? "";
    if (paragraph.trim() && repeatsShownText(paragraph, shown)) {
      dropped = true;
      continue;
    }
    if (!paragraph.trim()) continue;
    if (kept.length > 0) kept.push(parts[index - 1] ?? "\n\n");
    kept.push(paragraph);
  }
  if (!dropped) return text;
  return kept.join("").trim();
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
