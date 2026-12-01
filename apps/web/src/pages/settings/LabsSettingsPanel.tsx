import { useLingui } from "@lingui/react/macro";
import type { LabFeature } from "@rakazo/contracts";
import { LAB_FEATURES, withLab } from "@rakazo/contracts";
import { Label, Switch } from "@rakazo/ui-web";
import { useId } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSave } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";

/**
 * Every Labs feature this account can see: the ones it switches, and the ones the server turns on
 * for everyone, shown on and locked with a note so a feature never seems to be missing.
 */
export function LabsSettingsPanel({
  labs,
  available,
  deploymentLabs = [],
  onLabsChange,
}: {
  labs: readonly LabFeature[];
  available: readonly LabFeature[];
  /** Features the server turns on for everyone (SIDE_PANEL_ENABLED, TICKET_BOARD_ENABLED). */
  deploymentLabs?: readonly LabFeature[];
  /** Saves the whole list; rejects after rolling back. */
  onLabsChange: (labs: LabFeature[], client: RpcClient) => Promise<void>;
}) {
  const { t } = useLingui();
  const id = useId();
  const save = useSave({ save: (next: LabFeature[], client) => onLabsChange(next, client) });
  const copy: Record<LabFeature, { title: string; description: string }> = {
    board: { title: t`Board`, description: t`A kanban board of tickets your bots can work on` },
    "side-panel": {
      title: t`Side panel`,
      description: t`Your bot's computer beside the chat, for you and the bot to use together`,
    },
  };

  const shown = LAB_FEATURES.filter(
    (feature) => available.includes(feature) || deploymentLabs.includes(feature),
  );

  return (
    <div className="space-y-2">
      <SettingsGroup data-testid="settings-labs">
        {shown.map((feature) => {
          const onServer = deploymentLabs.includes(feature);
          return (
            <SettingsRow
              key={feature}
              label={
                <>
                  <Label
                    htmlFor={`${id}-${feature}`}
                    className="text-body font-normal text-foreground"
                  >
                    {copy[feature].title}
                  </Label>
                  <p
                    id={`${id}-${feature}-description`}
                    className="mt-0.5 text-body-sm text-muted-foreground"
                  >
                    {copy[feature].description}
                    {onServer ? (
                      <span
                        data-testid={`lab-${feature}-server-note`}
                        className="mt-0.5 block text-body-sm text-muted-foreground"
                      >
                        {t`Enabled on this server`}
                      </span>
                    ) : null}
                  </p>
                </>
              }
              control={
                <Switch
                  id={`${id}-${feature}`}
                  aria-describedby={`${id}-${feature}-description`}
                  data-testid={`lab-${feature}-toggle`}
                  checked={onServer || labs.includes(feature)}
                  disabled={onServer || save.pending}
                  onCheckedChange={(checked) => save.run(withLab(labs, feature, checked))}
                />
              }
            />
          );
        })}
      </SettingsGroup>
      {save.error ? (
        <p role="alert" className="text-body-sm text-destructive">
          {t`Couldn't update Labs`}
        </p>
      ) : null}
    </div>
  );
}
