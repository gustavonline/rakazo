import type { BotAvatarSet } from "@rakazo/contracts";
import { splitPeerLabel, workingElapsedLabel } from "@rakazo/core";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { BotAvatar, GroupAvatar } from "@rakazo/ui-web";
import { useEffect, useState } from "react";

export function CollaborationMarker({
  color,
  avatarSet,
  identity,
  label,
  peerName,
  onClick,
}: {
  color: string;
  avatarSet?: BotAvatarSet;
  identity: string;
  label: string;
  peerName: string;
  onClick: () => void;
}) {
  const parts = splitPeerLabel(label, peerName);
  return (
    <div className="flex min-w-0 max-w-full justify-center">
      <button
        type="button"
        data-testid="peer-receipt-chip"
        aria-label={label}
        onClick={onClick}
        className="inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-body-sm text-muted-foreground transition-colors hover:text-foreground/75 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
      >
        {parts.before ? <span className="whitespace-pre-wrap">{parts.before}</span> : null}
        <BotAvatar avatarSet={avatarSet} color={color} identity={identity} size={16} />
        {parts.name ? (
          <span dir="auto" className="truncate font-medium">
            {parts.name}
          </span>
        ) : null}
        {parts.after ? <span className="whitespace-pre-wrap">{parts.after}</span> : null}
      </button>
    </div>
  );
}

/** Re-renders every second while `since` is set, so a running clock stays current. */
function useNow(since: string | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return now;
}

/**
 * The working bot with what it is doing right now, such as its current tool call. After a minute
 * it also shows how long the work has run, so a long step does not look stalled.
 */
export function ActiveBotGlyph({
  bots,
  label,
  since,
}: {
  bots: GroupAvatarMember[];
  label: string;
  since?: string;
}) {
  const elapsed = workingElapsedLabel(since, useNow(since));
  return (
    <div role="status" className="flex min-h-10 min-w-0 items-center gap-2.5 px-1">
      <GroupAvatar members={bots} size={28} />
      <span
        key={label}
        dir="auto"
        className="block min-w-0 truncate text-body-lg text-muted-foreground animate-in fade-in-0 slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"
      >
        <span className="text-shimmer">{label}</span>
      </span>
      {elapsed ? (
        // Outside the live region's announced text: a ticking clock would be read every second.
        <span
          aria-hidden
          data-testid="working-elapsed"
          className="shrink-0 text-body-sm tabular-nums text-muted-foreground"
        >
          {elapsed}
        </span>
      ) : null}
    </div>
  );
}

/** A bot whose run is paused until someone answers its card or takes over its screen. */
export function WaitingBotLine({ bot, label }: { bot: GroupAvatarMember; label: string }) {
  return (
    <div
      role="status"
      data-testid="waiting-line"
      className="flex min-h-10 min-w-0 items-center gap-2.5 px-1"
    >
      <GroupAvatar members={[bot]} size={28} />
      <span dir="auto" className="block min-w-0 truncate text-body-lg text-muted-foreground">
        {label}
      </span>
    </div>
  );
}
