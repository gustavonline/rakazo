import { spawn } from "node:child_process";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { createInterface } from "node:readline";
import type {
  AdapterContext,
  GeneratedMedia,
  MediaGenerationInput,
  MediaGenerationProvider,
  MediaVideoJob,
} from "@rakazo/adapter-kit";
import { MediaGenerationError } from "@rakazo/adapter-kit";
import { ATTACHMENT_MAX_BYTES } from "@rakazo/contracts";
import { deadlineSignal } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging";
import { cliEnv, stopProcessTree } from "../../../cli-models/cli-process.js";
import { detectImageMimeType } from "../../../media/image-mime-type.js";
import { checkMediaModelId } from "../../../media/images-api.js";
import {
  GENERATED_IMAGE_MIME_TYPES,
  mediaPromptSchema,
  UNKNOWN_MODEL_PRICES,
  validateGeneratedMedia,
} from "../../../media/media-generation-provider.js";
import {
  ANTIGRAVITY_APP_DATA_DIR,
  acquireAntigravityProfile,
  antigravityProfileArgs,
  antigravityProfileDir,
  antigravityProfileEnv,
  isAntigravityProfileId,
} from "./antigravity-profiles.js";
import { ANTIGRAVITY_CLI_PROVIDER_ID } from "./provider-id.js";

const IMAGE_DEADLINE_MS = 180_000;
const SESSION_ID_PATTERN = /^[0-9a-f-]{8,64}$/i;
const SUBAGENT_CONVERSATION_ID_PATTERN = /"conversationId"\s*:\s*"([0-9a-f-]{8,64})"/gi;
const IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp)$/i;
const METHOD_NOT_FOUND = -32601;

/** The Antigravity CLI image model offered through connected Antigravity accounts. */
export const ANTIGRAVITY_IMAGE_MODELS = [
  { id: "antigravity-image", label: "Antigravity Image" },
] as const;

export interface AntigravityImageSession {
  request(method: string, params: unknown): Promise<Record<string, unknown>>;
  stop(): void;
}

export interface AntigravityImageHandlers {
  onNotification(method: string, params: Record<string, unknown>): void;
  onRequest(method: string, params: Record<string, unknown>): Promise<unknown>;
}

type RpcMessage = {
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { message?: unknown };
};

function startAntigravityImageSession(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string> },
  handlers: AntigravityImageHandlers,
): AntigravityImageSession {
  const child = spawn(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: process.platform !== "win32",
    windowsHide: true,
  });
  let nextId = 1;
  let closed = false;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();

  const failAll = (error: Error) => {
    if (closed) return;
    closed = true;
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };

  const writeJson = (payload: Record<string, unknown>) => {
    if (!closed && child.stdin.writable) {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    }
  };

  const rl = createInterface({ input: child.stdout, crlfDelay: Number.POSITIVE_INFINITY });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: RpcMessage;
    try {
      msg = JSON.parse(trimmed) as RpcMessage;
    } catch {
      return;
    }
    if (typeof msg.method === "string") {
      const params =
        msg.params && typeof msg.params === "object" ? (msg.params as Record<string, unknown>) : {};
      if (msg.id !== undefined && msg.id !== null) {
        const id = msg.id;
        void handlers
          .onRequest(msg.method, params)
          .then((result) => writeJson({ jsonrpc: "2.0", id, result }))
          .catch((error: unknown) =>
            writeJson({
              jsonrpc: "2.0",
              id,
              error: {
                code: METHOD_NOT_FOUND,
                message: error instanceof Error ? error.message : "Request refused",
              },
            }),
          );
      } else {
        handlers.onNotification(msg.method, params);
      }
      return;
    }
    if (typeof msg.id === "number") {
      const waiter = pending.get(msg.id);
      if (!waiter) return;
      pending.delete(msg.id);
      if (msg.error) {
        waiter.reject(
          new Error(typeof msg.error.message === "string" ? msg.error.message : "ACP error"),
        );
      } else {
        waiter.resolve(msg.result ?? {});
      }
    }
  });

  child.on("error", (error) => failAll(error));
  child.on("exit", (code) =>
    failAll(new Error(`Antigravity CLI exited unexpectedly (${code ?? "signal"})`)),
  );

  return {
    request(method: string, params: unknown): Promise<Record<string, unknown>> {
      if (closed) return Promise.reject(new Error("Antigravity CLI session is closed"));
      const id = nextId++;
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
        writeJson({ jsonrpc: "2.0", id, method, params });
      });
    },
    stop() {
      rl.close();
      stopProcessTree(child);
      failAll(new Error("Antigravity CLI session stopped"));
    },
  };
}

function parseProfileIdFromMarker(marker: string): string {
  const prefix = `${ANTIGRAVITY_CLI_PROVIDER_ID}:`;
  if (!marker.startsWith(prefix)) throw new MediaGenerationError("authentication");
  const profileId = marker.slice(prefix.length);
  if (!isAntigravityProfileId(profileId)) throw new MediaGenerationError("authentication");
  return profileId;
}

const REFERENCE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

async function writeReferenceImages(
  cwd: string,
  references: MediaGenerationInput["referenceImages"],
): Promise<string[]> {
  if (!references?.length) return [];
  const refDir = join(cwd, "references");
  await mkdir(refDir, { recursive: true, mode: 0o700 });
  const paths: string[] = [];
  for (let i = 0; i < references.length; i++) {
    const image = references[i]!;
    const ext = REFERENCE_EXTENSIONS[image.mimeType] ?? "png";
    const filePath = join(refDir, `reference-${i + 1}.${ext}`);
    await writeFile(filePath, image.bytes, { mode: 0o600 });
    paths.push(filePath);
  }
  return paths;
}

function antigravityImagePrompt(
  prompt: string,
  references: MediaGenerationInput["referenceImages"],
  referencePaths: readonly string[],
): Array<Record<string, string>> {
  const referenceNote = referencePaths.length
    ? ` Reference image file ${referencePaths.length === 1 ? "path" : "paths"} on disk: ${referencePaths.join(", ")}. Pass ${referencePaths.length === 1 ? "that exact reference file path" : "those exact reference file paths"} to the image-generator subagent so it edits or continues ${referencePaths.length === 1 ? "that image" : "those images"}, keeping everything the prompt does not ask to change.`
    : "";
  const blocks: Array<Record<string, string>> = [
    {
      type: "text",
      text: `Invoke the image-generator subagent once to generate exactly one image for this prompt: ${JSON.stringify(prompt)}.${referenceNote} Tell the subagent to generate a single image only (no variations, no retries, no secondary assets) and return immediately. Do not run any commands, do not read or copy files; stop as soon as the image-generator subagent finishes.`,
    },
  ];
  for (const image of references ?? []) {
    blocks.push({
      type: "image",
      mimeType: image.mimeType,
      data: Buffer.from(image.bytes).toString("base64"),
    });
  }
  return blocks;
}

function classifyFailureFromMessage(message: string): MediaGenerationError["code"] {
  if (/quota|rate.?limit|too many requests|limit reached/i.test(message)) return "rate_limit";
  if (/sign in|login|unauthorized|forbidden|authentication|token/i.test(message)) {
    return "authentication";
  }
  return "provider_failure";
}

async function readGeneratedImageFromDir(dir: string): Promise<GeneratedMedia | undefined> {
  let rootReal: string;
  let names: string[];
  try {
    rootReal = await realpath(dir);
    names = await readdir(rootReal);
  } catch {
    return undefined;
  }
  const candidates: Array<{ path: string; mtimeMs: number; size: number }> = [];
  for (const name of names) {
    if (!IMAGE_FILE_PATTERN.test(name)) continue;
    const candidate = join(rootReal, name);
    try {
      const stat = await lstat(candidate);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const real = await realpath(candidate);
      if (!real.startsWith(`${rootReal}${sep}`)) continue;
      candidates.push({ path: real, mtimeMs: stat.mtimeMs, size: stat.size });
    } catch {}
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const newest = candidates[0];
  if (!newest) return undefined;
  if (newest.size > ATTACHMENT_MAX_BYTES) throw new MediaGenerationError("output_limit");
  const bytes = new Uint8Array(await readFile(newest.path));
  const mimeType = detectImageMimeType(bytes);
  if (!mimeType || !GENERATED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new MediaGenerationError("provider_failure");
  }
  const output = { bytes, mimeType } as GeneratedMedia;
  validateGeneratedMedia(output, "image");
  return output;
}

/**
 * Image generation through a connected Antigravity CLI profile (`agy acp`), invoking only the
 * built-in `image-generator` subagent with all permission requests unconditionally refused.
 */
export class AntigravityMediaGenerationProvider implements MediaGenerationProvider {
  readonly id = ANTIGRAVITY_CLI_PROVIDER_ID;
  readonly capabilities = { images: true, video: false, offline: false, referenceImages: true };
  readonly prices = { imageMicros: UNKNOWN_MODEL_PRICES.imageMicros, videoMicros: 0 };

  constructor(
    private readonly options: {
      apiKey: string;
      imageModel: string;
      env?: NodeJS.ProcessEnv;
      startSession?: typeof startAntigravityImageSession;
    },
  ) {
    checkMediaModelId(options.imageModel);
  }

  async generateImage(
    input: MediaGenerationInput,
    context: AdapterContext,
  ): Promise<GeneratedMedia> {
    const parsed = mediaPromptSchema.safeParse(input);
    if (!parsed.success) throw new MediaGenerationError("invalid_input");
    context.signal.throwIfAborted();

    const env = this.options.env ?? process.env;
    const profileId = parseProfileIdFromMarker(this.options.apiKey);
    const profileDir = antigravityProfileDir(profileId, env);
    const releaseProfile = acquireAntigravityProfile(profileId, env);
    const cwd = await mkdtemp(join(tmpdir(), "rakazo-agy-img-"));
    const signal = deadlineSignal(IMAGE_DEADLINE_MS, context.signal);

    let assistantText = "";
    let sessionId: string | undefined;
    const subagentSessionIds = new Set<string>();
    let conn: AntigravityImageSession | undefined;
    const onAbort = () => conn?.stop();
    signal.addEventListener("abort", onAbort, { once: true });

    try {
      const start = this.options.startSession ?? startAntigravityImageSession;
      conn = start(
        "agy",
        antigravityProfileArgs(profileDir),
        { cwd, env: antigravityProfileEnv(profileDir, cliEnv(env)) },
        {
          onNotification(method, params) {
            if (method !== "session/update") return;
            const update = (params.update ?? params) as Record<string, unknown>;
            if (update.sessionUpdate === "tool_call_update") {
              const serialized = JSON.stringify(update);
              for (const match of serialized.matchAll(SUBAGENT_CONVERSATION_ID_PATTERN)) {
                const candidate = match[1];
                if (candidate && SESSION_ID_PATTERN.test(candidate)) {
                  subagentSessionIds.add(candidate);
                }
              }
              return;
            }
            if (update.sessionUpdate !== "agent_message_chunk") return;
            const content = update.content as Record<string, unknown> | undefined;
            if (typeof content?.text === "string") assistantText += content.text;
          },
          async onRequest(method) {
            // Never approve host shell, file, or other permission requests during image generation.
            if (method === "session/request_permission") {
              return { outcome: { outcome: "cancelled" } };
            }
            throw new Error(`Unsupported ACP request during image generation: ${method}`);
          },
        },
      );

      await conn.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      });

      const session = await conn.request("session/new", {
        cwd,
        mcpServers: [],
        _meta: {
          antigravity: {
            enabledTools: ["invoke_subagent"],
            eagerMcpServers: [],
          },
        },
      });
      if (typeof session.sessionId !== "string" || !SESSION_ID_PATTERN.test(session.sessionId)) {
        throw new MediaGenerationError("provider_failure");
      }
      sessionId = session.sessionId;

      const referencePaths = await writeReferenceImages(cwd, input.referenceImages);
      await conn.request("session/prompt", {
        sessionId,
        prompt: antigravityImagePrompt(parsed.data.prompt, input.referenceImages, referencePaths),
      });

      const brainRoot = join(profileDir, ANTIGRAVITY_APP_DATA_DIR, "brain");
      const outputDirs = [
        join(brainRoot, sessionId),
        ...[...subagentSessionIds].map((id) => join(brainRoot, id)),
        cwd,
      ];
      let image: GeneratedMedia | undefined;
      for (const dir of outputDirs) {
        image = await readGeneratedImageFromDir(dir);
        if (image) break;
      }
      if (!image) {
        throw new MediaGenerationError(classifyFailureFromMessage(assistantText));
      }
      return image;
    } catch (error) {
      context.signal.throwIfAborted();
      if (error instanceof MediaGenerationError) throw error;
      throw new MediaGenerationError(
        classifyFailureFromMessage(
          `${assistantText} ${error instanceof Error ? error.message : ""}`,
        ),
      );
    } finally {
      signal.removeEventListener("abort", onAbort);
      conn?.stop();
      const brainSessionIds = new Set<string>(subagentSessionIds);
      if (sessionId) brainSessionIds.add(sessionId);
      for (const id of brainSessionIds) {
        const brainDir = join(profileDir, ANTIGRAVITY_APP_DATA_DIR, "brain", id);
        void bestEffort(
          "clean antigravity image session",
          rm(brainDir, { recursive: true, force: true }),
        );
      }
      void bestEffort(
        "clean antigravity image temp dir",
        rm(cwd, { recursive: true, force: true }),
      );
      void bestEffort("release antigravity image profile", releaseProfile());
    }
  }

  async generateVideo(): Promise<MediaVideoJob> {
    throw new MediaGenerationError("unsupported");
  }

  async pollVideo(): Promise<MediaVideoJob> {
    throw new MediaGenerationError("unsupported");
  }
}
