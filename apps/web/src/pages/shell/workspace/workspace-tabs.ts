/**
 * Side panel lab: the tabs of the panel beside the chat (the bot's computer, web previews and the
 * bot's pages), kept per bot in this browser. Pure state, so the shell and its tests share it.
 */

export type WorkspaceSurface = "computer" | "web" | "pages";

export type WorkspaceTab =
  | { id: "computer"; kind: "computer" }
  | { id: "pages"; kind: "pages" }
  | { id: string; kind: "web"; url: string };

export type WorkspaceTabs = { tabs: WorkspaceTab[]; active: string | null };

export const EMPTY_WORKSPACE: WorkspaceTabs = { tabs: [], active: null };

/** What the panel shows the first time it opens for a bot: its computer. */
export const DEFAULT_WORKSPACE: WorkspaceTabs = {
  tabs: [{ id: "computer", kind: "computer" }],
  active: "computer",
};

/** More web tabs than this would only crowd the strip. */
export const MAX_WEB_TABS = 8;

const STORAGE_PREFIX = "rakazo:side-panel-tabs:";

export function workspaceStorageKey(botId: string) {
  return `${STORAGE_PREFIX}${botId}`;
}

/**
 * An address the Web tab may open, as a full http(s) URL, or null. A bare host such as
 * "example.com" gets https://; every other scheme, such as javascript: or data:, is refused.
 */
export function webTabUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(text);
  const localHost = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(text);
  const candidate = hasScheme && !localHost ? text : `${localHost ? "http" : "https"}://${text}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname) return null;
    // Credentials in an address are a phishing trick, never something a preview needs.
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function validTab(value: unknown): WorkspaceTab | null {
  if (!value || typeof value !== "object") return null;
  const tab = value as { id?: unknown; kind?: unknown; url?: unknown };
  if (tab.kind === "computer") return { id: "computer", kind: "computer" };
  if (tab.kind === "pages") return { id: "pages", kind: "pages" };
  if (tab.kind === "web" && typeof tab.id === "string" && /^web-[a-z0-9]+$/i.test(tab.id)) {
    const url = typeof tab.url === "string" && tab.url ? webTabUrl(tab.url) : "";
    return url === null ? null : { id: tab.id, kind: "web", url };
  }
  return null;
}

/** The saved tabs, cleaned of anything this version cannot open; null when nothing usable is saved. */
export function parseWorkspaceTabs(raw: string | null): WorkspaceTabs | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { tabs?: unknown; active?: unknown };
    if (!Array.isArray(value.tabs)) return null;
    const tabs: WorkspaceTab[] = [];
    for (const item of value.tabs) {
      const tab = validTab(item);
      if (!tab || tabs.some((kept) => kept.id === tab.id)) continue;
      if (tab.kind === "web" && tabs.filter((kept) => kept.kind === "web").length >= MAX_WEB_TABS)
        continue;
      tabs.push(tab);
    }
    const active =
      typeof value.active === "string" && tabs.some((tab) => tab.id === value.active)
        ? value.active
        : (tabs[0]?.id ?? null);
    return { tabs, active };
  } catch {
    return null;
  }
}

export function readWorkspaceTabs(botId: string): WorkspaceTabs | null {
  try {
    return parseWorkspaceTabs(localStorage.getItem(workspaceStorageKey(botId)));
  } catch {
    // Storage may be disabled.
    return null;
  }
}

export function writeWorkspaceTabs(botId: string, state: WorkspaceTabs) {
  try {
    localStorage.setItem(workspaceStorageKey(botId), JSON.stringify(state));
  } catch {
    /* Storage may be disabled. */
  }
}

function nextWebId(tabs: readonly WorkspaceTab[]) {
  let n = 1;
  while (tabs.some((tab) => tab.id === `web-${n}`)) n += 1;
  return `web-${n}`;
}

/**
 * Opens a surface: the computer and pages have one tab each, which comes to the front; a web
 * address opens in a new web tab, or the newest one when the strip is full.
 */
export function openWorkspaceTab(
  state: WorkspaceTabs,
  surface: WorkspaceSurface,
  url = "",
): WorkspaceTabs {
  if (surface === "computer" || surface === "pages") {
    const existing = state.tabs.find((tab) => tab.id === surface);
    if (existing) return { ...state, active: existing.id };
    const tab: WorkspaceTab =
      surface === "computer"
        ? { id: "computer", kind: "computer" }
        : { id: "pages", kind: "pages" };
    return { tabs: [...state.tabs, tab], active: tab.id };
  }
  const address = url ? (webTabUrl(url) ?? "") : "";
  const webTabs = state.tabs.filter((tab) => tab.kind === "web");
  if (webTabs.length >= MAX_WEB_TABS) {
    const last = webTabs.at(-1)!;
    return {
      tabs: state.tabs.map((tab) => (tab.id === last.id ? { ...last, url: address } : tab)),
      active: last.id,
    };
  }
  const tab: WorkspaceTab = { id: nextWebId(state.tabs), kind: "web", url: address };
  return { tabs: [...state.tabs, tab], active: tab.id };
}

/** Closes a tab; the one beside it comes to the front, as in a browser. */
export function closeWorkspaceTab(state: WorkspaceTabs, id: string): WorkspaceTabs {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (state.active !== id) return { tabs, active: state.active };
  const next = tabs[Math.min(index, tabs.length - 1)];
  return { tabs, active: next?.id ?? null };
}

export function activateWorkspaceTab(state: WorkspaceTabs, id: string): WorkspaceTabs {
  return state.tabs.some((tab) => tab.id === id) ? { ...state, active: id } : state;
}

/** Points a web tab at a new address; an address the tab may not open leaves it as it was. */
export function navigateWebTab(state: WorkspaceTabs, id: string, input: string): WorkspaceTabs {
  const url = webTabUrl(input);
  if (!url) return state;
  return {
    ...state,
    tabs: state.tabs.map((tab) => (tab.id === id && tab.kind === "web" ? { ...tab, url } : tab)),
  };
}

export function activeWorkspaceTab(state: WorkspaceTabs): WorkspaceTab | undefined {
  return state.tabs.find((tab) => tab.id === state.active);
}
