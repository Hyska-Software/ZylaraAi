import { useMemo } from 'react';

import {
  AGENT_AVATAR_GRID_SIZE,
  type MascotAvatar,
  mascotSprite,
} from '@/lib/agentAvatar';
import { cn } from '@/lib/utils';

/** Built-in pixel-art mascot renderer. All geometry lives in `agentAvatar.ts`. */
export function AgentMascot({
  avatar,
  className,
  running = false,
}: {
  avatar: MascotAvatar;
  className?: string;
  running?: boolean;
}) {
  const sprite = useMemo(() => mascotSprite(avatar), [avatar]);

  return (
    <svg
      viewBox={`0 0 ${AGENT_AVATAR_GRID_SIZE} ${AGENT_AVATAR_GRID_SIZE}`}
      className={cn('size-full', className)}
      shapeRendering="crispEdges"
      aria-hidden
      focusable="false"
    >
      {sprite.body.map((run) => (
        <rect
          key={`body-${run.y}-${run.x}`}
          x={run.x}
          y={run.y}
          width={run.width}
          height={1}
          fill={run.fill}
        />
      ))}
      <g className={running ? 'agent-avatar-eyes-running' : undefined}>
        {sprite.face.map((run) => (
          <rect
            key={`face-${run.y}-${run.x}`}
            x={run.x}
            y={run.y}
            width={run.width}
            height={1}
            fill={run.fill}
          />
        ))}
      </g>
    </svg>
  );
}
