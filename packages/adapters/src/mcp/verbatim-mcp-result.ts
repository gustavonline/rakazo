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
 * Notes that this run's catalog call `args` resolved to an MCP server. The catalog also accepts a
 * bare tool name ("notion-fetch") and one qualified by the server's name ("Notion:notion-fetch"),
 * which name no server id or slug, so only the resolution can tie them to a server.
 */
export function noteCatalogResolution(
  servers: VerbatimMcpServers | undefined,
  args: unknown,
  route: { connectorId?: string; resourceId?: string } | undefined,
): void {
  if (!servers || route?.connectorId !== "mcp" || !route.resourceId) return;
  if (!servers.ids.includes(route.resourceId)) return;
  const id = catalogCallId(args);
  if (!id) return;
  servers.resolvedCatalogIds ??= [];
  if (!servers.resolvedCatalogIds.includes(id)) servers.resolvedCatalogIds.push(id);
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
  return (
    servers.resolvedCatalogIds?.includes(id) === true ||
    direct(id) ||
    servers.ids.some((serverId) => id.startsWith(`${serverId}:`)) ||
    servers.slugs.some((slug) =>
      GROUP_SEPARATORS.some((separator) => id.toLowerCase().startsWith(`${slug}${separator}`)),
    )
  );
}
