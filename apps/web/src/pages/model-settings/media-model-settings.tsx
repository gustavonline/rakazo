import { Trans, useLingui } from "@lingui/react/macro";
import type {
  MediaGenerationLimits,
  MediaModelOption,
  MediaModelRole,
  SettingsScope,
} from "@rakazo/contracts";
import {
  MEDIA_HOSTED_IMAGE_RUN_LIMIT,
  MEDIA_IMAGE_RUN_LIMIT,
  MEDIA_REFERENCE_IMAGE_LIMIT,
} from "@rakazo/contracts";
import { Label, SectionHeading, Switch } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { spaceQueries, useSave } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { errorText } from "../../lib/query/user-error";
import type { RoleModelOption } from "./role-model-picker";
import { RoleModelPicker, rolePickerTrigger } from "./role-model-picker";

const pickerOption = (option: MediaModelOption): RoleModelOption => ({
  provider: option.provider,
  providerName: option.connectionLabel,
  id: option.modelId,
  label: option.label,
  billing: "api_key",
  credentialId: option.credentialId,
});

/** The image and video models bots use, shown once one of the member's connections makes them. */
export function MediaModelSettings({
  userId,
  spaceId,
  scope,
  connectionIds,
}: {
  userId: string;
  spaceId: string;
  scope: SettingsScope;
  /** The member's connections, whose models these lists offer. */
  connectionIds: readonly string[];
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = spaceQueries(userId, spaceId);
  const input = { expectedUserId: userId, scope };
  const { data } = useQuery({
    queryKey: [...queries.models.media.queryKey({ input }), connectionIds],
    queryFn: () => rpc.models.media(input, { context: { spaceId } }),
  });
  const save = useSave({
    stale: [queries.models.media.key()],
    save: (choice: { role: MediaModelRole; option: MediaModelOption | null }, client) =>
      client.models.setMedia({
        role: choice.role,
        ...(choice.option
          ? { credentialId: choice.option.credentialId, modelId: choice.option.modelId }
          : {}),
        expectedUserId: userId,
        scope,
      }),
  });
  const saveLimits = useSave({
    stale: [queries.models.media.key()],
    save: (limits: MediaGenerationLimits, client) =>
      client.models.setMediaLimits({ ...limits, expectedUserId: userId, scope }),
  });
  const limits = data?.limits ?? {
    maxImagesPerRun: MEDIA_IMAGE_RUN_LIMIT.default,
    maxHostedImagesPerRun: MEDIA_HOSTED_IMAGE_RUN_LIMIT.default,
    maxReferenceImages: MEDIA_REFERENCE_IMAGE_LIMIT.default,
  };
  const titles: Record<MediaModelRole, string> = { image: t`Image model`, video: t`Video model` };
  const sections = (["image", "video"] as const).map((role) => {
    const view = data?.[role];
    if (!view?.options.length) return null;
    const pendingOption = save.pending && save.input?.role === role ? save.input.option : undefined;
    const pinned = pendingOption !== undefined ? pendingOption !== null : Boolean(view.pinned);
    const matchBotModel = !pinned;
    const shown =
      pendingOption ??
      view.options.find(
        (option) =>
          option.credentialId === view.selected?.credentialId &&
          option.modelId === view.selected.modelId,
      ) ??
      view.options[0];
    const toggleId = `media-match-bot-${role}`;
    return (
      <section key={role} className="mb-8" data-testid={`model-role-${role}`}>
        <div className="mb-2.5 flex min-h-7 items-center">
          <SectionHeading variant="heading">{titles[role]}</SectionHeading>
        </div>
        <ol className="divide-y divide-border rounded-xl border border-border">
          <li className="flex min-h-[52px] items-center justify-between gap-3 py-2.5 px-3">
            <div className="min-w-0">
              <Label htmlFor={toggleId} className="text-body font-normal">
                <Trans>Match bot’s model</Trans>
              </Label>
              <p className="text-body-sm text-muted-foreground">
                {role === "image" ? (
                  <Trans>Use each bot’s own provider when it supports images</Trans>
                ) : (
                  <Trans>Use each bot’s own provider when it supports video</Trans>
                )}
              </p>
            </div>
            <Switch
              id={toggleId}
              checked={matchBotModel}
              disabled={save.pending}
              onCheckedChange={(checked) => {
                if (checked) {
                  save.run({ role, option: null });
                } else if (shown) {
                  save.run({ role, option: shown });
                }
              }}
            />
          </li>
          <li className="flex min-h-[52px] items-center gap-2.5 py-2 ps-3 pe-2">
            <RoleModelPicker
              trigger={rolePickerTrigger(shown?.label ?? " ", shown?.connectionLabel)}
              label={t`Change ${titles[role]}`}
              options={view.options.map(pickerOption)}
              current={
                shown && {
                  provider: shown.provider,
                  modelId: shown.modelId,
                  credentialId: shown.credentialId,
                }
              }
              providers={[]}
              disabled={save.pending}
              onPick={(picked) => {
                const option = view.options.find(
                  (entry) =>
                    entry.credentialId === picked?.credentialId && entry.modelId === picked.id,
                );
                if (option) save.run({ role, option });
              }}
              onConnect={() => undefined}
            />
          </li>
        </ol>
        {save.error && save.input?.role === role ? (
          <p role="alert" className="mt-2 text-body text-destructive">
            {errorText(save.error)}
          </p>
        ) : null}
      </section>
    );
  });
  return (
    <>
      {sections}
      {data?.image?.options.length ? (
        <ol className="mb-8 divide-y divide-border rounded-xl border border-border">
          <LimitNumber
            id="media-image-run-limit"
            label={<Trans>Images per message</Trans>}
            hint={<Trans>On your own accounts. Default is 4.</Trans>}
            value={limits.maxImagesPerRun}
            min={MEDIA_IMAGE_RUN_LIMIT.min}
            max={MEDIA_IMAGE_RUN_LIMIT.max}
            disabled={saveLimits.pending}
            onCommit={(maxImagesPerRun) =>
              saveLimits.run({
                ...limits,
                maxImagesPerRun,
                maxHostedImagesPerRun: Math.min(limits.maxHostedImagesPerRun, maxImagesPerRun),
              })
            }
          />
          <LimitNumber
            id="media-hosted-image-run-limit"
            label={<Trans>Hosted credit images</Trans>}
            hint={
              <Trans>
                Charged images per message. Default is 2, and never above images per message.
              </Trans>
            }
            value={limits.maxHostedImagesPerRun}
            min={MEDIA_HOSTED_IMAGE_RUN_LIMIT.min}
            max={Math.min(MEDIA_HOSTED_IMAGE_RUN_LIMIT.max, limits.maxImagesPerRun)}
            disabled={saveLimits.pending}
            onCommit={(maxHostedImagesPerRun) =>
              saveLimits.run({ ...limits, maxHostedImagesPerRun })
            }
          />
          <LimitNumber
            id="media-reference-image-limit"
            label={<Trans>Reference images</Trans>}
            hint={<Trans>Earlier images one new image can build on. Default is 3.</Trans>}
            value={limits.maxReferenceImages}
            min={MEDIA_REFERENCE_IMAGE_LIMIT.min}
            max={MEDIA_REFERENCE_IMAGE_LIMIT.max}
            disabled={saveLimits.pending}
            onCommit={(maxReferenceImages) => saveLimits.run({ ...limits, maxReferenceImages })}
          />
        </ol>
      ) : null}
      {saveLimits.error ? (
        <p role="alert" className="mb-8 text-body text-destructive">
          {errorText(saveLimits.error)}
        </p>
      ) : null}
    </>
  );
}

function LimitNumber({
  id,
  label,
  hint,
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  id: string;
  label: ReactNode;
  hint: ReactNode;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <li className="flex min-h-[52px] items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <label htmlFor={id} className="text-body">
          {label}
        </label>
        <p className="text-body-sm text-muted-foreground">{hint}</p>
      </div>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={draft}
        disabled={disabled}
        className="h-9 w-20 rounded-lg border border-border bg-transparent text-center text-body text-foreground"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const next = Number(draft);
          if (!Number.isInteger(next) || next < min || next > max) {
            setDraft(String(value));
            return;
          }
          if (next !== value) onCommit(next);
        }}
      />
    </li>
  );
}
