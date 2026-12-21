import { cn } from '@/lib/utils';
import { genUIIcon } from '../icons';
import type { GenUITone } from '../genuiTone';

export interface GenUIIconBadgeProps {
  /** Nome do ícone na whitelist do contrato. */
  icon: string;
  className?: string;
  tone?: GenUITone;
}

/**
 * Tile de ícone (estilo `.ic` do Clesson) usado nos cabeçalhos de `section`,
 * `card` e listas. Decorativo por definição (sempre acompanha um título/label
 * textual): fica `aria-hidden`. Nome fora da whitelist não renderiza nada.
 */
export function GenUIIconBadge({ icon, className, tone = 'accent' }: GenUIIconBadgeProps) {
  const Icon = genUIIcon(icon);
  if (!Icon) return null;
  return (
    <span
      aria-hidden
      data-tone={tone}
      className={cn('genui-icon-tile size-7 shrink-0', className)}
    >
      <Icon aria-hidden className="size-4" strokeWidth={1.8} />
    </span>
  );
}
