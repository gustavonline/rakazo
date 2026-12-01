import { describe, expect, it } from "vitest";
import {
  activateWorkspaceTab,
  closeWorkspaceTab,
  DEFAULT_WORKSPACE,
  EMPTY_WORKSPACE,
  MAX_WEB_TABS,
  navigateWebTab,
  openWorkspaceTab,
  parseWorkspaceTabs,
  webTabUrl,
} from "./workspace-tabs";

describe("webTabUrl", () => {
  it("opens http and https addresses, and gives a bare host https", () => {
    expect(webTabUrl("https://notion.so/page")).toBe("https://notion.so/page");
    expect(webTabUrl("  example.com/a ")).toBe("https://example.com/a");
    expect(webTabUrl("http://example.com")).toBe("http://example.com/");
    expect(webTabUrl("localhost:5173")).toBe("http://localhost:5173/");
    expect(webTabUrl("127.0.0.1:8080/x")).toBe("http://127.0.0.1:8080/x");
  });

  it("refuses every other scheme, credentials and junk", () => {
    expect(webTabUrl("javascript:alert(1)")).toBeNull();
    expect(webTabUrl("JaVaScRiPt:alert(1)")).toBeNull();
    expect(webTabUrl("data:text/html,<b>x</b>")).toBeNull();
    expect(webTabUrl("file:///etc/passwd")).toBeNull();
    expect(webTabUrl("blob:https://example.com/1")).toBeNull();
    expect(webTabUrl("https://user:pass@example.com")).toBeNull();
    expect(webTabUrl("two words")).toBeNull();
    expect(webTabUrl("")).toBeNull();
  });
});

describe("workspace tabs", () => {
  it("opens the computer and pages once each, and a web tab per address", () => {
    let state = openWorkspaceTab(EMPTY_WORKSPACE, "computer");
    state = openWorkspaceTab(state, "web", "example.com");
    state = openWorkspaceTab(state, "pages");
    state = openWorkspaceTab(state, "computer");
    expect(state.tabs.map((tab) => tab.id)).toEqual(["computer", "web-1", "pages"]);
    expect(state.active).toBe("computer");
    state = openWorkspaceTab(state, "web");
    expect(state.tabs.map((tab) => tab.id)).toEqual(["computer", "web-1", "pages", "web-2"]);
    expect(state.active).toBe("web-2");
  });

  it("reuses the newest web tab once the strip is full", () => {
    let state = EMPTY_WORKSPACE;
    for (let i = 0; i < MAX_WEB_TABS + 2; i += 1)
      state = openWorkspaceTab(state, "web", `a${i}.com`);
    expect(state.tabs).toHaveLength(MAX_WEB_TABS);
    expect(state.tabs.at(-1)).toMatchObject({ url: `https://a${MAX_WEB_TABS + 1}.com/` });
  });

  it("brings the tab beside a closed one to the front", () => {
    const state = { ...DEFAULT_WORKSPACE };
    const three = openWorkspaceTab(openWorkspaceTab(state, "web", "a.com"), "pages");
    const middle = activateWorkspaceTab(three, "web-1");
    expect(closeWorkspaceTab(middle, "web-1")).toEqual({
      tabs: [three.tabs[0], three.tabs[2]],
      active: "pages",
    });
    expect(closeWorkspaceTab(three, "computer").active).toBe("pages");
    expect(closeWorkspaceTab(DEFAULT_WORKSPACE, "computer")).toEqual(EMPTY_WORKSPACE);
  });

  it("navigates a web tab only to an address it may open", () => {
    const state = openWorkspaceTab(EMPTY_WORKSPACE, "web", "a.com");
    expect(navigateWebTab(state, "web-1", "javascript:alert(1)")).toBe(state);
    expect(navigateWebTab(state, "web-1", "b.com").tabs[0]).toMatchObject({
      url: "https://b.com/",
    });
  });

  it("restores saved tabs and drops what it cannot open", () => {
    const raw = JSON.stringify({
      tabs: [
        { id: "computer", kind: "computer" },
        { id: "web-1", kind: "web", url: "javascript:alert(1)" },
        { id: "web-2", kind: "web", url: "https://ok.example/" },
        { id: "web-2", kind: "web", url: "https://dup.example/" },
        { id: "x", kind: "terminal" },
        { id: "pages", kind: "pages" },
      ],
      active: "web-1",
    });
    expect(parseWorkspaceTabs(raw)).toEqual({
      tabs: [
        { id: "computer", kind: "computer" },
        { id: "web-2", kind: "web", url: "https://ok.example/" },
        { id: "pages", kind: "pages" },
      ],
      active: "computer",
    });
    expect(parseWorkspaceTabs("not json")).toBeNull();
    expect(parseWorkspaceTabs(null)).toBeNull();
  });
});
