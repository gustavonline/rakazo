import type { MediaGenerationLimits } from "@rakazo/contracts";
import {
  MEDIA_HOSTED_IMAGE_RUN_LIMIT,
  MEDIA_IMAGE_RUN_LIMIT,
  MEDIA_REFERENCE_IMAGE_LIMIT,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";

const IMAGE_BOUND = MEDIA_IMAGE_RUN_LIMIT;
const HOSTED_BOUND = MEDIA_HOSTED_IMAGE_RUN_LIMIT;
const REFERENCE_BOUND = MEDIA_REFERENCE_IMAGE_LIMIT;

export const DEFAULT_MEDIA_GENERATION_LIMITS: MediaGenerationLimits = {
  maxImagesPerRun: IMAGE_BOUND.default,
  maxHostedImagesPerRun: HOSTED_BOUND.default,
  maxReferenceImages: REFERENCE_BOUND.default,
};

type LimitRow = {
  mediaImageRunLimit: number | null;
  mediaHostedImageRunLimit: number | null;
  mediaReferenceImageLimit: number | null;
};

function clamp(
  value: number | null | undefined,
  bound: { min: number; max: number; default: number },
) {
  if (
    value === null ||
    value === undefined ||
    !Number.isInteger(value) ||
    value < bound.min ||
    value > bound.max
  )
    return bound.default;
  return value;
}

/** Null columns and out-of-range values fall back to the defaults. Hosted never exceeds the run cap. */
export function mediaGenerationLimitsFromRow(
  row: LimitRow | null | undefined,
): MediaGenerationLimits {
  const maxImagesPerRun = clamp(row?.mediaImageRunLimit, IMAGE_BOUND);
  return {
    maxImagesPerRun,
    maxHostedImagesPerRun: Math.min(
      clamp(row?.mediaHostedImageRunLimit, HOSTED_BOUND),
      maxImagesPerRun,
    ),
    maxReferenceImages: clamp(row?.mediaReferenceImageLimit, REFERENCE_BOUND),
  };
}

type LimitClient = Pick<PrismaClient, "user">;

export async function readMediaGenerationLimits(
  prisma: LimitClient,
  userId: string,
): Promise<MediaGenerationLimits> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      mediaImageRunLimit: true,
      mediaHostedImageRunLimit: true,
      mediaReferenceImageLimit: true,
    },
  });
  return mediaGenerationLimitsFromRow(row);
}

export async function saveMediaGenerationLimits(
  prisma: LimitClient,
  userId: string,
  input: MediaGenerationLimits,
): Promise<MediaGenerationLimits> {
  const limits = mediaGenerationLimitsFromRow({
    mediaImageRunLimit: input.maxImagesPerRun,
    mediaHostedImageRunLimit: input.maxHostedImagesPerRun,
    mediaReferenceImageLimit: input.maxReferenceImages,
  });
  await prisma.user.update({
    where: { id: userId },
    data: {
      mediaImageRunLimit: limits.maxImagesPerRun,
      mediaHostedImageRunLimit: limits.maxHostedImagesPerRun,
      mediaReferenceImageLimit: limits.maxReferenceImages,
    },
  });
  return limits;
}
