import {
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';

export interface SidebarContextMenuAnchor {
  x: number;
  y: number;
}

export interface SidebarContextMenuState {
  open: boolean;
  setOpen: (open: boolean) => void;
  anchor: SidebarContextMenuAnchor;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
}

/**
 * Right-click context menu state for a sidebar card, anchored at the pointer
 * position relative to the card. The ContextMenu key and Shift+F10 open it at
 * the card's top-left corner for keyboard users.
 */
export function useSidebarContextMenu(): SidebarContextMenuState {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<SidebarContextMenuAnchor>({ x: 0, y: 0 });

  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setAnchor({
      x: Math.min(Math.max(event.clientX - rect.left, 0), Math.max(rect.width, 0)),
      y: Math.min(Math.max(event.clientY - rect.top, 0), Math.max(rect.height, 0)),
    });
    setOpen(true);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
    event.preventDefault();
    event.stopPropagation();
    setAnchor({ x: 12, y: 12 });
    setOpen(true);
  };

  return { open, setOpen, anchor, onContextMenu, onKeyDown };
}
