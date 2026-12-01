import { describe, expect, it } from "vitest";
import type { VerbatimMcpServers } from "./verbatim-mcp-result.js";
import {
  catalogResolutionsFor,
  isVerbatimMcpResult,
  noteCatalogResolution,
  seedCatalogResolutions,
} from "./verbatim-mcp-result.js";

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
    const NOTION = "cmwz07gtv000k07s11dn4nouv";
    const notion = (): VerbatimMcpServers => ({
      ids: [NOTION],
      slugs: ["integration-cb71c2ab"],
    });
    const fetchCall = (id: string, servers: ReturnType<typeof notion>) =>
      isVerbatimMcpResult("connectors_execute_tool", { id, arguments: { id: "page" } }, servers);
    const notionRoute = { connectorId: "mcp", resourceId: NOTION, toolName: "notion-fetch" };
    const docsRoute = { connectorId: "mcp", resourceId: "srv_docs", toolName: "search" };

    it("keeps a bare tool name or a server-name id whole once the run resolved it to the server", () => {
      const servers = notion();
      for (const id of ["notion-fetch", "Notion:notion-fetch", "Notion/notion-fetch"]) {
        expect(fetchCall(id, servers)).toBe(false);
        noteCatalogResolution(servers, { id: ` ${id} ` }, notionRoute);
        expect(fetchCall(id, servers)).toBe(true);
      }
      // Recorded once each, and only the ids the run used.
      expect([...(servers.resolvedCatalogIds?.keys() ?? [])]).toEqual([
        "notion-fetch",
        "Notion:notion-fetch",
        "Notion/notion-fetch",
      ]);
      expect(fetchCall("notion-search", servers)).toBe(false);
      noteCatalogResolution(servers, { id: "notion-fetch" }, notionRoute);
      expect(servers.resolvedCatalogIds?.size).toBe(3);
    });

    it("still matches the server id and slug forms without a resolution", () => {
      const servers = notion();
      expect(fetchCall(`${NOTION}:notion-fetch`, servers)).toBe(true);
      expect(fetchCall("mcp__integration-cb71c2ab__notion-fetch", servers)).toBe(true);
      expect(fetchCall("integration-cb71c2ab:notion-fetch", servers)).toBe(true);
      expect(servers.resolvedCatalogIds).toBeUndefined();
    });

    it("keeps an id that reached another server shortened", () => {
      const servers = notion();
      noteCatalogResolution(servers, { id: "fetch" }, docsRoute);
      expect(fetchCall("fetch", servers)).toBe(false);
      expect([...(servers.resolvedCatalogIds ?? [])]).toEqual([["fetch", "srv_docs"]]);
    });

    it("follows the newest resolution when one id reaches two servers", () => {
      const servers = notion();
      noteCatalogResolution(servers, { id: "search" }, notionRoute);
      expect(fetchCall("search", servers)).toBe(true);
      noteCatalogResolution(servers, { id: "search" }, docsRoute);
      expect(fetchCall("search", servers)).toBe(false);
      noteCatalogResolution(servers, { id: "search" }, notionRoute);
      expect(fetchCall("search", servers)).toBe(true);
    });

    it("records nothing for a connector other than MCP or a bad id", () => {
      const servers = notion();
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

    it("seeds earlier records without overriding what this run resolved", () => {
      const servers = notion();
      noteCatalogResolution(servers, { id: "search" }, docsRoute);
      seedCatalogResolutions(servers, [
        ["notion-fetch", "srv_docs"],
        ["notion-fetch", NOTION],
        ["search", NOTION],
        [" ", NOTION],
        ["bad"] as unknown as [string, string],
        "junk" as unknown as [string, string],
      ]);
      // The later record of an id wins; this run's own resolution beats any earlier record.
      expect(fetchCall("notion-fetch", servers)).toBe(true);
      expect(fetchCall("search", servers)).toBe(false);
      expect(servers.resolvedCatalogIds?.size).toBe(2);
      // Seeding again, as a retried attempt does, changes nothing.
      noteCatalogResolution(servers, { id: "notion-fetch" }, docsRoute);
      seedCatalogResolutions(servers, [["notion-fetch", NOTION]]);
      expect(fetchCall("notion-fetch", servers)).toBe(false);
      // A server that no longer keeps results whole is not kept by its earlier records.
      const off = { ids: [], slugs: [] } as VerbatimMcpServers;
      seedCatalogResolutions(off, [["notion-fetch", NOTION]]);
      expect(fetchCall("notion-fetch", off)).toBe(false);
      seedCatalogResolutions(undefined, [["notion-fetch", NOTION]]);
    });

    it("stores only the resolutions of the catalog ids the given messages call", () => {
      const servers = notion();
      noteCatalogResolution(servers, { id: "notion-fetch" }, notionRoute);
      noteCatalogResolution(servers, { id: "search" }, docsRoute);
      noteCatalogResolution(servers, { id: "notion-search" }, notionRoute);
      const call = (name: string, args: Record<string, unknown>) => ({
        role: "assistant",
        content: [
          { type: "text", text: "x" },
          { type: "toolCall", id: "c", name, arguments: args },
        ],
      });
      expect(
        catalogResolutionsFor(servers, [
          { role: "user", content: "hi" },
          call("connectors_execute_tool", { id: "notion-fetch" }),
          call("use_tool", { name: "search", arguments: {} }),
          call("use_tool", { name: "mcp__integration-cb71c2ab__notion-fetch" }),
          call("connectors_execute_tool", { id: "never-resolved" }),
          { role: "toolResult", content: [] },
        ]),
      ).toEqual([
        ["notion-fetch", NOTION],
        ["search", "srv_docs"],
      ]);
      expect(
        catalogResolutionsFor(notion(), [call("connectors_execute_tool", { id: "x" })]),
      ).toEqual([]);
      expect(catalogResolutionsFor(undefined, [])).toEqual([]);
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
    const resolved = { ...servers, resolvedCatalogIds: new Map([["get_message", "srv_mail"]]) };
    expect(isVerbatimMcpResult("use_tool", { name: "get_message" }, resolved)).toBe(true);
  });
});
