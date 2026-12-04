import { describe, expect, it } from "vitest";
import { generateImageTool } from "./media-image-tool.js";

describe("generateImageTool", () => {
  it("keeps the tool description provider-agnostic and lists connected providers on the provider field", () => {
    const tool = generateImageTool({
      providers: [
        { provider: "antigravity-cli", label: "Antigravity", referenceImages: true },
        { provider: "xai", label: "xAI", referenceImages: false },
      ],
      limits: { maxImagesPerRun: 4, maxHostedImagesPerRun: 2, maxReferenceImages: 3 },
    });
    expect(tool.description).not.toContain("antigravity-cli");
    expect(tool.description).not.toContain("xai");
    expect(tool.description).toContain("Omit provider by default");
    const properties = tool.inputSchema.properties as Record<string, Record<string, unknown>>;
    expect(properties.provider?.description).toBe(
      "Connected providers: antigravity-cli (Antigravity, refs); xai (xAI, no refs).",
    );
    expect(properties.referenceArtifactIds?.maxItems).toBe(3);
  });

  it("omits referenceArtifactIds when backend config sets maxReferenceImages to 0", () => {
    const tool = generateImageTool({
      limits: { maxImagesPerRun: 4, maxHostedImagesPerRun: 2, maxReferenceImages: 0 },
    });
    const properties = tool.inputSchema.properties as Record<string, Record<string, unknown>>;
    expect(properties.referenceArtifactIds).toBeUndefined();
    expect(properties.provider?.description).toBeUndefined();
  });
});
