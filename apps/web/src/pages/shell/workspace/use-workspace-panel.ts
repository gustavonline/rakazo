import { useEffect, useRef, useState } from "react";
import { useEventListener } from "../../../lib/use-event-listener";
import { isComposingKey } from "../shell-shortcuts";
import type { WorkspaceSurface, WorkspaceTabs } from "./workspace-tabs";
import {
  activateWorkspaceTab,
  closeWorkspaceTab,
  DEFAULT_WORKSPACE,
  EMPTY_WORKSPACE,
  navigateWebTab,
  openWorkspaceTab,
  readWorkspaceTabs,
  writeWorkspaceTabs,
} from "./workspace-tabs";

type Store = {
  botId: string | undefined;
  tabs: WorkspaceTabs;
  open: boolean;
  fullView: boolean;
};

function storeFor(botId: string | undefined): Store {
  return {
    botId,
    tabs: botId ? (readWorkspaceTabs(botId) ?? EMPTY_WORKSPACE) : EMPTY_WORKSPACE,
    open: false,
    fullView: false,
  };
}

/** A field the person is typing in keeps its own Escape. */
function typingIn(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.matches("input, textarea, select, [contenteditable]:not([contenteditable=false])")
  );
}

/**
 * Side panel lab: the tabbed panel beside the chat. The computer counts as open only while its
 * tab is in front of an open panel, so a web or pages tab never boots the computer or holds its
 * screen; anything that opens the computer (the header, mod+shift+j, a screen tool's auto-open, an
 * Open computer button) brings the panel up on the Computer tab. Tabs are kept per bot; the panel
 * itself closes when the chat changes, as the docked computer did.
 */
export function useWorkspacePanel(input: {
  enabled: boolean;
  botId: string | undefined;
  computerOpen: boolean;
  setComputerOpen: (open: boolean) => void;
  openComputer: (botId: string) => unknown;
}) {
  const { enabled, botId, computerOpen, setComputerOpen, openComputer } = input;
  const [store, setStore] = useState<Store>(() => storeFor(botId));
  let current = store;
  if (store.botId !== botId) {
    current = storeFor(botId);
    setStore(current);
  }

  useEffect(() => {
    if (store.botId) writeWorkspaceTabs(store.botId, store.tabs);
  }, [store.botId, store.tabs]);

  // Follows the computer: opened from anywhere, it shows in its tab; closed from anywhere while
  // its tab is in front (Escape, a finished takeover), the panel closes with it, as before.
  const wasComputerOpen = useRef(computerOpen);
  useEffect(() => {
    const was = wasComputerOpen.current;
    wasComputerOpen.current = computerOpen;
    if (!enabled || !botId || was === computerOpen) return;
    setStore((s) => {
      if (s.botId !== botId) return s;
      if (computerOpen) return { ...s, open: true, tabs: openWorkspaceTab(s.tabs, "computer") };
      return s.open && s.tabs.active === "computer" ? { ...s, open: false, fullView: false } : s;
    });
  }, [computerOpen, enabled, botId]);

  // Escape leaves full view before anything else hears it, unless the person is typing.
  useEventListener(
    enabled && current.open && current.fullView ? document : null,
    "keydown",
    (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isComposingKey(event)) return;
      if (typingIn(event.target)) return;
      event.preventDefault();
      setStore((s) => ({ ...s, fullView: false }));
    },
    true,
  );

  /** Shows a tab's surface: the computer opens with its tab, and stops counting as open without it. */
  function show(tabs: WorkspaceTabs) {
    if (!botId) return;
    if (tabs.active === "computer") {
      if (!computerOpen) void openComputer(botId);
    } else if (computerOpen) {
      setComputerOpen(false);
    }
  }

  function update(next: (tabs: WorkspaceTabs) => WorkspaceTabs, extra: Partial<Store> = {}) {
    const tabs = next(current.tabs);
    setStore({ ...current, ...extra, tabs });
    if (extra.open !== false) show(tabs);
    return tabs;
  }

  function close() {
    setStore({ ...current, open: false, fullView: false });
    if (computerOpen) setComputerOpen(false);
  }

  function toggle() {
    if (!enabled || !botId) return;
    if (current.open) return close();
    const tabs = current.tabs.tabs.length > 0 ? current.tabs : DEFAULT_WORKSPACE;
    update(() => tabs, { open: true });
  }

  return {
    enabled: enabled && Boolean(botId),
    open: enabled && current.open,
    fullView: current.fullView,
    tabs: current.tabs,
    toggle,
    close,
    setFullView: (fullView: boolean) => setStore({ ...current, fullView }),
    openSurface: (surface: WorkspaceSurface, url?: string) =>
      update((tabs) => openWorkspaceTab(tabs, surface, url), { open: true }),
    activate: (id: string) => update((tabs) => activateWorkspaceTab(tabs, id)),
    closeTab: (id: string) => update((tabs) => closeWorkspaceTab(tabs, id)),
    navigate: (id: string, url: string) => update((tabs) => navigateWebTab(tabs, id, url)),
  };
}

export type WorkspacePanel = ReturnType<typeof useWorkspacePanel>;
