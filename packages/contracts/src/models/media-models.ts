import { z } from "zod";
import { Id } from "../ids.js";

/** Which media a chosen model makes; stored beside the model roles, one choice each. */
export const MediaModelRoleSchema = z.enum(["image", "video"]);
export type MediaModelRole = z.infer<typeof MediaModelRoleSchema>;

export const MediaModelChoiceSchema = z.object({
  credentialId: Id,
  modelId: z.string().min(1).max(200),
});
export type MediaModelChoice = z.infer<typeof MediaModelChoiceSchema>;

/** A model one connection makes; `provider` and `modelId` are how its usage is recorded. */
export const MediaModelOptionSchema = MediaModelChoiceSchema.extend({
  label: z.string(),
  provider: z.string(),
  connectionLabel: z.string(),
});
export type MediaModelOption = z.infer<typeof MediaModelOptionSchema>;

/**
 * The models the member's own connections offer for one kind of media, and the one bots use:
 * the chosen one, else the newest connection's default. No options means the deployment's.
 */
export const MediaModelRoleViewSchema = z.object({
  options: z.array(MediaModelOptionSchema),
  selected: MediaModelChoiceSchema.nullable(),
  /** True when the member explicitly pinned a primary model; false when bots match their own provider first. */
  pinned: z.boolean().optional(),
  /** Explicit first-choice model; null means each bot uses its own provider first. */
  primary: MediaModelChoiceSchema.nullable().optional(),
  /** Ordered fallback models tried when the first choice (or bot's own provider) cannot make this media. */
  backups: z.array(MediaModelChoiceSchema).optional(),
});
export type MediaModelRoleView = z.infer<typeof MediaModelRoleViewSchema>;

/** How many images one run may make on the member's own connections. */
export const MEDIA_IMAGE_RUN_LIMIT = { min: 1, max: 12, default: 4 } as const;
/** How many of those may be billed to hosted credits. */
export const MEDIA_HOSTED_IMAGE_RUN_LIMIT = { min: 1, max: 8, default: 2 } as const;
/** How many earlier images one generate_image call may use as references. */
export const MEDIA_REFERENCE_IMAGE_LIMIT = { min: 0, max: 6, default: 3 } as const;

export const MediaGenerationLimitsSchema = z.object({
  maxImagesPerRun: z.number().int().min(MEDIA_IMAGE_RUN_LIMIT.min).max(MEDIA_IMAGE_RUN_LIMIT.max),
  maxHostedImagesPerRun: z
    .number()
    .int()
    .min(MEDIA_HOSTED_IMAGE_RUN_LIMIT.min)
    .max(MEDIA_HOSTED_IMAGE_RUN_LIMIT.max),
  maxReferenceImages: z
    .number()
    .int()
    .min(MEDIA_REFERENCE_IMAGE_LIMIT.min)
    .max(MEDIA_REFERENCE_IMAGE_LIMIT.max),
});
export type MediaGenerationLimits = z.infer<typeof MediaGenerationLimitsSchema>;

export const MediaModelsViewSchema = z.object({
  image: MediaModelRoleViewSchema,
  video: MediaModelRoleViewSchema,
});
export type MediaModelsView = z.infer<typeof MediaModelsViewSchema>;
