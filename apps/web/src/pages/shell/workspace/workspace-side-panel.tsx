/**
 * Side panel lab: the panel beside the chat, with a tab for each open surface. The tab strip, the
 * "Open a surface" list and the full view toggle follow Codex's and T3 Code's side panels; the
 * surfaces are Rakazo's own: the bot's live computer, web previews and the bot's pages.
 */
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import {
  ExternalLink,
  FileText,
  Globe,
  Maximize2,
  Minimize2,
  Monitor,
  Plus,
  RotateCw,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { PagesList } from "../../../components/pages/PagesList";
import { COMPUTER_SIDE_PANEL_SIZING } from "../computers/computer-side-panel";
import { ResizableSidePanel } from "../resizable-side-panel";
import type { WorkspacePanel } from "./use-workspace-panel";
import type { WorkspaceSurface, WorkspaceTab } from "./workspace-tabs";
import { activeWorkspaceTab, webTabUrl } from "./workspace-tabs";

const SURFACE_ICONS: Record<WorkspaceSurface, typeof Monitor> = {
  computer: Monitor,
  web: Globe,
  pages: FileText,
};

function surfaceLabel(surface: WorkspaceSurface) {
  return surface === "computer" ? t`Computer` : surface === "web" ? t`Web` : t`Pages`;
}

function tabLabel(tab: WorkspaceTab) {
  if (tab.kind !== "web" || !tab.url) return surfaceLabel(tab.kind);
  try {
    return new URL(tab.url).host || surfaceLabel("web");
  } catch {
    return surfaceLabel("web");
  }
}

const SURFACES: WorkspaceSurface[] = ["computer", "web", "pages"];

export function WorkspaceSidePanel({
  botId,
  botName,
  panel,
  computer,
  onCoversChat,
  onOverlays,
}: {
  botId: string;
  botName: string;
  panel: WorkspacePanel;
  /** The bot's live computer, once it is open; null while it starts. */
  computer: ReactNode;
  onCoversChat?: (covers: boolean) => void;
  onOverlays?: (overlays: boolean) => void;
}) {
  const active = activeWorkspaceTab(panel.tabs);
  return (
    <ResizableSidePanel
      open
      panel="workspace"
      sizing={COMPUTER_SIDE_PANEL_SIZING}
      fullView={panel.fullView}
      onCoversChat={onCoversChat}
      onOverlays={onOverlays}
    >
      <div
        data-testid="workspace-side-panel"
        data-bot-id={botId}
        data-full-view={panel.fullView || undefined}
        className="flex h-full min-h-0 w-full flex-col bg-background"
      >
        <div className="app-no-drag flex h-10 shrink-0 items-center gap-1 border-b border-sidebar-border ps-1.5 pe-1.5">
          <div
            role="tablist"
            aria-label={t`Side panel`}
            data-testid="workspace-tabs"
            className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
          >
            {panel.tabs.tabs.map((tab) => {
              const Icon = SURFACE_ICONS[tab.kind];
              const selected = tab.id === panel.tabs.active;
              const label = tabLabel(tab);
              return (
                <div
                  key={tab.id}
                  data-testid={`workspace-tab-${tab.id}`}
                  data-active={selected || undefined}
                  className="group flex h-7 max-w-44 shrink-0 items-center rounded-md text-muted-foreground hover:bg-muted/60 data-active:bg-muted data-active:text-foreground"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    title={tab.kind === "web" && tab.url ? tab.url : undefined}
                    onClick={() => panel.activate(tab.id)}
                    className="flex h-full min-w-0 items-center gap-1.5 ps-2 pe-1 text-body-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon size={14} aria-hidden className="shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t`Close ${label}`}
                    onClick={() => panel.closeTab(tab.id)}
                    className="me-1 grid size-5 shrink-0 place-items-center rounded text-muted-foreground opacity-70 outline-none hover:bg-background hover:text-foreground hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X size={12} aria-hidden />
                  </button>
                </div>
              );
            })}
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t`Open a surface`}
                data-testid="workspace-open-surface"
                className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-muted"
              >
                <Plus size={15} aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-44">
                {SURFACES.map((surface) => {
                  const Icon = SURFACE_ICONS[surface];
                  return (
                    <DropdownMenuItem key={surface} onClick={() => panel.openSurface(surface)}>
                      <Icon size={14} aria-hidden />
                      {surfaceLabel(surface)}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            data-testid="workspace-full-view"
            aria-label={panel.fullView ? t`Exit full view` : t`Full view`}
            aria-pressed={panel.fullView}
            onClick={() => panel.setFullView(!panel.fullView)}
          >
            {panel.fullView ? (
              <Minimize2 size={14} aria-hidden />
            ) : (
              <Maximize2 size={14} aria-hidden />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            data-testid="workspace-close"
            aria-label={t`Close side panel`}
            onClick={panel.close}
          >
            <X size={15} aria-hidden />
          </Button>
        </div>
        <div role="tabpanel" className="relative flex min-h-0 flex-1 flex-col">
          {!active ? (
            <OpenSurface onOpen={(surface) => panel.openSurface(surface)} />
          ) : active.kind === "computer" ? (
            (computer ?? (
              <div className="grid h-full place-items-center px-8 text-center text-body text-muted-foreground/80">
                {t`Opening ${botName}'s computer…`}
              </div>
            ))
          ) : active.kind === "web" ? null : (
            <div className="rk-scroll min-h-0 flex-1 overflow-y-auto px-5 pt-3.5 pb-[17px]">
              <PagesList botId={botId} />
            </div>
          )}
          {/* Web tabs stay mounted while another tab is in front, so a page keeps its state (an
              open canvas, a half-filled form) across tab switches. One unmounts only when its tab
              closes or the panel shows another bot. */}
          {panel.tabs.tabs.map((tab) =>
            tab.kind === "web" ? (
              <div
                key={`${botId}:${tab.id}`}
                data-testid={`workspace-web-pane-${tab.id}`}
                hidden={tab.id !== active?.id}
                className={tab.id === active?.id ? "flex min-h-0 flex-1 flex-col" : "hidden"}
              >
                <WebPreviewTab url={tab.url} onNavigate={(url) => panel.navigate(tab.id, url)} />
              </div>
            ) : null,
          )}
        </div>
      </div>
    </ResizableSidePanel>
  );
}

/** What an empty panel offers, as Codex's "Open a surface". */
function OpenSurface({ onOpen }: { onOpen: (surface: WorkspaceSurface) => void }) {
  return (
    <div data-testid="workspace-empty" className="grid h-full place-items-center px-6">
      <div className="w-56">
        <p className="mb-2 text-center text-body-sm font-medium text-foreground">
          <Trans>Open a surface</Trans>
        </p>
        <ul className="space-y-0.5">
          {SURFACES.map((surface) => {
            const Icon = SURFACE_ICONS[surface];
            return (
              <li key={surface}>
                <button
                  type="button"
                  onClick={() => onOpen(surface)}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-body-sm text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon size={14} aria-hidden />
                  {surfaceLabel(surface)}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/**
 * The sandbox a web preview runs in. A page from another site keeps its own origin, so it works
 * as in a browser; a page from Rakazo's own origin loses it, so it can never reach the app.
 */
export function webPreviewSandbox(url: string, appOrigin = window.location.origin): string {
  const base =
    "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads";
  let sameOrigin = true;
  try {
    sameOrigin = new URL(url).origin === appOrigin;
  } catch {
    /* An address that does not parse is treated as the app's own. */
  }
  return sameOrigin ? base : `${base} allow-same-origin`;
}

/** A web page in the panel: an address bar, reload and open in a new tab over the page. */
export function WebPreviewTab({
  url,
  onNavigate,
}: {
  url: string;
  onNavigate: (url: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(url ? null : "");
  const [invalid, setInvalid] = useState(false);
  const [reloads, setReloads] = useState(0);

  function submit() {
    const next = webTabUrl(editing ?? url);
    if (!next) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setEditing(null);
    if (next === url) setReloads((n) => n + 1);
    else onNavigate(next);
  }

  return (
    <div data-testid="workspace-web" className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-sidebar-border ps-1.5 pe-1.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t`Reload`}
          disabled={!url}
          onClick={() => setReloads((n) => n + 1)}
        >
          <RotateCw size={14} aria-hidden />
        </Button>
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <input
            data-testid="workspace-web-url"
            aria-label={t`Address`}
            aria-invalid={invalid || undefined}
            spellCheck={false}
            // biome-ignore lint/a11y/noAutofocus: a new web tab exists to type an address into.
            autoFocus={!url}
            placeholder={t`Type a web address`}
            value={editing ?? url}
            onChange={(event) => {
              setInvalid(false);
              setEditing(event.target.value);
            }}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => {
              if (url) setEditing(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && url) {
                setEditing(null);
                setInvalid(false);
                event.currentTarget.blur();
              }
            }}
            className="h-7 w-full truncate rounded-md bg-muted/60 px-2.5 text-body-sm text-foreground outline-none placeholder:text-muted-foreground focus:bg-muted aria-invalid:ring-1 aria-invalid:ring-destructive"
          />
        </form>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t`Open in new tab`}
          disabled={!url}
          onClick={() => {
            if (url) window.open(url, "_blank", "noopener,noreferrer");
          }}
        >
          <ExternalLink size={14} aria-hidden />
        </Button>
      </div>
      {invalid ? (
        <p role="alert" className="px-3 pt-2 text-body-sm text-destructive">
          <Trans>Only http and https addresses open here.</Trans>
        </p>
      ) : null}
      <div className="relative min-h-0 flex-1 bg-background">
        {url ? (
          <iframe
            key={`${url}#${reloads}`}
            data-testid="workspace-web-frame"
            title={t`Web preview`}
            src={url}
            sandbox={webPreviewSandbox(url)}
            referrerPolicy="no-referrer"
            className="block h-full w-full border-0 bg-white"
          />
        ) : (
          <div className="grid h-full place-items-center px-8 text-center text-body text-muted-foreground/80">
            <Trans>Type an address to preview a page beside the chat.</Trans>
          </div>
        )}
      </div>
      {url ? (
        <p className="shrink-0 border-t border-sidebar-border px-3 py-1.5 text-body-sm text-muted-foreground">
          <Trans>
            Some sites don't allow being shown inside another app. If the page stays blank, open it
            in a new tab.
          </Trans>
        </p>
      ) : null}
    </div>
  );
}
