import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { catalogExecuteToolName } from "../approvals/approval-effect.js";
import { GROUP_SEPARATORS } from "../tools/lazy-tool-catalog.js";

/** Servers whose tool results must stay whole. Ids cover catalog ids; slugs cover tool names. */
export type VerbatimMcpServers = NonNullable<AgentRunRequest["verbatimMcpServers"]>;

const CATALOG_EXECUTE = catalogExecuteToolName("mcp");
// builtin.tool-definition.ts names it too; importing that module here would make an import cycle.
const USE_TOOL = "use_tool";

export function toolCallIdentity(
  call: unknown,
  fallbackName?: string,
): { name?: string; arguments?: unknown } {
  if (!call || typeof call !== "object") return { name: fallbackName };
  const record = call as { name?: unknown; arguments?: unknown };
  return {
    name: typeof record.name === "string" ? record.name : fallbackName,
    arguments: record.arguments,
  };
}

function catalogCallId(args: unknown): string {
  return args && typeof args === "object" && "id" in args && typeof args.id === "string"
    ? args.id.trim()
    : "";
}

/**
 * Notes which MCP server this chat's catalog call `args` resolved to. The catalog also accepts a
 * bare tool name ("notion-fetch") and one qualified by the server's name ("Notion:notion-fetch"),
 * which name no server id or slug, so only the resolution can tie them to a server. The newest
 * resolution of an id wins, so an id that later reaches a server that may be shortened is no
 * longer kept whole.
 */
export function noteCatalogResolution(
  servers: VerbatimMcpServers | undefined,
  args: unknown,
  route: { connectorId?: string; resourceId?: string } | undefined,
): void {
  if (!servers || route?.connectorId !== "mcp" || !route.resourceId) return;
  const id = catalogCallId(args);
  if (!id) return;
  servers.resolvedCatalogIds ??= new Map();
  servers.resolvedCatalogIds.set(id, route.resourceId);
}

/**
 * Adds resolutions recorded earlier in the chat, oldest first: earlier turns' stored records, then
 * a paused turn's checkpoint. A later record of an id wins, and one this run made itself always
 * does, so seeding again changes nothing.
 */
export function seedCatalogResolutions(
  servers: VerbatimMcpServers | undefined,
  resolutions: Iterable<readonly [id: string, serverId: string]> | undefined,
): void {
  if (!servers || !resolutions) return;
  const latest = new Map<string, string>();
  for (const entry of resolutions) {
    const [id, serverId] = Array.isArray(entry) ? entry : [];
    if (typeof id !== "string" || typeof serverId !== "string" || !id.trim() || !serverId) continue;
    latest.delete(id.trim());
    latest.set(id.trim(), serverId);
  }
  for (const [id, serverId] of latest) {
    servers.resolvedCatalogIds ??= new Map();
    if (!servers.resolvedCatalogIds.has(id)) servers.resolvedCatalogIds.set(id, serverId);
  }
}

/** The recorded resolutions of the catalog ids `messages` call, to store with them. */
export function catalogResolutionsFor(
  servers: VerbatimMcpServers | undefined,
  messages: readonly unknown[],
): [id: string, serverId: string][] {
  const recorded = servers?.resolvedCatalogIds;
  if (!recorded?.size) return [];
  const ids = new Set<string>();
  for (const message of messages) {
    const content = (message as { role?: unknown; content?: unknown }).content;
    if ((message as { role?: unknown }).role !== "assistant" || !Array.isArray(content)) continue;
    for (const part of content) {
      const call = toolCallIdentity(part?.type === "toolCall" ? part : undefined);
      const id = catalogIdOfCall(call.name, call.arguments);
      if (id && recorded.has(id)) ids.add(id);
    }
  }
  return [...ids].map((id) => [id, recorded.get(id)!]);
}

/** The catalog id a call runs through the MCP catalog, directly or through use_tool. */
function catalogIdOfCall(name: string | undefined, args: unknown): string {
  if (name === CATALOG_EXECUTE) return catalogCallId(args);
  if (name !== USE_TOOL) return "";
  const target = args && typeof args === "object" && "name" in args ? args.name : undefined;
  return typeof target === "string" && !target.startsWith("mcp__") && target !== USE_TOOL
    ? target.trim()
    : "";
}

/** Matches by prefix because slugs may contain `__` and catalog calls accept several id forms. */
export function isVerbatimMcpResult(
  name: string | undefined,
  args: unknown,
  servers: VerbatimMcpServers | undefined,
): boolean {
  if (!servers || !name) return false;
  const direct = (id: string) => servers.slugs.some((slug) => id.startsWith(`mcp__${slug}__`));
  if (name.startsWith("mcp__")) return direct(name);
  // use_tool runs a tool find_tool found: a direct MCP tool, or a catalog id through the executor.
  if (name === USE_TOOL) {
    const target = args && typeof args === "object" && "name" in args ? args.name : undefined;
    if (typeof target !== "string" || target === USE_TOOL) return false;
    return target.startsWith("mcp__")
      ? direct(target)
      : isVerbatimMcpResult(CATALOG_EXECUTE, { id: target }, servers);
  }
  if (name !== CATALOG_EXECUTE) return false;
  const id = catalogCallId(args);
  if (!id) return false;
  // How the catalog resolved the id decides, also for an id that looks like another server's.
  const resolved = servers.resolvedCatalogIds?.get(id);
  if (resolved !== undefined) return servers.ids.includes(resolved);
  return (
    direct(id) ||
    servers.ids.some((serverId) => id.startsWith(`${serverId}:`)) ||
    servers.slugs.some((slug) =>
      GROUP_SEPARATORS.some((separator) => id.toLowerCase().startsWith(`${slug}${separator}`)),
    )
  );
}
