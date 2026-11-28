import { describe, expect, it } from "vitest";
import { mediaGenerationLimitsFromRow } from "./media-limits.js";

describe("media generation limits", () => {
  it("uses 4 own-account images, 2 hosted images and 3 references when nothing is saved", () => {
    expect(mediaGenerationLimitsFromRow(null)).toEqual({
      maxImagesPerRun: 4,
      maxHostedImagesPerRun: 2,
      maxReferenceImages: 3,
    });
  });

  it("keeps a saved choice and never lets hosted credits exceed the run cap", () => {
    expect(
      mediaGenerationLimitsFromRow({
        mediaImageRunLimit: 6,
        mediaHostedImageRunLimit: 1,
        mediaReferenceImageLimit: 0,
      }),
    ).toEqual({ maxImagesPerRun: 6, maxHostedImagesPerRun: 1, maxReferenceImages: 0 });
    expect(
      mediaGenerationLimitsFromRow({
        mediaImageRunLimit: 2,
        mediaHostedImageRunLimit: 8,
        mediaReferenceImageLimit: 3,
      }).maxHostedImagesPerRun,
    ).toBe(2);
  });

  it("ignores values outside the allowed range", () => {
    expect(
      mediaGenerationLimitsFromRow({
        mediaImageRunLimit: 100,
        mediaHostedImageRunLimit: 0,
        mediaReferenceImageLimit: -1,
      }),
    ).toEqual({ maxImagesPerRun: 4, maxHostedImagesPerRun: 2, maxReferenceImages: 3 });
  });
});
