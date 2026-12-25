import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImagePlus, Pipette, Sparkles } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { toast } from 'sonner';

import { AgentAvatar } from './AgentAvatar';
import { AgentTab } from './AgentSurfaces';
import {
  Button,
  Input,
  SegmentedControl,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  AGENT_AVATAR_BODIES,
  AGENT_AVATAR_COLORS,
  AGENT_AVATAR_EXPRESSIONS,
  AGENT_AVATAR_SHAPES,
  DEFAULT_AGENT_AVATAR,
  isMascotAvatar,
  mascotColorHex,
  mascotFaceColorHex,
  mascotVariant,
  normalizeHexColor,
} from '@/lib/agentAvatar';
import type {
  AgentAvatar as AgentAvatarSpec,
  AgentAvatarShape,
} from '@/lib/types';
import { cn } from '@/lib/utils';

export interface AgentAvatarPickerProps {
  value: AgentAvatarSpec;
  onChange: (avatar: AgentAvatarSpec) => void;
  disabled?: boolean;
  className?: string;
}

const LABEL = 'text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle';

function tileClass(selected: boolean): string {
  return cn(
    'agent-frame agent-lift flex aspect-square items-center justify-center rounded-xl p-1.5 transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    selected
      ? 'agent-frame-strong bg-accent-soft/60'
      : 'bg-surface/60 hover:bg-surface-hover/70',
  );
}

/** Controlled avatar customizer shared by the quick dialog and the editor tab. */
export function AgentAvatarPicker({
  value,
  onChange,
  disabled = false,
  className,
}: AgentAvatarPickerProps) {
  const { t } = useTranslation('agents');
  const [uploading, setUploading] = useState(false);
  const mascot = isMascotAvatar(value) ? value : null;
  const customColor = mascot ? normalizeHexColor(mascot.colorCustom) : null;
  const faceColor = mascot ? normalizeHexColor(mascot.faceColor) : null;
  const effectiveFaceColor = mascot ? mascotFaceColorHex(mascot) : '#ffffff';
  const [customDraft, setCustomDraft] = useState(customColor ?? '');
  const [faceDraft, setFaceDraft] = useState(faceColor ?? '');

  useEffect(() => {
    setCustomDraft((draft) =>
      customColor !== null && normalizeHexColor(draft) === customColor ? draft : (customColor ?? ''),
    );
  }, [customColor, value]);

  useEffect(() => {
    setFaceDraft((draft) =>
      faceColor !== null && normalizeHexColor(draft) === faceColor ? draft : (faceColor ?? ''),
    );
  }, [faceColor, value]);

  const pickImage = async () => {
    if (disabled || uploading) return;
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: t('avatar.imageFilter'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }],
    });
    if (!selected || Array.isArray(selected)) return;
    setUploading(true);
    try {
      const dataUrl = await api.importAgentAvatarImage(selected);
      onChange({
        kind: 'image',
        dataUrl,
        shape: value.shape === 'mascot' ? 'circle' : value.shape,
      });
    } catch (error) {
      toast.error(t('avatar.useImageError'), { description: String(error) });
    } finally {
      setUploading(false);
    }
  };

  const updateCustomColor = (raw: string) => {
    if (!mascot) return;
    setCustomDraft(raw);
    const normalized = normalizeHexColor(raw);
    if (normalized) {
      onChange(mascotVariant(mascot, { colorCustom: normalized }));
    }
  };

  const updateFaceColor = (raw: string) => {
    if (!mascot) return;
    setFaceDraft(raw);
    const normalized = normalizeHexColor(raw);
    if (normalized) {
      onChange(mascotVariant(mascot, { faceColor: normalized }));
    }
  };

  const selectFaceColor = (hex: string) => {
    if (!mascot) return;
    const normalized = normalizeHexColor(hex);
    if (!normalized) return;
    setFaceDraft('');
    onChange(mascotVariant(mascot, { faceColor: normalized }));
  };

  const clearFaceColor = () => {
    if (!mascot) return;
    setFaceDraft('');
    onChange(mascotVariant(mascot, { faceColor: undefined }));
  };

  const hexInvalid = customDraft.trim() !== '' && normalizeHexColor(customDraft) === null;
  const faceHexInvalid = faceDraft.trim() !== '' && normalizeHexColor(faceDraft) === null;

  return (
    <div className={cn('space-y-4', className)}>
      <div className="agent-frame relative overflow-hidden rounded-2xl bg-surface/40 px-3 pb-3 pt-9">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="agent-ambient absolute inset-0 opacity-80" />
          <div className="agent-grid absolute inset-0" />
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          className="absolute right-2 top-2 z-10 h-7 rounded-lg px-2 text-[11px] text-foreground-muted"
          onClick={() => {
            setCustomDraft('');
            setFaceDraft('');
            onChange(DEFAULT_AGENT_AVATAR);
          }}
        >
          {t('avatar.reset')}
        </Button>

        <div className="relative flex flex-col items-center gap-3">
          <div className="relative flex items-center justify-center">
            <span
              aria-hidden="true"
              className="agent-halo pointer-events-none absolute size-24 rounded-full bg-accent/25 blur-2xl"
            />
            <AgentAvatar avatar={value} size="xl" className="relative" />
          </div>

          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            loading={uploading}
            disabled={disabled}
            onClick={() => void pickImage()}
            leftIcon={<ImagePlus className="size-4" />}
          >
            {t('avatar.upload')}
          </Button>
          <p className="text-center text-[11px] text-foreground-subtle">
            {t('avatar.uploadHint')}
          </p>
        </div>
      </div>

      {mascot ? (
        <Tabs defaultValue="body" className="space-y-4">
          <TabsList
            className="agent-frame flex w-full gap-1 rounded-xl bg-surface/60 p-1"
            aria-label={t('avatar.tabsAria')}
          >
            <AgentTab value="body" className="flex-1">
              {t('avatar.tabBody')}
            </AgentTab>
            <AgentTab value="color" className="flex-1">
              {t('avatar.tabColor')}
            </AgentTab>
            <AgentTab value="face" className="flex-1">
              {t('avatar.tabFace')}
            </AgentTab>
          </TabsList>

          <TabsContent value="body" className="space-y-2">
            <div role="group" aria-label={t('avatar.body')} className="grid grid-cols-5 gap-2">
              {AGENT_AVATAR_BODIES.map((spec) => {
                const selected = mascot.body === spec.value;
                const variant = mascotVariant(mascot, { body: spec.value });
                return (
                  <button
                    key={spec.value}
                    type="button"
                    aria-label={t('avatar.bodyAria', { label: t(spec.labelKey as never) })}
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => onChange(variant)}
                    className={tileClass(selected)}
                  >
                    <AgentAvatar avatar={variant} size="tile" />
                  </button>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="color" className="space-y-4">
            <section className="space-y-2">
              <p className={LABEL}>{t('avatar.color')}</p>
              <div role="group" aria-label={t('avatar.color')} className="grid grid-cols-6 gap-2">
                {AGENT_AVATAR_COLORS.map((spec) => {
                  const selected = customColor === null && mascot.color === spec.value;
                  return (
                    <button
                      key={spec.value}
                      type="button"
                      aria-label={t('avatar.colorAria', { label: t(spec.labelKey as never) })}
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => {
                        setCustomDraft('');
                        onChange(mascotVariant(mascot, { color: spec.value, colorCustom: undefined }));
                      }}
                      className={tileClass(selected)}
                    >
                      <span
                        className="size-full rounded-lg"
                        style={{ background: spec.hex }}
                      />
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-2">
              <p className={LABEL}>{t('avatar.customColor')}</p>
              <div className="flex items-center gap-2">
                <label
                  className={cn(
                    'agent-frame relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg p-1 transition-colors',
                    'focus-within:ring-2 focus-within:ring-accent/40',
                    customColor !== null
                      ? 'agent-frame-strong bg-accent-soft/60'
                      : 'bg-surface/60 hover:bg-surface-hover/70',
                    disabled && 'pointer-events-none opacity-60',
                  )}
                >
                  <span
                    className="size-full rounded-md"
                    style={{ background: mascotColorHex(mascot) }}
                  />
                  <span className="pointer-events-none absolute flex size-4 items-center justify-center rounded-full bg-background/80">
                    <Pipette className="size-2.5 text-foreground" />
                  </span>
                  <input
                    type="color"
                    value={customColor ?? mascotColorHex(mascot)}
                    onChange={(event) => updateCustomColor(event.target.value)}
                    aria-label={t('avatar.customColorAria')}
                    disabled={disabled}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                </label>
                <Input
                  value={customDraft}
                  onChange={(event) => updateCustomColor(event.target.value)}
                  onBlur={() => {
                    if (!hexInvalid) setCustomDraft(customColor ?? '');
                  }}
                  placeholder={t('avatar.hexColorPlaceholder')}
                  aria-label={t('avatar.hexColorAria')}
                  invalid={hexInvalid}
                  maxLength={7}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={disabled}
                  className="font-mono uppercase"
                />
              </div>
              {hexInvalid ? (
                <p className="text-[11px] text-danger">{t('avatar.hexColorInvalid')}</p>
              ) : null}
            </section>

            <section className="space-y-2 border-t border-border/60 pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className={LABEL}>{t('avatar.faceColor')}</p>
                <button
                  type="button"
                  aria-label={t('avatar.faceColorAutoAria')}
                  aria-pressed={faceColor === null}
                  disabled={disabled}
                  onClick={clearFaceColor}
                  className={cn(
                    'agent-frame inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                    faceColor === null
                      ? 'agent-frame-strong bg-accent-soft/60 text-foreground'
                      : 'bg-surface/60 text-foreground-muted hover:bg-surface-hover/70',
                    disabled && 'pointer-events-none opacity-60',
                  )}
                >
                  <Sparkles className="size-3" />
                  {t('avatar.faceColorAuto')}
                </button>
              </div>
              <div role="group" aria-label={t('avatar.faceColor')} className="grid grid-cols-6 gap-2">
                {AGENT_AVATAR_COLORS.map((spec) => {
                  const selected = faceColor === spec.hex.toLowerCase();
                  return (
                    <button
                      key={`face-${spec.value}`}
                      type="button"
                      aria-label={t('avatar.faceColorAria', { label: t(spec.labelKey as never) })}
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => selectFaceColor(spec.hex)}
                      className={tileClass(selected)}
                    >
                      <span
                        className="size-full rounded-lg"
                        style={{ background: spec.hex }}
                      />
                    </button>
                  );
                })}
              </div>
              <p className={LABEL}>{t('avatar.customColor')}</p>
              <div className="flex items-center gap-2">
                <label
                  className={cn(
                    'agent-frame relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg p-1 transition-colors',
                    'focus-within:ring-2 focus-within:ring-accent/40',
                    faceColor !== null
                      ? 'agent-frame-strong bg-accent-soft/60'
                      : 'bg-surface/60 hover:bg-surface-hover/70',
                    disabled && 'pointer-events-none opacity-60',
                  )}
                >
                  <span
                    className="size-full rounded-md"
                    style={{ background: effectiveFaceColor }}
                  />
                  <span className="pointer-events-none absolute flex size-4 items-center justify-center rounded-full bg-background/80">
                    <Pipette className="size-2.5 text-foreground" />
                  </span>
                  <input
                    type="color"
                    value={effectiveFaceColor}
                    onChange={(event) => updateFaceColor(event.target.value)}
                    aria-label={t('avatar.faceCustomColorAria')}
                    disabled={disabled}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                </label>
                <Input
                  value={faceDraft}
                  onChange={(event) => updateFaceColor(event.target.value)}
                  onBlur={() => {
                    if (!faceHexInvalid) setFaceDraft(faceColor ?? '');
                  }}
                  placeholder={t('avatar.hexColorPlaceholder')}
                  aria-label={t('avatar.faceHexColorAria')}
                  invalid={faceHexInvalid}
                  maxLength={7}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={disabled}
                  className="font-mono uppercase"
                />
              </div>
              {faceHexInvalid ? (
                <p className="text-[11px] text-danger">{t('avatar.hexColorInvalid')}</p>
              ) : null}
            </section>
          </TabsContent>

          <TabsContent value="face" className="space-y-2">
            <div role="group" aria-label={t('avatar.expression')} className="grid grid-cols-5 gap-2">
              {AGENT_AVATAR_EXPRESSIONS.map((spec) => {
                const selected = mascot.expression === spec.value;
                const variant = mascotVariant(mascot, { expression: spec.value });
                return (
                  <button
                    key={spec.value}
                    type="button"
                    aria-label={t('avatar.expressionAria', { label: t(spec.labelKey as never) })}
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => onChange(variant)}
                    className={tileClass(selected)}
                  >
                    <AgentAvatar avatar={variant} size="tile" />
                  </button>
                );
              })}
            </div>
          </TabsContent>
        </Tabs>
      ) : (
        <section className="agent-frame space-y-2 rounded-xl bg-surface/50 p-3">
          <p className={LABEL}>{t('avatar.shape')}</p>
          <SegmentedControl
            options={AGENT_AVATAR_SHAPES.map((option) => ({
              value: option.value,
              label: t(option.labelKey as never),
            }))}
            value={value.shape}
            onChange={(shape) =>
              onChange({ ...value, shape: shape as AgentAvatarShape } as AgentAvatarSpec)
            }
            ariaLabel={t('avatar.shapeAria')}
            size="sm"
            fullWidth
            disabled={disabled}
            className="[&>button]:px-1"
          />
        </section>
      )}
    </div>
  );
}
