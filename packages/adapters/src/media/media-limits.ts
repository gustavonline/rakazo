import type { MediaGenerationLimits } from "@rakazo/contracts";
import {
  MEDIA_HOSTED_IMAGE_RUN_LIMIT,
  MEDIA_IMAGE_RUN_LIMIT,
  MEDIA_REFERENCE_IMAGE_LIMIT,
} from "@rakazo/contracts";

const IMAGE_BOUND = MEDIA_IMAGE_RUN_LIMIT;
const HOSTED_BOUND = MEDIA_HOSTED_IMAGE_RUN_LIMIT;
const REFERENCE_BOUND = MEDIA_REFERENCE_IMAGE_LIMIT;

export const DEFAULT_MEDIA_GENERATION_LIMITS: MediaGenerationLimits = {
  maxImagesPerRun: IMAGE_BOUND.default,
  maxHostedImagesPerRun: HOSTED_BOUND.default,
  maxReferenceImages: REFERENCE_BOUND.default,
};

function parseLimit(
  raw: string | undefined,
  bound: { min: number; max: number; default: number },
): number {
  if (!raw?.trim()) return bound.default;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < bound.min || parsed > bound.max) return bound.default;
  return parsed;
}

/**
 * Backend-configured per-run image limits. Invalid or unset values fall back to the defaults,
 * and hosted credit images never exceed the overall per-run cap.
 */
export function readMediaGenerationLimits(
  env: Record<string, string | undefined> = process.env,
): MediaGenerationLimits {
  const maxImagesPerRun = parseLimit(env.MEDIA_IMAGE_RUN_LIMIT, IMAGE_BOUND);
  return {
    maxImagesPerRun,
    maxHostedImagesPerRun: Math.min(
      parseLimit(env.MEDIA_HOSTED_IMAGE_RUN_LIMIT, HOSTED_BOUND),
      maxImagesPerRun,
    ),
    maxReferenceImages: parseLimit(env.MEDIA_REFERENCE_IMAGE_LIMIT, REFERENCE_BOUND),
  };
}
