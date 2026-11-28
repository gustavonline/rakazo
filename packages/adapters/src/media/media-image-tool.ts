import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { MediaGenerationLimits } from "@rakazo/contracts";
import { DEFAULT_MEDIA_GENERATION_LIMITS } from "./media-limits.js";

export type ImageToolProvider = {
  provider: string;
  label: string;
  referenceImages: boolean;
};

const GENERATE_IMAGE_DESCRIPTION =
  "Generate one image from a standalone prompt and attach it to chat. " +
  "Omit provider by default to use this bot's provider when supported, else the fallback. " +
  "Pass provider only when the user names one; if they ask to compare or try multiple providers without naming which and more than one is available, ask which ones instead of calling all. " +
  "Use the same prompt and referenceArtifactIds when comparing. " +
  "Pass referenceArtifactIds from this chat only when editing, continuing, or making a variation of an existing image here; omit for a new concept. " +
  "Never guess an id. If a requested reference is not in this chat or the chosen provider does not accept reference images, tell the user instead of silently generating from scratch. " +
  "Do not retry failed calls automatically.";

/** The generate_image tool, with this run's backend limits and connected image providers in its schema. */
export function generateImageTool(options?: {
  providers?: readonly ImageToolProvider[];
  limits?: MediaGenerationLimits;
}): ConnectorTool {
  const limits = options?.limits ?? DEFAULT_MEDIA_GENERATION_LIMITS;
  const providers = options?.providers ?? [];
  const providerProperty = providers.length
    ? {
        type: "string",
        minLength: 1,
        maxLength: 80,
        description: `Connected providers: ${providers
          .map(
            (item) =>
              `${item.provider} (${item.label}, ${item.referenceImages ? "refs" : "no refs"})`,
          )
          .join("; ")}.`,
      }
    : { type: "string", minLength: 1, maxLength: 80 };
  return {
    name: "generate_image",
    description: GENERATE_IMAGE_DESCRIPTION,
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", minLength: 1, maxLength: 4000 },
        ...(limits.maxReferenceImages > 0
          ? {
              referenceArtifactIds: {
                type: "array",
                items: { type: "string", minLength: 1, maxLength: 200 },
                maxItems: limits.maxReferenceImages,
              },
            }
          : {}),
        provider: providerProperty,
      },
      required: ["prompt"],
    },
    readOnly: false,
  };
}
