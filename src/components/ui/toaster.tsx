import {
  AlertCircle,
  CheckCircle2,
  Info,
  LoaderCircle,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Toaster, type ToasterProps } from 'sonner';

import { cn } from '@/lib/utils';

const APP_TOAST_ICONS: ToasterProps['icons'] = {
  success: <CheckCircle2 aria-hidden="true" className="size-4" strokeWidth={1.75} />,
  info: <Info aria-hidden="true" className="size-4" strokeWidth={1.75} />,
  warning: <TriangleAlert aria-hidden="true" className="size-4" strokeWidth={1.75} />,
  error: <AlertCircle aria-hidden="true" className="size-4" strokeWidth={1.75} />,
  loading: (
    <LoaderCircle
      aria-hidden="true"
      className="size-4 animate-spin motion-reduce:animate-none"
      strokeWidth={1.75}
    />
  ),
  close: <X aria-hidden="true" className="size-3.5" strokeWidth={1.75} />,
};

export interface AppToasterProps {
  theme: 'light' | 'dark';
  dismissLabel: string;
  className?: string;
}

/**
 * Global Sonner toaster with the Clesson icon set. The visual recipe (layered
 * surface, tone glint, semantic icon tile, action/close states and reduced
 * motion) lives in `src/styles/globals.css` under `.zylara-toaster`.
 */
export function AppToaster({ theme, dismissLabel, className }: AppToasterProps) {
  return (
    <Toaster
      className={cn('zylara-toaster', className)}
      position="bottom-right"
      theme={theme}
      closeButton
      icons={APP_TOAST_ICONS}
      toastOptions={{ closeButtonAriaLabel: dismissLabel }}
    />
  );
}
