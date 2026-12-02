// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { ComponentProps, ReactNode } from "react";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@rakazo/ui-web", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: (props: ComponentProps<"button">) => <button type="button" {...props} />,
  DropdownMenuContent: ({ children }: { children: ReactNode; align?: string }) => (
    <div data-testid="surface-menu">{children}</div>
  ),
  DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" role="menuitem" onClick={onClick}>
      {children}
    </button>
  ),
}));
vi.mock("../../../components/pages/PagesList", () => ({
  PagesList: ({ botId }: { botId: string }) => <div data-testid="pages-list">{botId}</div>,
}));
vi.mock("../resizable-side-panel", () => ({
  ResizableSidePanel: ({ children, fullView }: { children: ReactNode; fullView?: boolean }) => (
    <aside data-testid="side-panel" data-full-view={fullView || undefined}>
      {children}
    </aside>
  ),
}));

import { useWorkspacePanel } from "./use-workspace-panel";
import { WorkspaceSidePanel, webPreviewSandbox } from "./workspace-side-panel";
import { workspaceStorageKey } from "./workspace-tabs";

let container: HTMLDivElement;
let root: Root;
let openComputer: ReturnType<typeof vi.fn<(id: string) => void>>;
let api: ReturnType<typeof useWorkspacePanel>;
let computerOpenNow: boolean;
let setComputerOpenExternally: (open: boolean) => void;

let otherPanelNow: string | null = null;

function Harness({ botId, enabled = true }: { botId: string; enabled?: boolean }) {
  const [computerOpen, setComputerOpen] = useState(false);
  computerOpenNow = computerOpen;
  setComputerOpenExternally = setComputerOpen;
  const panel = useWorkspacePanel({
    enabled,
    botId,
    otherPanel: otherPanelNow,
    computerOpen,
    setComputerOpen,
    openComputer: (id: string) => {
      openComputer(id);
      setComputerOpen(true);
    },
  });
  api = panel;
  return panel.open ? (
    <WorkspaceSidePanel
      botId={botId}
      botName="Ada"
      panel={panel}
      computer={computerOpen ? <div data-testid="live-computer" /> : null}
    />
  ) : null;
}

function render(botId = "bot-1", enabled = true) {
  act(() => root.render(<Harness botId={botId} enabled={enabled} />));
}

const q = (selector: string) => container.querySelector<HTMLElement>(selector);
const click = (element: HTMLElement | null) => act(() => element!.click());
const tabIds = () =>
  [...container.querySelectorAll<HTMLElement>('[data-testid^="workspace-tab-"]')].map((tab) =>
    tab.dataset.testid!.replace("workspace-tab-", ""),
  );
const menuItem = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (item) => item.textContent === label,
  )!;

beforeEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  otherPanelNow = null;
  openComputer = vi.fn<(id: string) => void>();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the tabbed side panel", () => {
  it("opens on the Computer tab the first time, and starts the computer", () => {
    render();
    act(() => api.toggle());
    expect(tabIds()).toEqual(["computer"]);
    expect(openComputer).toHaveBeenCalledWith("bot-1");
    expect(q('[data-testid="live-computer"]')).not.toBeNull();
  });

  it("keeps the computer closed while a web or pages tab is in front", () => {
    render();
    act(() => api.toggle());
    click(menuItem("Web"));
    expect(tabIds()).toEqual(["computer", "web-1"]);
    expect(computerOpenNow).toBe(false);
    expect(q('[data-testid="workspace-web-url"]')).not.toBeNull();
    click(menuItem("Pages"));
    expect(q('[data-testid="pages-list"]')?.textContent).toBe("bot-1");
    click(q('[data-testid="workspace-tab-computer"] [role="tab"]'));
    expect(computerOpenNow).toBe(true);
    expect(openComputer).toHaveBeenCalledTimes(2);
  });

  it("closes a tab with its ×, and offers Open a surface when none is left", () => {
    render();
    act(() => api.toggle());
    click(q('button[aria-label="Close Computer"]'));
    expect(tabIds()).toEqual([]);
    expect(computerOpenNow).toBe(false);
    expect(q('[data-testid="workspace-empty"]')?.textContent).toContain("Open a surface");
    const pages = [...q('[data-testid="workspace-empty"]')!.querySelectorAll("button")].find(
      (b) => b.textContent === "Pages",
    )!;
    click(pages);
    expect(tabIds()).toEqual(["pages"]);
  });

  it("keeps each bot's tabs in this browser, and reopens them", () => {
    render();
    act(() => api.toggle());
    act(() => api.openSurface("web", "example.com"));
    expect(JSON.parse(localStorage.getItem(workspaceStorageKey("bot-1"))!)).toEqual({
      tabs: [
        { id: "computer", kind: "computer" },
        { id: "web-1", kind: "web", url: "https://example.com/" },
      ],
      active: "web-1",
    });
    // Another chat closes the panel and has tabs of its own.
    render("bot-2");
    expect(q('[data-testid="workspace-side-panel"]')).toBeNull();
    render("bot-1");
    act(() => api.toggle());
    expect(tabIds()).toEqual(["computer", "web-1"]);
    expect(q('[data-testid="workspace-web-frame"]')?.getAttribute("src")).toBe(
      "https://example.com/",
    );
    // A web tab in front does not start the computer.
    expect(computerOpenNow).toBe(false);
  });

  it("comes up on the Computer tab when the computer is opened from elsewhere", () => {
    render();
    act(() => api.openSurface("pages"));
    act(() => api.close());
    act(() => setComputerOpenExternally(true));
    expect(q('[data-testid="workspace-side-panel"]')).not.toBeNull();
    expect(tabIds()).toEqual(["pages", "computer"]);
    expect(q('[data-testid="live-computer"]')).not.toBeNull();
    // Closed from elsewhere (Escape, a finished takeover) while in front, the tab beside it
    // comes to the front and the panel stays (Fable M6).
    act(() => setComputerOpenExternally(false));
    expect(q('[data-testid="workspace-side-panel"]')).not.toBeNull();
    expect(api.tabs.active).toBe("pages");
    expect(tabIds()).toEqual(["pages", "computer"]);
  });

  it("keeps a web page loaded when the computer closes from elsewhere, and closes alone (M6)", () => {
    render();
    act(() => api.toggle());
    act(() => api.openSurface("web", "example.com"));
    const frame = q('[data-testid="workspace-web-frame"]');
    click(q('[data-testid="workspace-tab-computer"] [role="tab"]'));
    expect(computerOpenNow).toBe(true);
    act(() => setComputerOpenExternally(false));
    expect(api.tabs.active).toBe("web-1");
    expect(q('[data-testid="workspace-web-frame"]')).toBe(frame);
    // With the Computer tab alone, closing the computer still closes the panel.
    click(q('[data-testid="workspace-tab-web-1"] button[aria-label^="Close"]'));
    expect(tabIds()).toEqual(["computer"]);
    click(q('[data-testid="workspace-tab-computer"] [role="tab"]'));
    act(() => setComputerOpenExternally(false));
    expect(q('[data-testid="workspace-side-panel"]')).toBeNull();
  });

  it("closes when another right panel opens, so that panel is never hidden behind it (M5)", () => {
    render();
    act(() => api.toggle());
    expect(computerOpenNow).toBe(true);
    otherPanelNow = "settings";
    render();
    expect(q('[data-testid="workspace-side-panel"]')).toBeNull();
    expect(computerOpenNow).toBe(false);
    // Opening the side panel again while that panel stays set works as before.
    act(() => api.toggle());
    expect(q('[data-testid="workspace-side-panel"]')).not.toBeNull();
  });

  it("keeps nothing in this browser while the lab is off", () => {
    render("bot-1", false);
    expect(localStorage.getItem(workspaceStorageKey("bot-1"))).toBeNull();
  });

  it("toggles full view from its bar, and Escape leaves it unless the person is typing", () => {
    render();
    act(() => api.toggle());
    click(q('[data-testid="workspace-full-view"]'));
    expect(q('[data-testid="side-panel"]')?.dataset.fullView).toBe("true");
    expect(q('[data-testid="workspace-full-view"]')?.getAttribute("aria-label")).toBe(
      "Exit full view",
    );
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(q('[data-testid="side-panel"]')?.dataset.fullView).toBe("true");
    input.remove();
    const escapeKey = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      document.body.dispatchEvent(escapeKey);
    });
    expect(escapeKey.defaultPrevented).toBe(true);
    expect(q('[data-testid="side-panel"]')?.dataset.fullView).toBeUndefined();
    // Out of full view, Escape is left to the rest of the app.
    expect(computerOpenNow).toBe(true);
  });
});

describe("the Web tab", () => {
  it("opens only http and https addresses typed into its bar", () => {
    render();
    act(() => api.toggle());
    click(menuItem("Web"));
    const input = q('[data-testid="workspace-web-url"]') as HTMLInputElement;
    const type = (text: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const submit = () =>
      act(() => {
        input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
    type("javascript:alert(1)");
    submit();
    expect(q('[role="alert"]')?.textContent).toBe("Only http and https addresses open here.");
    expect(q('[data-testid="workspace-web-frame"]')).toBeNull();
    type("notion.so");
    submit();
    const frame = q('[data-testid="workspace-web-frame"]')!;
    expect(frame.getAttribute("src")).toBe("https://notion.so/");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("sandbox")).toContain("allow-same-origin");
    expect(q('[data-testid="workspace-tab-web-1"]')?.textContent).toContain("notion.so");
  });

  it("keeps an open page mounted while another tab is in front, until its tab closes", () => {
    render();
    act(() => api.toggle());
    act(() => api.openSurface("web", "paper.example"));
    act(() => api.openSurface("web", "docs.example"));
    const paper = q('[data-testid="workspace-web-pane-web-1"] iframe')!;
    const docs = q('[data-testid="workspace-web-pane-web-2"] iframe')!;
    expect(paper.getAttribute("src")).toBe("https://paper.example/");
    // Only the tab in front shows; the other page is hidden, not unloaded.
    expect(q('[data-testid="workspace-web-pane-web-1"]')?.hidden).toBe(true);
    expect(q('[data-testid="workspace-web-pane-web-2"]')?.hidden).toBe(false);
    click(q('[data-testid="workspace-tab-computer"] [role="tab"]'));
    expect(q('[data-testid="live-computer"]')).not.toBeNull();
    expect(q('[data-testid="workspace-web-pane-web-1"]')?.hidden).toBe(true);
    expect(q('[data-testid="workspace-web-pane-web-2"]')?.hidden).toBe(true);
    click(q('[data-testid="workspace-tab-web-1"] [role="tab"]'));
    expect(q('[data-testid="workspace-web-pane-web-1"]')?.hidden).toBe(false);
    // The very same frames: switching tabs never reloads a page.
    expect(q('[data-testid="workspace-web-pane-web-1"] iframe')).toBe(paper);
    expect(q('[data-testid="workspace-web-pane-web-2"] iframe')).toBe(docs);
    expect(paper.isConnected && docs.isConnected).toBe(true);
    click(q('button[aria-label="Close docs.example"]'));
    expect(docs.isConnected).toBe(false);
    expect(q('[data-testid="workspace-web-pane-web-1"] iframe')).toBe(paper);
  });

  it("never gives a page from the app's own origin its origin back", () => {
    expect(webPreviewSandbox("https://app.example/x", "https://app.example")).not.toContain(
      "allow-same-origin",
    );
    expect(webPreviewSandbox("https://other.example/", "https://app.example")).toContain(
      "allow-same-origin",
    );
    expect(webPreviewSandbox("not a url", "https://app.example")).not.toContain(
      "allow-same-origin",
    );
  });
});
