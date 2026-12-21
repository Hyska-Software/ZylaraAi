import {
  AlertCircle,
  CheckCircle2,
  Circle,
  CircleDashed,
  CircleDot,
  type LucideIcon,
} from 'lucide-react';
import { i18n } from '@/lib/i18n';
import { TONE_TEXT, type GenUIStatusTone } from '../genuiTone';

/**
 * Semântica visual dos estados usados por `checklist` e pelos itens de `list`.
 *
 * O texto (`label`) é obrigatório para leitores de tela: nenhum estado pode ser
 * comunicado apenas pela cor. A cor vem do design system (tons unificados em
 * `genuiTone.ts`).
 */
export type GenUIStatus = 'done' | 'active' | 'pending' | 'disabled' | 'error';

type GenUIStatusKey =
  | 'status.done'
  | 'status.active'
  | 'status.pending'
  | 'status.disabled'
  | 'status.error';

/** Resolved per call so the current locale is always applied. */
const t = i18n.getFixedT(null, 'genui');

interface GenUIStatusMeta {
  label: string;
  icon: LucideIcon;
  className: string;
  tone: GenUIStatusTone;
}

interface GenUIStatusDefinition {
  labelKey: GenUIStatusKey;
  icon: LucideIcon;
  tone: GenUIStatusTone;
}

const STATUS_META: Record<GenUIStatus, GenUIStatusDefinition> = {
  done: { labelKey: 'status.done', icon: CheckCircle2, tone: 'success' },
  active: { labelKey: 'status.active', icon: CircleDot, tone: 'accent' },
  pending: { labelKey: 'status.pending', icon: Circle, tone: 'neutral' },
  disabled: { labelKey: 'status.disabled', icon: CircleDashed, tone: 'neutral' },
  error: { labelKey: 'status.error', icon: AlertCircle, tone: 'danger' },
};

/** Normaliza um status vindo de props; desconhecido cai no default `pending`. */
export function statusKey(status: string | undefined): GenUIStatus {
  if (status && Object.hasOwn(STATUS_META, status)) return status as GenUIStatus;
  return 'pending';
}

/**
 * Metadados (texto + ícone + cor) de um status, com fallback defensivo.
 *
 * O rótulo é resolvido a cada chamada para acompanhar a troca de idioma.
 */
export function statusMeta(status: string | undefined): GenUIStatusMeta {
  const key = statusKey(status);
  const meta = STATUS_META[key];
  return {
    label: t(meta.labelKey),
    icon: meta.icon,
    className: key === 'pending' || key === 'disabled' ? 'text-foreground-subtle' : TONE_TEXT[meta.tone],
    tone: meta.tone,
  };
}
