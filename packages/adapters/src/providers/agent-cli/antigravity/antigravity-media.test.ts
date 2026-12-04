import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AdapterContext } from "@rakazo/adapter-kit";
import { MediaGenerationError } from "@rakazo/adapter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AntigravityImageHandlers, AntigravityImageSession } from "./antigravity-media.js";
import {
  ANTIGRAVITY_IMAGE_MODELS,
  AntigravityMediaGenerationProvider,
} from "./antigravity-media.js";
import { ANTIGRAVITY_APP_DATA_DIR } from "./antigravity-profiles.js";
import { ANTIGRAVITY_CLI_PROVIDER_ID } from "./provider-id.js";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const PROFILE_ID = "181664f2-d66e-4cb3-baef-8dd4f787c2b5";
const SESSION_ID = "eebf01fc-5440-452d-8d90-3dad0a18a3c5";
const SUBAGENT_ID = "b15328e7-02d0-4242-8221-ed61e7a1b510";

const context = (): AdapterContext => ({
  operationId: "op-1",
  traceId: "trace-1",
  userId: "user-1",
  spaceId: "space-1",
  signal: new AbortController().signal,
});

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("AntigravityMediaGenerationProvider", () => {
  it("runs an isolated ACP session with only invoke_subagent, refuses permissions, and returns the generated image", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "rakazo-agy-media-test-"));
    tempDirs.push(dataDir);
    const requests: Array<{ method: string; params: unknown }> = [];
    let permissionOutcome: unknown;

    let sessionCwd = "";
    const startSession = vi.fn(
      (
        _cmd: string,
        _args: readonly string[],
        opts: { cwd: string },
        handlers: AntigravityImageHandlers,
      ) => {
        sessionCwd = opts.cwd;
        const conn: AntigravityImageSession = {
          async request(method, params) {
            requests.push({ method, params });
            if (method === "initialize") return {};
            if (method === "session/new") return { sessionId: SESSION_ID };
            if (method === "session/prompt") {
              await access(join(sessionCwd, "references", "reference-1.png"));
              permissionOutcome = await handlers.onRequest("session/request_permission", {
                toolCall: { name: "run_command" },
              });
              handlers.onNotification("session/update", {
                update: {
                  sessionUpdate: "tool_call_update",
                  rawOutput: { conversationId: SUBAGENT_ID },
                },
              });
              const brainRoot = join(
                dataDir,
                "antigravity-profiles",
                PROFILE_ID,
                ANTIGRAVITY_APP_DATA_DIR,
                "brain",
              );
              const brainDir = join(brainRoot, SESSION_ID);
              const subagentDir = join(brainRoot, SUBAGENT_ID);
              await mkdir(brainDir, { recursive: true });
              await mkdir(subagentDir, { recursive: true });
              await writeFile(join(brainDir, "generated_123.png"), PNG_1X1);
              return { stopReason: "end_turn" };
            }
            return {};
          },
          stop: vi.fn(),
        };
        return conn;
      },
    );

    const provider = new AntigravityMediaGenerationProvider({
      apiKey: `${ANTIGRAVITY_CLI_PROVIDER_ID}:${PROFILE_ID}`,
      imageModel: ANTIGRAVITY_IMAGE_MODELS[0].id,
      env: { ...process.env, DATA_DIR: dataDir },
      startSession,
    });

    const image = await provider.generateImage(
      {
        prompt: "Warm minimalist coffee cup",
        referenceImages: [{ bytes: new Uint8Array(PNG_1X1), mimeType: "image/png" }],
      },
      context(),
    );

    expect(image.mimeType).toBe("image/png");
    expect(image.bytes.byteLength).toBe(PNG_1X1.byteLength);
    expect(permissionOutcome).toEqual({ outcome: { outcome: "cancelled" } });
    const sessionNew = requests.find((r) => r.method === "session/new")?.params as {
      _meta?: { antigravity?: { enabledTools?: string[] } };
    };
    expect(sessionNew._meta?.antigravity?.enabledTools).toEqual(["invoke_subagent"]);
    const prompt = requests.find((request) => request.method === "session/prompt")?.params as {
      prompt?: Array<{ type?: string }>;
    };
    const promptBlocks = prompt.prompt as
      | Array<{ type?: string; text?: string; mimeType?: string; data?: string }>
      | undefined;
    expect(promptBlocks?.map((block) => block.type)).toEqual(["text", "image"]);
    expect(promptBlocks?.[0]?.text).toContain(join(sessionCwd, "references", "reference-1.png"));
    expect(promptBlocks?.[1]).toMatchObject({
      mimeType: "image/png",
      data: PNG_1X1.toString("base64"),
    });
    const subagentDir = join(
      dataDir,
      "antigravity-profiles",
      PROFILE_ID,
      ANTIGRAVITY_APP_DATA_DIR,
      "brain",
      SUBAGENT_ID,
    );
    await expect(
      vi.waitFor(async () => {
        await expect(access(subagentDir)).rejects.toThrow();
      }),
    ).resolves.toBeUndefined();
  });

  it("maps quota messages to rate_limit and rejects malformed markers or video", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "rakazo-agy-media-test-"));
    tempDirs.push(dataDir);

    const quotaProvider = new AntigravityMediaGenerationProvider({
      apiKey: `${ANTIGRAVITY_CLI_PROVIDER_ID}:${PROFILE_ID}`,
      imageModel: ANTIGRAVITY_IMAGE_MODELS[0].id,
      env: { ...process.env, DATA_DIR: dataDir },
      startSession: (_cmd, _args, _opts, handlers) => ({
        async request(method) {
          if (method === "session/new") return { sessionId: SESSION_ID };
          if (method === "session/prompt") {
            handlers.onNotification("session/update", {
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { text: "Individual quota reached. Please upgrade." },
              },
            });
            return { stopReason: "end_turn" };
          }
          return {};
        },
        stop: vi.fn(),
      }),
    });

    await expect(quotaProvider.generateImage({ prompt: "hi" }, context())).rejects.toMatchObject({
      code: "rate_limit",
    });

    const badMarker = new AntigravityMediaGenerationProvider({
      apiKey: "not-a-profile-marker",
      imageModel: ANTIGRAVITY_IMAGE_MODELS[0].id,
    });
    await expect(badMarker.generateImage({ prompt: "hi" }, context())).rejects.toMatchObject({
      code: "authentication",
    });
    await expect(badMarker.generateVideo()).rejects.toBeInstanceOf(MediaGenerationError);
    await expect(badMarker.pollVideo()).rejects.toBeInstanceOf(MediaGenerationError);
  });
});
