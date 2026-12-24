import type {
  AgentAvatar,
  AgentAvatarBody,
  AgentAvatarColor,
  AgentAvatarExpression,
  AgentAvatarFace,
  AgentAvatarShape,
} from './types';
import {
  CONTRAST_TEXT_DARK,
  CONTRAST_TEXT_LIGHT,
  contrastRatio,
  hexToRgb,
  normalizeHexColor,
  relativeLuminance,
} from './contrast';

export { HEX_COLOR_PATTERN, normalizeHexColor } from './contrast';

/** Square pixel grid used by every built-in mascot sprite. */
export const AGENT_AVATAR_GRID_SIZE = 12;

/** Top-left cell of the 8×5 face mask inside the 12×12 sprite. */
export const AGENT_AVATAR_FACE_ANCHOR = { x: 2, y: 4 } as const;
export const AGENT_AVATAR_FACE_WIDTH = 8;
export const AGENT_AVATAR_FACE_HEIGHT = 5;

export const MASCOT_INK_LIGHT = CONTRAST_TEXT_LIGHT;
export const MASCOT_INK_DARK = CONTRAST_TEXT_DARK;

export type MascotAvatar = Extract<AgentAvatar, { kind: 'mascot' }>;

export interface MascotPalette {
  base: string;
  highlight: string;
  shade: string;
  ink: string;
}

export interface MascotRectRun {
  x: number;
  y: number;
  width: number;
  fill: string;
}

export interface MascotSprite {
  palette: MascotPalette;
  body: MascotRectRun[];
  face: MascotRectRun[];
}

export interface AgentAvatarBodySpec {
  value: AgentAvatarBody;
  labelKey: string;
  /** 12×12 pixel grid: '.' transparent, '#' base, '+' highlight, '-' shade. */
  rows: readonly string[];
}

export interface AgentAvatarExpressionSpec {
  value: AgentAvatarExpression;
  labelKey: string;
  /** 8×5 face mask: '.' skip, 'o' ink. Placed at `AGENT_AVATAR_FACE_ANCHOR`. */
  face: readonly string[];
}

export interface AgentAvatarColorSpec {
  value: AgentAvatarColor;
  labelKey: string;
  hex: string;
}

export const AGENT_AVATAR_SHAPES: readonly { value: AgentAvatarShape; labelKey: string }[] = [
  { value: 'mascot', labelKey: 'avatarLabels.shape.mascot' },
  { value: 'circle', labelKey: 'avatarLabels.shape.circle' },
  { value: 'rounded', labelKey: 'avatarLabels.shape.rounded' },
  { value: 'square', labelKey: 'avatarLabels.shape.square' },
];

export const AGENT_AVATAR_FACES: readonly { value: AgentAvatarFace; labelKey: string }[] = [
  { value: 'white', labelKey: 'avatarLabels.face.white' },
  { value: 'black', labelKey: 'avatarLabels.face.black' },
];

/* Avatar colours are content, not UI chrome: the palette is intentionally
   hardcoded here (same exception as the coloured file icons). */
export const AGENT_AVATAR_COLORS: readonly AgentAvatarColorSpec[] = [
  { value: 'green', labelKey: 'avatarLabels.color.green', hex: '#3BA55D' },
  { value: 'blue', labelKey: 'avatarLabels.color.blue', hex: '#5865F2' },
  { value: 'red', labelKey: 'avatarLabels.color.red', hex: '#ED4245' },
  { value: 'orange', labelKey: 'avatarLabels.color.orange', hex: '#FAA81A' },
  { value: 'purple', labelKey: 'avatarLabels.color.purple', hex: '#9B59B6' },
  { value: 'teal', labelKey: 'avatarLabels.color.teal', hex: '#1ABC9C' },
  { value: 'pink', labelKey: 'avatarLabels.color.pink', hex: '#EB459E' },
  { value: 'yellow', labelKey: 'avatarLabels.color.yellow', hex: '#FEE75C' },
  { value: 'emerald', labelKey: 'avatarLabels.color.emerald', hex: '#2ECC71' },
  { value: 'coral', labelKey: 'avatarLabels.color.coral', hex: '#FF7A5C' },
  { value: 'gray', labelKey: 'avatarLabels.color.gray', hex: '#C7CCD1' },
  { value: 'silver', labelKey: 'avatarLabels.color.silver', hex: '#F8FAFC' },
  { value: 'indigo', labelKey: 'avatarLabels.color.indigo', hex: '#4F46E5' },
  { value: 'lavender', labelKey: 'avatarLabels.color.lavender', hex: '#C4B5FD' },
  { value: 'magenta', labelKey: 'avatarLabels.color.magenta', hex: '#D946EF' },
  { value: 'crimson', labelKey: 'avatarLabels.color.crimson', hex: '#B91C1C' },
  { value: 'rose', labelKey: 'avatarLabels.color.rose', hex: '#FB7185' },
  { value: 'amber', labelKey: 'avatarLabels.color.amber', hex: '#F59E0B' },
  { value: 'lime', labelKey: 'avatarLabels.color.lime', hex: '#84CC16' },
  { value: 'mint', labelKey: 'avatarLabels.color.mint', hex: '#6EE7B7' },
  { value: 'sky', labelKey: 'avatarLabels.color.sky', hex: '#38BDF8' },
  { value: 'navy', labelKey: 'avatarLabels.color.navy', hex: '#1E3A8A' },
  { value: 'brown', labelKey: 'avatarLabels.color.brown', hex: '#8B5E34' },
  { value: 'slate', labelKey: 'avatarLabels.color.slate', hex: '#64748B' },
];

export const AGENT_AVATAR_BODIES: readonly AgentAvatarBodySpec[] = [
  {
    value: 'mascot',
    labelKey: 'avatarLabels.body.mascot',
    rows: [
      '..++....++..',
      '.+##+..+##+.',
      '.+###++###-.',
      '.+########-.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '.+########-.',
      '..+######-..',
      '...+-----...',
    ],
  },
  {
    value: 'circle',
    labelKey: 'avatarLabels.body.circle',
    rows: [
      '....++++....',
      '..++####++..',
      '.+########+.',
      '.+########-.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..+-####--..',
      '....+---....',
    ],
  },
  {
    value: 'bubble',
    labelKey: 'avatarLabels.body.bubble',
    rows: [
      '..++++++++..',
      '.+########+.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '.+-----###-.',
      '.......+#-..',
      '........+-..',
    ],
  },
  {
    value: 'rounded',
    labelKey: 'avatarLabels.body.rounded',
    rows: [
      '..++++++++..',
      '.+########+.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..+-------..',
    ],
  },
  {
    value: 'square',
    labelKey: 'avatarLabels.body.square',
    rows: [
      '............',
      '.++++++++++.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '.+---------.',
      '............',
    ],
  },
  {
    value: 'drop',
    labelKey: 'avatarLabels.body.drop',
    rows: [
      '.....++.....',
      '....+##+....',
      '....+##-....',
      '...+####+...',
      '..+######+..',
      '..+######-..',
      '.+########+.',
      '.+########-.',
      '+##########+',
      '.+########-.',
      '..+######-..',
      '...+-----...',
    ],
  },
  {
    value: 'blob',
    labelKey: 'avatarLabels.body.blob',
    rows: [
      '...+++++....',
      '..+#####++..',
      '.+########+.',
      '.+########-.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '.+########-.',
      '..+#######-.',
      '...+------..',
    ],
  },
  {
    value: 'hex',
    labelKey: 'avatarLabels.body.hex',
    rows: [
      '...++++++...',
      '..+######+..',
      '.+########+.',
      '.+########-.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..+######-..',
      '...+-----...',
    ],
  },
  {
    value: 'diamond',
    labelKey: 'avatarLabels.body.diamond',
    rows: [
      '.....++.....',
      '....+##+....',
      '...+####+...',
      '..+######+..',
      '.+########+.',
      '+##########+',
      '+##########-',
      '.+########-.',
      '..+######-..',
      '...+####-...',
      '....+##-....',
      '.....+-.....',
    ],
  },
  {
    value: 'star',
    labelKey: 'avatarLabels.body.star',
    rows: [
      '.....++.....',
      '....+##+....',
      '...+####+...',
      '...+####-...',
      '+++######+++',
      '.+########-.',
      '..+######-..',
      '..+######-..',
      '..+##--##-..',
      '..+#-..+#-..',
      '.+#-....+#+.',
      '.+-......+-.',
    ],
  },
  {
    value: 'heart',
    labelKey: 'avatarLabels.body.heart',
    rows: [
      '...++..++...',
      '..+##++##+..',
      '.+########+.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..+######+..',
      '....+##+....',
    ],
  },
  {
    value: 'cloud',
    labelKey: 'avatarLabels.body.cloud',
    rows: [
      '..++....++..',
      '.+###++###+.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..########..',
      '............',
    ],
  },
  {
    value: 'paw',
    labelKey: 'avatarLabels.body.paw',
    rows: [
      '..+..++..+..',
      '..+##++##+..',
      '.+########+.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '...######...',
      '............',
    ],
  },
  {
    value: 'shield',
    labelKey: 'avatarLabels.body.shield',
    rows: [
      '..++++++++..',
      '.+########+.',
      '.##########.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..+######-..',
      '....+--.....',
    ],
  },
  {
    value: 'leaf',
    labelKey: 'avatarLabels.body.leaf',
    rows: [
      '.....++.....',
      '....+##+....',
      '...+####+...',
      '..+######+..',
      '.+########+.',
      '.+########+.',
      '.+########+.',
      '.+########+.',
      '.+########+.',
      '..+######+..',
      '...+####+...',
      '....+--.....',
    ],
  },
  {
    value: 'flame',
    labelKey: 'avatarLabels.body.flame',
    rows: [
      '.....++.....',
      '....+##+....',
      '...+####+...',
      '..+######+..',
      '.+########+.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..+######-..',
      '...+----....',
    ],
  },
  {
    value: 'bolt',
    labelKey: 'avatarLabels.body.bolt',
    rows: [
      '....++++....',
      '...+####+...',
      '..+######+..',
      '.+########..',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..+######-..',
      '...+----....',
    ],
  },
  {
    value: 'capsule',
    labelKey: 'avatarLabels.body.capsule',
    rows: [
      '...++++++...',
      '..+######+..',
      '.+########+.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.+########+.',
      '..++++++++..',
    ],
  },
  {
    value: 'sun',
    labelKey: 'avatarLabels.body.sun',
    rows: [
      '...+..+.....',
      '..+######+..',
      '.+########+.',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..+######+..',
      '.....+..+...',
    ],
  },
  {
    value: 'comet',
    labelKey: 'avatarLabels.body.comet',
    rows: [
      '++..........',
      '+##+........',
      '.######+....',
      '.+########..',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '+##########+',
      '.##########.',
      '..+######-..',
      '...+----....',
    ],
  },
  {
    value: 'crown',
    labelKey: 'avatarLabels.body.crown',
    rows: [
      '..+..++..+..',
      '..##.##.##..',
      '..##.##.##..',
      '.+########+.',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..--------..',
    ],
  },
  {
    value: 'ghost',
    labelKey: 'avatarLabels.body.ghost',
    rows: [
      '....++++....',
      '..++####++..',
      '.+########+.',
      '+##########+',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##-.##-.##-',
      '............',
    ],
  },
  {
    value: 'rocket',
    labelKey: 'avatarLabels.body.rocket',
    rows: [
      '.....++.....',
      '....+##+....',
      '...+####+...',
      '...+####-...',
      '..+######+..',
      '..+######-..',
      '..+######-..',
      '.++######++.',
      '+++######+++',
      '.++######++.',
      '...+####-...',
      '....+--+....',
    ],
  },
  {
    value: 'planet',
    labelKey: 'avatarLabels.body.planet',
    rows: [
      '....++++....',
      '..++####++..',
      '.+########+.',
      '.+########-.',
      '+##########+',
      '+##########-',
      '++++++++++++',
      '------------',
      '+##########-',
      '.+########-.',
      '..+######-..',
      '....----....',
    ],
  },
  {
    value: 'flower',
    labelKey: 'avatarLabels.body.flower',
    rows: [
      '..+++..+++..',
      '.+###++###+.',
      '.+########+.',
      '++########++',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..+######-..',
      '.+###++###-.',
      '..+++..+++..',
    ],
  },
  {
    value: 'cat',
    labelKey: 'avatarLabels.body.cat',
    rows: [
      '.++......++.',
      '+###+..+###+',
      '+####++####+',
      '+##########+',
      '+##########+',
      '+##########-',
      '+##########-',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..+######-..',
      '...------...',
    ],
  },
  {
    value: 'robot',
    labelKey: 'avatarLabels.body.robot',
    rows: [
      '.....++.....',
      '.....++.....',
      '.++++++++++.',
      '.+########+.',
      '.+########+.',
      '++########++',
      '++########++',
      '++########--',
      '.+########-.',
      '.+########-.',
      '..+######-..',
      '...------...',
    ],
  },
  {
    value: 'mushroom',
    labelKey: 'avatarLabels.body.mushroom',
    rows: [
      '...++++++...',
      '.++######++.',
      '++########++',
      '+##########+',
      '+##########+',
      '+##########-',
      '.+########+.',
      '.+########-.',
      '.+########-.',
      '.+########-.',
      '..+######-..',
      '...------...',
    ],
  },
  {
    value: 'fish',
    labelKey: 'avatarLabels.body.fish',
    rows: [
      '....++++....',
      '...+####+...',
      '..++####++..',
      '.+########+.',
      '+#########..',
      '+#########++',
      '+#########--',
      '+#########--',
      '+#########..',
      '.+########+.',
      '...++##++...',
      '....----....',
    ],
  },
  {
    value: 'cactus',
    labelKey: 'avatarLabels.body.cactus',
    rows: [
      '....++++....',
      '...+####+...',
      '..++####++..',
      '.+++####+++.',
      '+++######+++',
      '+##########+',
      '+##########-',
      '+##########-',
      '.+########-.',
      '..+######-..',
      '...+####-...',
      '....----....',
    ],
  },
];

export const AGENT_AVATAR_EXPRESSIONS: readonly AgentAvatarExpressionSpec[] = [
  {
    value: 'neutral',
    labelKey: 'avatarLabels.expression.neutral',
    face: ['.oo..oo.', '.oo..oo.', '........', '..oooo..', '........'],
  },
  {
    value: 'happy',
    labelKey: 'avatarLabels.expression.happy',
    face: ['.o....o.', 'o.o..o.o', '........', '.o....o.', '..oooo..'],
  },
  {
    value: 'grin',
    labelKey: 'avatarLabels.expression.grin',
    face: ['.oo..oo.', '.oo..oo.', '........', '.oooooo.', '..oooo..'],
  },
  {
    value: 'wink',
    labelKey: 'avatarLabels.expression.wink',
    face: ['.oo...o.', '.oo..o.o', '........', '.o....o.', '..oooo..'],
  },
  {
    value: 'surprised',
    labelKey: 'avatarLabels.expression.surprised',
    face: ['.oo..oo.', '.oo..oo.', '........', '...oo...', '...oo...'],
  },
  {
    value: 'angry',
    labelKey: 'avatarLabels.expression.angry',
    face: ['oo....oo', '.oo..oo.', '........', '..oooo..', '.o....o.'],
  },
  {
    value: 'sad',
    labelKey: 'avatarLabels.expression.sad',
    face: ['.oo..oo.', '.oo..oo.', '........', '..oooo..', '.o....o.'],
  },
  {
    value: 'sleepy',
    labelKey: 'avatarLabels.expression.sleepy',
    face: ['........', '.oo..oo.', '........', '..oooo..', '........'],
  },
  {
    value: 'smug',
    labelKey: 'avatarLabels.expression.smug',
    face: ['.oo..oo.', '........', '........', '...oooo.', '..ooo...'],
  },
  {
    value: 'dizzy',
    labelKey: 'avatarLabels.expression.dizzy',
    face: ['o.o..o.o', '.o....o.', 'o.o..o.o', '........', '.o.oo.o.'],
  },
  {
    value: 'excited',
    labelKey: 'avatarLabels.expression.excited',
    face: ['o.o..o.o', 'o.o..o.o', '........', '..oooo..', '..oooo..'],
  },
  {
    value: 'curious',
    labelKey: 'avatarLabels.expression.curious',
    face: ['.oo..oo.', '..o..o..', '........', '...oo...', '..oooo..'],
  },
  {
    value: 'laughing',
    labelKey: 'avatarLabels.expression.laughing',
    face: ['o.o..o.o', '........', '........', '.oooooo.', '..oooo..'],
  },
  {
    value: 'confused',
    labelKey: 'avatarLabels.expression.confused',
    face: ['.oo..oo.', '...o....', '........', '..oo....', '....oo..'],
  },
  {
    value: 'worried',
    labelKey: 'avatarLabels.expression.worried',
    face: ['o.o..o.o', '..o..o..', '........', '.o....o.', '..oooo..'],
  },
  {
    value: 'crying',
    labelKey: 'avatarLabels.expression.crying',
    face: ['.oo..oo.', '.o....o.', 'o......o', '..oooo..', '.o....o.'],
  },
  {
    value: 'skeptical',
    labelKey: 'avatarLabels.expression.skeptical',
    face: ['.oo...oo', '....o...', '........', '...oooo.', '........'],
  },
  {
    value: 'determined',
    labelKey: 'avatarLabels.expression.determined',
    face: ['o.o..o.o', '.o....o.', '........', '.oooooo.', '........'],
  },
  {
    value: 'love',
    labelKey: 'avatarLabels.expression.love',
    face: ['o.oo.oo.', 'oo...oo.', '........', '...oo...', '..oooo..'],
  },
  {
    value: 'tongue',
    labelKey: 'avatarLabels.expression.tongue',
    face: ['.oo..oo.', '.oo..oo.', '........', '.oooooo.', '...oo...'],
  },
  {
    value: 'cool',
    labelKey: 'avatarLabels.expression.cool',
    face: ['oooooooo', 'o.oooo.o', '........', '...oooo.', '........'],
  },
  {
    value: 'starstruck',
    labelKey: 'avatarLabels.expression.starstruck',
    face: ['.o....o.', 'ooo..ooo', '.o....o.', '........', '..oooo..'],
  },
  {
    value: 'shy',
    labelKey: 'avatarLabels.expression.shy',
    face: ['..oo.oo.', '..oo.oo.', 'o......o', '...oo...', '........'],
  },
  {
    value: 'kiss',
    labelKey: 'avatarLabels.expression.kiss',
    face: ['........', '.oo..oo.', '...oo...', '...oo...', '........'],
  },
  {
    value: 'angel',
    labelKey: 'avatarLabels.expression.angel',
    face: ['..oooo..', '.oo..oo.', '........', '..oooo..', '........'],
  },
  {
    value: 'imp',
    labelKey: 'avatarLabels.expression.imp',
    face: ['oo....oo', '.oo..oo.', '........', '.oooooo.', '..o..o..'],
  },
  {
    value: 'pirate',
    labelKey: 'avatarLabels.expression.pirate',
    face: ['oooo....', 'oooo.oo.', '........', '...oooo.', '........'],
  },
  {
    value: 'queasy',
    labelKey: 'avatarLabels.expression.queasy',
    face: ['.oo..oo.', '..o..o..', '........', '.o.oo.o.', '........'],
  },
  {
    value: 'goofy',
    labelKey: 'avatarLabels.expression.goofy',
    face: ['.oo...o.', '.oo...o.', '........', '.oooooo.', '...oo...'],
  },
  {
    value: 'cyclops',
    labelKey: 'avatarLabels.expression.cyclops',
    face: ['..oooo..', '..oooo..', '........', '.oooooo.', '........'],
  },
];

export const DEFAULT_AGENT_AVATAR: MascotAvatar = {
  kind: 'mascot',
  shape: 'mascot',
  body: 'mascot',
  expression: 'neutral',
  color: 'blue',
  face: 'white',
};

export const AGENT_AVATAR_BODY_BY_ID = new Map(
  AGENT_AVATAR_BODIES.map((body) => [body.value, body] as const),
);
export const AGENT_AVATAR_EXPRESSION_BY_ID = new Map(
  AGENT_AVATAR_EXPRESSIONS.map((expression) => [expression.value, expression] as const),
);
export const AGENT_AVATAR_COLOR_BY_ID = new Map(
  AGENT_AVATAR_COLORS.map((color) => [color.value, color] as const),
);

const FALLBACK_BODY = AGENT_AVATAR_BODY_BY_ID.get('mascot')!;
const FALLBACK_EXPRESSION = AGENT_AVATAR_EXPRESSION_BY_ID.get('neutral')!;
const FALLBACK_COLOR = AGENT_AVATAR_COLOR_BY_ID.get('blue')!;

/** Base color of a mascot avatar: a valid custom hex overrides the preset `color`. */
export function mascotColorHex(
  avatar: Pick<MascotAvatar, 'color' | 'colorCustom'>,
): string {
  const custom = normalizeHexColor(avatar.colorCustom);
  if (custom) return custom;
  return (AGENT_AVATAR_COLOR_BY_ID.get(avatar.color) ?? FALLBACK_COLOR).hex;
}

function rgbToHex(r: number, g: number, b: number): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toLowerCase();
}

function mixChannel(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Picks white or dark ink, whichever contrasts more with the body color. */
export function mascotInkColor(hex: string): string {
  const background = relativeLuminance(hex);
  const lightContrast = contrastRatio(relativeLuminance(MASCOT_INK_LIGHT), background);
  const darkContrast = contrastRatio(relativeLuminance(MASCOT_INK_DARK), background);
  return lightContrast >= darkContrast ? MASCOT_INK_LIGHT : MASCOT_INK_DARK;
}

/** Effective face ink color: a valid `faceColor` hex or the automatic contrast against the body. */
export function mascotFaceColorHex(
  avatar: Pick<MascotAvatar, 'color' | 'colorCustom' | 'faceColor'>,
): string {
  return normalizeHexColor(avatar.faceColor) ?? mascotInkColor(mascotColorHex(avatar));
}

/** Base, top-left highlight, bottom-right shade and contrast ink for a body color. */
export function mascotPalette(hex: string): MascotPalette {
  const base = normalizeHexColor(hex) ?? FALLBACK_COLOR.hex;
  const [r, g, b] = hexToRgb(base);
  return {
    base,
    highlight: rgbToHex(mixChannel(r, 255, 0.34), mixChannel(g, 255, 0.34), mixChannel(b, 255, 0.34)),
    shade: rgbToHex(mixChannel(r, 0, 0.24), mixChannel(g, 0, 0.24), mixChannel(b, 0, 0.24)),
    ink: mascotInkColor(base),
  };
}

function gridRuns(
  rows: readonly string[],
  fillFor: (cell: string) => string | null,
): MascotRectRun[] {
  const runs: MascotRectRun[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const fill = fillFor(row[x]);
      if (!fill) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < row.length && fillFor(row[end]) === fill) end += 1;
      runs.push({ x, y, width: end - x, fill });
      x = end;
    }
  });
  return runs;
}

/** Resolved pixel runs for a mascot: opaque body cells plus face ink cells. */
export function mascotSprite(
  avatar: Pick<MascotAvatar, 'body' | 'expression' | 'color'> & {
    colorCustom?: string;
    faceColor?: string;
  },
): MascotSprite {
  const body = AGENT_AVATAR_BODY_BY_ID.get(avatar.body) ?? FALLBACK_BODY;
  const expression = AGENT_AVATAR_EXPRESSION_BY_ID.get(avatar.expression) ?? FALLBACK_EXPRESSION;
  const palette = {
    ...mascotPalette(mascotColorHex(avatar)),
    ink: mascotFaceColorHex(avatar),
  };
  const bodyRuns = gridRuns(body.rows, (cell) => {
    if (cell === '#') return palette.base;
    if (cell === '+') return palette.highlight;
    if (cell === '-') return palette.shade;
    return null;
  });
  const faceRuns = gridRuns(expression.face, (cell) => (cell === 'o' ? palette.ink : null)).map(
    (run) => ({
      ...run,
      x: run.x + AGENT_AVATAR_FACE_ANCHOR.x,
      y: run.y + AGENT_AVATAR_FACE_ANCHOR.y,
    }),
  );
  return { palette, body: bodyRuns, face: faceRuns };
}

export function agentAvatarForEmoji(value: string): AgentAvatar {
  return { kind: 'emoji', shape: 'rounded', value: value.trim() || '🤖' };
}

export function isMascotAvatar(avatar: AgentAvatar): avatar is MascotAvatar {
  return avatar.kind === 'mascot';
}

export function mascotVariant(
  avatar: AgentAvatar,
  patch: Partial<
    Pick<
      MascotAvatar,
      'body' | 'expression' | 'color' | 'colorCustom' | 'faceColor' | 'face'
    >
  >,
): AgentAvatar {
  if (!isMascotAvatar(avatar)) return avatar;
  const next: MascotAvatar = { ...avatar, ...patch };
  if ('colorCustom' in patch && !next.colorCustom) delete next.colorCustom;
  if ('faceColor' in patch && !next.faceColor) delete next.faceColor;
  return next;
}
