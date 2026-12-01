import type { AgentRunRequest, ConnectorTool } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { noteCatalogResolution } from "../../mcp/verbatim-mcp-result.js";
import { serializeTurnCheckpoint } from "../../runs/turn/turn-checkpoint.js";
import { PiAgentRuntime } from "./pi-runtime.js";

// "Keep tool results whole" for a catalog call by bare tool name ("notion-fetch") rests on which
// server the catalog resolved the id to. These tests check that the record survives into a later
// run's history and into a paused turn's resume, where the call is not made again.

type WireMessage = { role: string; content: unknown; tool_call_id?: string };

const EXECUTE = "connectors_execute_tool";
const NOTION = "srv_notion";
const PAGE = `Notion page start. ${"Paragraph of the page. ".repeat(1_200)}Notion page end.`;

const completionsReply = () =>
  new Response(
    `data: ${JSON.stringify({ id: "fixture", choices: [{ index: 0, delta: { role: "assistant", content: "Ok." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );

const model = {
  provider: "openai-compatible",
  id: "fixture",
  baseUrl: "http://127.0.0.1:9/v1",
  allowPrivateEndpoint: true,
  // Small enough that older results do not all fit whole next to the recent ones.
  contextWindow: 20_000,
  maxTokens: 1024,
} as const;

const tool = (name: string): ConnectorTool => ({
  name,
  description: `${name} tool`,
  inputSchema: { type: "object", properties: {}, additionalProperties: true },
  readOnly: true,
});
const TOOLS = [tool(EXECUTE), tool("shell")];

const servers = (): NonNullable<AgentRunRequest["verbatimMcpServers"]> => ({
  ids: [NOTION],
  slugs: ["integration-cb71c2ab"],
});

/** A fetch by bare name, then four later shell steps, so the page is an older read result. */
function stepsAfterPrompt(lastCallId?: string) {
  const call = (id: string, name: string, args: Record<string, unknown>) => ({
    role: "assistant",
    content: [{ type: "toolCall", id, name, arguments: args }],
    api: "openai-completions",
    provider: "openai-compatible",
    model: "fixture",
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: "toolUse",
    timestamp: 1,
  });
  const result = (id: string, name: string, text: string) => ({
    role: "toolResult",
    toolCallId: id,
    toolName: name,
    content: [{ type: "text", text }],
    isError: false,
    timestamp: 1,
  });
  const shell = `${"build output line\n".repeat(400)}done`;
  return [
    call("fetch-1", EXECUTE, { id: "notion-fetch", arguments: { id: "page-1" } }),
    result("fetch-1", EXECUTE, PAGE),
    ...[1, 2, 3, 4].flatMap((n) => [
      call(`shell-${n}`, "shell", { command: `step ${n}` }),
      result(`shell-${n}`, "shell", shell),
    ]),
    ...(lastCallId ? [call(lastCallId, "shell", { command: "last" })] : []),
  ];
}

async function wire(overrides: Partial<AgentRunRequest>) {
  let body: { messages: WireMessage[] } | undefined;
  const runtime = new PiAgentRuntime({
    modelFetch: async (_input, init) => {
      body = JSON.parse(String(init?.body));
      return completionsReply();
    },
  });
  for await (const _event of runtime.run(
    {
      botId: "bot",
      threadId: "thread",
      runId: `run-${Math.random()}`,
      prompt: "What did the page say?",
      instructions: "Answer briefly.",
      history: [],
      tools: TOOLS,
      model,
      ...overrides,
    },
    {
      operationId: "verbatim-history-test",
      traceId: "verbatim-history-test",
      spaceId: "space",
      userId: "user",
      signal: new AbortController().signal,
    },
  )) {
    // exhaust runtime
  }
  if (!body) throw new Error("The provider was not called");
  return body;
}

const fetchedPage = (body: { messages: WireMessage[] }) => {
  const message = body.messages.find(
    (message) => message.role === "tool" && message.tool_call_id === "fetch-1",
  );
  if (!message) throw new Error("The page result was not sent");
  return typeof message.content === "string"
    ? message.content
    : (message.content as Array<{ text?: string }>).map((part) => part.text ?? "").join("");
};

describe("whole results of catalog calls by bare tool name", () => {
  const history = (catalogServers?: [string, string][]): AgentRunRequest["history"] => [
    { id: "m1", role: "user", content: "Fetch the Notion page." },
    {
      id: "m2",
      role: "assistant",
      content: "Fetched it.",
      transcript: JSON.stringify({
        version: 1,
        represents: ["m1"],
        prompt: { at: 0, id: "m1" },
        messages: [
          { role: "user", content: "Fetch the Notion page.", timestamp: 1 },
          ...stepsAfterPrompt(),
          {
            role: "assistant",
            content: [{ type: "text", text: "Fetched it." }],
            api: "openai-completions",
            provider: "openai-compatible",
            model: "fixture",
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
            stopReason: "stop",
            timestamp: 1,
          },
        ],
        ...(catalogServers ? { catalogServers } : {}),
      }),
    },
  ];

  it("keeps an earlier turn's result whole in a later run from the turn's stored record", async () => {
    const shortened = fetchedPage(
      await wire({ history: history(), verbatimMcpServers: servers() }),
    );
    expect(shortened.length).toBeLessThan(PAGE.length);

    const verbatimMcpServers = servers();
    const whole = fetchedPage(
      await wire({ history: history([["notion-fetch", NOTION]]), verbatimMcpServers }),
    );
    expect(whole).toBe(PAGE);
    expect([...(verbatimMcpServers.resolvedCatalogIds ?? [])]).toEqual([["notion-fetch", NOTION]]);
  });

  it("does not keep it whole once the server no longer asks for it, or it reached another", async () => {
    const off = fetchedPage(
      await wire({
        history: history([["notion-fetch", NOTION]]),
        verbatimMcpServers: { ids: ["srv_other"], slugs: ["other"] },
      }),
    );
    expect(off.length).toBeLessThan(PAGE.length);
    const elsewhere = fetchedPage(
      await wire({
        history: history([["notion-fetch", "srv_docs"]]),
        verbatimMcpServers: servers(),
      }),
    );
    expect(elsewhere.length).toBeLessThan(PAGE.length);
  });

  it("keeps the result whole after a pause, from the record in the turn's checkpoint", async () => {
    const checkpoint = (catalogServers?: [string, string][]) =>
      serializeTurnCheckpoint({
        version: 1,
        provider: model.provider,
        model: model.id,
        systemPrompt: "Answer briefly.",
        pendingToolCallId: "last",
        executionMode: "sequential",
        messages: [
          { role: "user", content: "What did the page say?", timestamp: 1 },
          ...stepsAfterPrompt("last"),
        ] as never,
        ...(catalogServers ? { catalogServers } : {}),
      });
    const executeTool = vi.fn(async () => ({ ok: true }));

    const shortened = fetchedPage(
      await wire({ turnCheckpoint: checkpoint(), executeTool, verbatimMcpServers: servers() }),
    );
    expect(shortened.length).toBeLessThan(PAGE.length);

    const whole = fetchedPage(
      await wire({
        turnCheckpoint: checkpoint([["notion-fetch", NOTION]]),
        executeTool,
        verbatimMcpServers: servers(),
      }),
    );
    expect(whole).toBe(PAGE);
    // The pending call ran again on resume; the fetch before the pause did not.
    expect(executeTool).toHaveBeenCalledTimes(2);
    expect(executeTool.mock.calls.every((call) => (call as unknown[])[0] === "shell")).toBe(true);
  });

  it("stores the record with the turn and in its checkpoints", async () => {
    const toolCall = (id: string, name: string, args: Record<string, unknown>) =>
      new Response(
        `data: ${JSON.stringify({
          id: "fixture",
          choices: [
            {
              index: 0,
              delta: {
                role: "assistant",
                tool_calls: [
                  {
                    index: 0,
                    id,
                    type: "function",
                    function: { name, arguments: JSON.stringify(args) },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        })}\n\ndata: [DONE]\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      );
    const replies = [
      () => toolCall("fetch-1", EXECUTE, { id: "notion-fetch", arguments: { id: "page-1" } }),
      () => toolCall("search-1", EXECUTE, { id: "search", arguments: {} }),
      () => toolCall("shell-1", "shell", { command: "ls" }),
      completionsReply,
    ];
    const verbatimMcpServers = servers();
    // The executor notes each resolution as it runs the call, as run-tool-request does.
    const executeTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === EXECUTE)
        noteCatalogResolution(verbatimMcpServers, args, {
          connectorId: "mcp",
          resourceId: args.id === "search" ? "srv_docs" : NOTION,
        });
      return name === EXECUTE && args.id === "notion-fetch" ? { page: PAGE } : { ok: true };
    });
    const checkpoints: string[] = [];
    const transcripts: string[] = [];
    const runtime = new PiAgentRuntime({
      modelFetch: async () => replies.shift()!(),
    });
    for await (const _event of runtime.run(
      {
        botId: "bot",
        threadId: "thread",
        runId: "run-store",
        prompt: "Fetch the page.",
        sourceMessageId: "m1",
        instructions: "Answer briefly.",
        history: [{ id: "m1", role: "user", content: "Fetch the page." }],
        tools: TOOLS,
        model,
        executeTool,
        verbatimMcpServers,
        onCheckpoint: async (capture) => {
          checkpoints.push(capture());
        },
        onTranscript: (transcript) => transcripts.push(transcript),
      },
      {
        operationId: "verbatim-store-test",
        traceId: "verbatim-store-test",
        spaceId: "space",
        userId: "user",
        signal: new AbortController().signal,
      },
    )) {
      // exhaust runtime
    }

    expect(executeTool).toHaveBeenCalledTimes(3);
    // Each checkpoint holds what was resolved before its call.
    expect(checkpoints.map((checkpoint) => JSON.parse(checkpoint).catalogServers)).toEqual([
      undefined,
      [["notion-fetch", NOTION]],
      [
        ["notion-fetch", NOTION],
        ["search", "srv_docs"],
      ],
    ]);
    expect(transcripts).toHaveLength(1);
    expect(JSON.parse(transcripts[0]!).catalogServers).toEqual([
      ["notion-fetch", NOTION],
      ["search", "srv_docs"],
    ]);
  });
});
