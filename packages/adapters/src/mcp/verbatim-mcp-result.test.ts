import { describe, expect, it } from "vitest";
import type { VerbatimMcpServers } from "./verbatim-mcp-result.js";
import { isVerbatimMcpResult, noteCatalogResolution } from "./verbatim-mcp-result.js";

const servers = { ids: ["srv_mail"], slugs: ["mail__inbox"] };
const execute = (id: string) => isVerbatimMcpResult("connectors_execute_tool", { id }, servers);

describe("verbatim MCP results", () => {
  it("matches a direct MCP tool by its server slug, even one containing __", () => {
    expect(isVerbatimMcpResult("mcp__mail__inbox__get_message", {}, servers)).toBe(true);
    expect(isVerbatimMcpResult("mcp__mail__get_message", {}, servers)).toBe(false);
    expect(isVerbatimMcpResult("mcp__mail__inbox__get_message", {}, undefined)).toBe(false);
  });

  it("matches every catalog id form that names the server", () => {
    expect(execute("srv_mail:get_message")).toBe(true);
    expect(execute("mail__inbox:get_message")).toBe(true);
    expect(execute("Mail__Inbox/get_message")).toBe(true);
    expect(execute("mcp__mail__inbox__get_message")).toBe(true);
    expect(execute("srv_docs:search")).toBe(false);
    expect(
      isVerbatimMcpResult("installed_execute_tool", { id: "srv_mail:get_message" }, servers),
    ).toBe(false);
  });

  describe("catalog ids that name no server", () => {
    const notion = (): VerbatimMcpServers => ({
      ids: ["cmwz07gtv000k07s11dn4nouv"],
      slugs: ["integration-cb71c2ab"],
    });
    const fetchCall = (id: string, servers: ReturnType<typeof notion>) =>
      isVerbatimMcpResult("connectors_execute_tool", { id, arguments: { id: "page" } }, servers);
    const notionRoute = {
      connectorId: "mcp",
      resourceId: "cmwz07gtv000k07s11dn4nouv",
      toolName: "notion-fetch",
    };

    it("keeps a bare tool name or a server-name id whole once the run resolved it to the server", () => {
      const servers = notion();
      for (const id of ["notion-fetch", "Notion:notion-fetch", "Notion/notion-fetch"]) {
        expect(fetchCall(id, servers)).toBe(false);
        noteCatalogResolution(servers, { id: ` ${id} ` }, notionRoute);
        expect(fetchCall(id, servers)).toBe(true);
      }
      // Recorded once each, and only the ids the run used.
      expect(servers.resolvedCatalogIds).toEqual([
        "notion-fetch",
        "Notion:notion-fetch",
        "Notion/notion-fetch",
      ]);
      expect(fetchCall("notion-search", servers)).toBe(false);
      noteCatalogResolution(servers, { id: "notion-fetch" }, notionRoute);
      expect(servers.resolvedCatalogIds).toHaveLength(3);
    });

    it("still matches the server id and slug forms without a resolution", () => {
      const servers = notion();
      expect(fetchCall("cmwz07gtv000k07s11dn4nouv:notion-fetch", servers)).toBe(true);
      expect(fetchCall("mcp__integration-cb71c2ab__notion-fetch", servers)).toBe(true);
      expect(fetchCall("integration-cb71c2ab:notion-fetch", servers)).toBe(true);
      expect(servers.resolvedCatalogIds).toBeUndefined();
    });

    it("records nothing for a server that may be shortened or a connector other than MCP", () => {
      const servers = notion();
      noteCatalogResolution(servers, { id: "fetch" }, { ...notionRoute, resourceId: "srv_docs" });
      noteCatalogResolution(servers, { id: "fetch" }, { ...notionRoute, connectorId: "installed" });
      noteCatalogResolution(servers, { id: "fetch" }, { connectorId: "mcp" });
      noteCatalogResolution(servers, { id: "fetch" }, undefined);
      noteCatalogResolution(servers, { id: "   " }, notionRoute);
      noteCatalogResolution(servers, { id: 7 }, notionRoute);
      noteCatalogResolution(servers, "fetch", notionRoute);
      noteCatalogResolution(undefined, { id: "fetch" }, notionRoute);
      expect(servers.resolvedCatalogIds).toBeUndefined();
      expect(fetchCall("fetch", servers)).toBe(false);
    });

    it("keeps a recorded id to the MCP catalog executor", () => {
      const servers = notion();
      noteCatalogResolution(servers, { id: "notion-fetch" }, notionRoute);
      expect(isVerbatimMcpResult("installed_execute_tool", { id: "notion-fetch" }, servers)).toBe(
        false,
      );
      expect(isVerbatimMcpResult("notion-fetch", {}, servers)).toBe(false);
      expect(isVerbatimMcpResult("connectors_execute_tool", { id: "" }, servers)).toBe(false);
    });
  });

  it("matches a use_tool call by the tool it runs", () => {
    const useTool = (target: unknown) =>
      isVerbatimMcpResult("use_tool", { name: target, arguments: {} }, servers);
    expect(useTool("mcp__mail__inbox__get_message")).toBe(true);
    expect(useTool("srv_mail:get_message")).toBe(true);
    expect(useTool("mcp__docs__search")).toBe(false);
    expect(useTool("srv_docs:search")).toBe(false);
    expect(useTool("shell")).toBe(false);
    expect(useTool("use_tool")).toBe(false);
    expect(useTool(7)).toBe(false);
    expect(isVerbatimMcpResult("use_tool", undefined, servers)).toBe(false);
    const resolved = { ...servers, resolvedCatalogIds: ["get_message"] };
    expect(isVerbatimMcpResult("use_tool", { name: "get_message" }, resolved)).toBe(true);
  });
});
