-- Account-wide image generation limits. Null keeps the product defaults (4 / 2 / 3).
ALTER TABLE "user" ADD COLUMN "mediaImageRunLimit" INTEGER;
ALTER TABLE "user" ADD COLUMN "mediaHostedImageRunLimit" INTEGER;
ALTER TABLE "user" ADD COLUMN "mediaReferenceImageLimit" INTEGER;
