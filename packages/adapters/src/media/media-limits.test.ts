import { describe, expect, it } from "vitest";
import { readMediaGenerationLimits } from "./media-limits.js";

describe("media generation limits", () => {
  it("uses 4 own-account images, 2 hosted images and 3 references by default", () => {
    expect(readMediaGenerationLimits({})).toEqual({
      maxImagesPerRun: 4,
      maxHostedImagesPerRun: 2,
      maxReferenceImages: 3,
    });
  });

  it("reads valid backend env overrides and never lets hosted credits exceed the run cap", () => {
    expect(
      readMediaGenerationLimits({
        MEDIA_IMAGE_RUN_LIMIT: "6",
        MEDIA_HOSTED_IMAGE_RUN_LIMIT: "1",
        MEDIA_REFERENCE_IMAGE_LIMIT: "0",
      }),
    ).toEqual({ maxImagesPerRun: 6, maxHostedImagesPerRun: 1, maxReferenceImages: 0 });
    expect(
      readMediaGenerationLimits({
        MEDIA_IMAGE_RUN_LIMIT: "2",
        MEDIA_HOSTED_IMAGE_RUN_LIMIT: "8",
        MEDIA_REFERENCE_IMAGE_LIMIT: "3",
      }).maxHostedImagesPerRun,
    ).toBe(2);
  });

  it("ignores values outside the allowed range or non-integers", () => {
    expect(
      readMediaGenerationLimits({
        MEDIA_IMAGE_RUN_LIMIT: "100",
        MEDIA_HOSTED_IMAGE_RUN_LIMIT: "0",
        MEDIA_REFERENCE_IMAGE_LIMIT: "abc",
      }),
    ).toEqual({ maxImagesPerRun: 4, maxHostedImagesPerRun: 2, maxReferenceImages: 3 });
  });
});
