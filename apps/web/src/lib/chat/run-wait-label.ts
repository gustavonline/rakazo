import { t } from "@lingui/core/macro";
import type { RunWaitKind } from "@rakazo/core";

/** What the status line says while a bot's run is paused for someone. */
export function waitingLabel(kind: RunWaitKind, yours: boolean): string {
  switch (kind) {
    case "approval":
      return yours ? t`Waiting for your approval` : t`Waiting for approval`;
    case "takeover":
      return yours ? t`Waiting for you to take over the screen` : t`Waiting for a takeover`;
    default:
      return yours ? t`Waiting for your answer` : t`Waiting for an answer`;
  }
}
