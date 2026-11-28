import type { AdapterContext, MediaReferenceImage } from "@rakazo/adapter-kit";
import { isAttachmentImageMimeType } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { prepareImageForModel } from "./tool-result-image.js";

const REFERENCE_MIME_TYPES = new Set<MediaReferenceImage["mimeType"]>([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

type ArtifactReader = {
  get(storageKey: string, context: AdapterContext): Promise<Uint8Array>;
};

/** Ids the model sent, in order, without duplicates. */
export function referenceArtifactIds(
  value: unknown,
  max: number,
): { ids: string[] } | { error: string } {
  if (value === undefined || value === null) return { ids: [] };
  if (!Array.isArray(value)) {
    return { error: "referenceArtifactIds must be an array of image artifact ids from this chat." };
  }
  if (value.length > max) return { error: `At most ${max} reference images.` };
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length < 1 || item.length > 200) {
      return { error: "referenceArtifactIds must be image artifact ids from this chat." };
    }
    if (!ids.includes(item)) ids.push(item);
  }
  return { ids };
}

/**
 * Load reference images the bot named. An id from another bot, space or group is the same
 * answer as a missing id, so a guessed id reveals nothing.
 */
export async function loadReferenceImages(options: {
  ids: readonly string[];
  prisma: Pick<PrismaClient, "artifact">;
  artifacts: ArtifactReader;
  run: { spaceId: string; userId: string; botId: string };
  groupId: string | null;
  context: AdapterContext;
}): Promise<{ images: MediaReferenceImage[] } | { error: string }> {
  if (!options.ids.length) return { images: [] };
  const rows = await options.prisma.artifact.findMany({
    where: {
      id: { in: [...options.ids] },
      spaceId: options.run.spaceId,
      userId: options.run.userId,
      botId: options.run.botId,
      ...(options.groupId
        ? { OR: [{ groupId: options.groupId }, { groupId: null }] }
        : { groupId: null }),
    },
    select: { id: true, mimeType: true, storageKey: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const images: MediaReferenceImage[] = [];
  for (const id of options.ids) {
    const row = byId.get(id);
    if (!row || !isAttachmentImageMimeType(row.mimeType)) {
      return { error: "A reference image is not available in this chat." };
    }
    let bytes: Uint8Array;
    try {
      bytes = await options.artifacts.get(row.storageKey, options.context);
    } catch (error) {
      if (options.context.signal.aborted) throw error;
      return { error: "A reference image is not available in this chat." };
    }
    const prepared = await prepareImageForModel(bytes, row.mimeType);
    if (
      !prepared ||
      !REFERENCE_MIME_TYPES.has(prepared.mimeType as MediaReferenceImage["mimeType"])
    ) {
      return { error: "Reference images must be PNG, JPEG or WebP." };
    }
    images.push({
      bytes: prepared.data,
      mimeType: prepared.mimeType as MediaReferenceImage["mimeType"],
    });
  }
  return { images };
}
