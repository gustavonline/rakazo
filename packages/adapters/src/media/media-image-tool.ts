import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { MediaGenerationLimits } from "@rakazo/contracts";
import { DEFAULT_MEDIA_GENERATION_LIMITS } from "./media-limits.js";

export type ImageToolProvider = {
  provider: string;
  label: string;
  referenceImages: boolean;
};

/** The generate_image tool, with this account's limits and connected image providers filled in. */
export function generateImageTool(options?: {
  providers?: readonly ImageToolProvider[];
  limits?: MediaGenerationLimits;
}): ConnectorTool {
  const limits = options?.limits ?? DEFAULT_MEDIA_GENERATION_LIMITS;
  const providers = options?.providers ?? [];
  const connected = providers.length
    ? `Pass provider only when the user asks to compare another connected account. Connected image providers: ${providers
        .map(
          (item) =>
            `${item.provider} (${item.label}, ${item.referenceImages ? "accepts reference images" : "no reference images"})`,
        )
        .join(
          "; ",
        )}. Omit provider to use the selected image model. An unknown provider fails and is not charged to hosted credits.`
    : "Omit provider to use the selected image model.";
  const references =
    limits.maxReferenceImages > 0
      ? `Pass referenceArtifactIds, up to ${limits.maxReferenceImages} image artifact ids from this chat (shown as artifactId on earlier images), to revise an image or continue a series. A provider that cannot see reference images fails instead of ignoring them.`
      : "referenceArtifactIds is turned off for this account.";
  return {
    name: "generate_image",
    description: `Generate one image from a prompt and attach it to chat. You may call it up to ${limits.maxImagesPerRun} times in this run on the member's own accounts, and up to ${limits.maxHostedImagesPerRun} times when an image is billed to hosted credits. ${references} ${connected} The result names the provider and the new artifactId. Do not retry failed submissions automatically.`,
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", minLength: 1, maxLength: 4000 },
        referenceArtifactIds: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 200 },
          maxItems: limits.maxReferenceImages,
        },
        provider: { type: "string", minLength: 1, maxLength: 80 },
      },
      required: ["prompt"],
    },
    readOnly: false,
  };
}
