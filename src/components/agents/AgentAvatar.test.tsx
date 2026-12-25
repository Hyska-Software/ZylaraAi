// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/components/layout/hooks', () => ({
  useReduceMotion: () => motion.reduced,
}));

import { AgentAvatar } from './AgentAvatar';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import type { AgentAvatar as AgentAvatarSpec } from '@/lib/types';

afterEach(() => {
  cleanup();
  motion.reduced = false;
});

function outer(container: HTMLElement): HTMLElement {
  const element = container.querySelector<HTMLElement>('[data-avatar-kind]');
  if (!element) throw new Error('avatar não renderizou');
  return element;
}

function fills(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('svg rect')).map(
    (node) => node.getAttribute('fill') ?? '',
  );
}

describe('AgentAvatar', () => {
  it('renderiza o mascote padrão como sprite pixel-art sem moldura', () => {
    const { container } = render(<AgentAvatar avatar={DEFAULT_AGENT_AVATAR} />);
    const avatar = outer(container);
    expect(avatar.getAttribute('data-avatar-kind')).toBe('mascot');
    expect(avatar.getAttribute('data-avatar-shape')).toBe('mascot');
    const svg = avatar.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 12 12');
    expect(svg?.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(fills(container)).toContain('#5865f2');
    expect(avatar.className).not.toContain('border');
    expect(avatar.className).not.toContain('bg-surface-active/70');
  });

  it('ignora o formato salvo no mascote e nunca desenha moldura', () => {
    const avatar: AgentAvatarSpec = { ...DEFAULT_AGENT_AVATAR, shape: 'circle' };
    const { container } = render(<AgentAvatar avatar={avatar} />);
    const element = outer(container);
    expect(element.className).not.toContain('rounded-full');
    expect(element.className).not.toContain('border');
    expect(element.className).not.toContain('bg-surface-active/70');
  });

  it('mantém o recorte da imagem sem adicionar fundo', () => {
    const dataUrl = 'data:image/png;base64,AAAA';
    const shaped = render(
      <AgentAvatar avatar={{ kind: 'image', dataUrl, shape: 'circle' }} />,
    );
    const shapedOuter = outer(shaped.container);
    expect(shapedOuter.className).toContain('rounded-full');
    expect(shapedOuter.className).not.toContain('bg-surface-active/70');
    const shapedImage = shaped.container.querySelector('img');
    expect(shapedImage?.getAttribute('src')).toBe(dataUrl);
    expect(shapedImage?.className).toContain('object-cover');
    shaped.unmount();

    const bare = render(
      <AgentAvatar avatar={{ kind: 'image', dataUrl, shape: 'mascot' }} />,
    );
    expect(outer(bare.container).className).not.toContain('bg-surface-active/70');
    expect(bare.container.querySelector('img')?.className).toContain('object-contain');
  });

  it('renderiza o emoji legado', () => {
    const { container } = render(
      <AgentAvatar avatar={{ kind: 'emoji', value: '🛠️', shape: 'rounded' }} />,
    );
    const avatar = outer(container);
    expect(avatar.textContent).toBe('🛠️');
    expect(avatar.className).toContain('rounded-xl');
    expect(avatar.className).not.toContain('bg-surface-active/70');
  });

  it('cai no mascote padrão quando o id do corpo é desconhecido', () => {
    const hostile = {
      ...DEFAULT_AGENT_AVATAR,
      body: 'inexistente',
    } as unknown as AgentAvatarSpec;
    const { container } = render(<AgentAvatar avatar={hostile} />);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(fills(container)).toContain('#5865f2');
  });

  it('escolhe a cor de contraste dos olhos e da boca conforme o corpo', () => {
    const blue = render(<AgentAvatar avatar={DEFAULT_AGENT_AVATAR} />);
    expect(fills(blue.container)).toContain('#FFFFFF');
    expect(fills(blue.container)).not.toContain('#111114');
    blue.unmount();

    // A stored face choice no longer changes the ink; contrast wins.
    const blackFace: AgentAvatarSpec = { ...DEFAULT_AGENT_AVATAR, face: 'black' };
    const blueStoredBlack = render(<AgentAvatar avatar={blackFace} />);
    expect(fills(blueStoredBlack.container)).toContain('#FFFFFF');
    expect(fills(blueStoredBlack.container)).not.toContain('#111114');
    blueStoredBlack.unmount();

    const yellow: AgentAvatarSpec = { ...DEFAULT_AGENT_AVATAR, color: 'yellow' };
    const light = render(<AgentAvatar avatar={yellow} />);
    expect(fills(light.container)).toContain('#111114');
    expect(fills(light.container)).not.toContain('#FFFFFF');
  });

  it('usa a cor personalizada no lugar da cor predefinida', () => {
    const avatar: AgentAvatarSpec = {
      ...DEFAULT_AGENT_AVATAR,
      color: 'red',
      colorCustom: '#00c8ff',
    };
    const { container } = render(<AgentAvatar avatar={avatar} />);
    const colors = fills(container);
    expect(colors).toContain('#00c8ff');
    expect(colors).not.toContain('#ed4245');
    expect(colors).toContain('#111114');
  });

  it('usa a cor escolhida para o rosto no lugar do contraste automático', () => {
    const { container } = render(
      <AgentAvatar avatar={{ ...DEFAULT_AGENT_AVATAR, faceColor: '#00c8ff' }} />,
    );
    const colors = fills(container);
    expect(colors).toContain('#00c8ff');
    expect(colors).not.toContain('#FFFFFF');
  });

  it('ignora uma faceColor inválida e volta ao contraste automático', () => {
    const { container } = render(
      <AgentAvatar avatar={{ ...DEFAULT_AGENT_AVATAR, faceColor: 'nope' }} />,
    );
    const colors = fills(container);
    expect(colors).toContain('#FFFFFF');
    expect(colors).not.toContain('nope');
  });

  it('marca execução com distorção e piscada no mascote', () => {
    const { container } = render(
      <AgentAvatar avatar={DEFAULT_AGENT_AVATAR} activity="running" />,
    );
    const element = outer(container);
    expect(element.getAttribute('data-activity')).toBe('running');
    expect(element.getAttribute('data-motion')).toBe('animated');
    expect(element.className).toContain('agent-avatar-running');
    expect(element.querySelector('g.agent-avatar-eyes-running')).not.toBeNull();
  });

  it('mantém o estado estático quando reduceMotion está ativo', () => {
    motion.reduced = true;
    const { container } = render(
      <AgentAvatar avatar={DEFAULT_AGENT_AVATAR} activity="running" />,
    );
    const element = outer(container);
    expect(element.getAttribute('data-activity')).toBe('running');
    expect(element.getAttribute('data-motion')).toBe('reduced');
    expect(element.className).not.toContain('agent-avatar-running');
    expect(element.className).toContain('ring-2');
    expect(element.className).toContain('ring-accent/40');
    expect(element.querySelector('g.agent-avatar-eyes-running')).toBeNull();
  });

  it('não anima quando o avatar está idle', () => {
    const { container } = render(<AgentAvatar avatar={DEFAULT_AGENT_AVATAR} />);
    const element = outer(container);
    expect(element.getAttribute('data-activity')).toBe('idle');
    expect(element.getAttribute('data-motion')).toBe('idle');
    expect(element.className).not.toContain('agent-avatar-running');
    expect(element.querySelector('g.agent-avatar-eyes-running')).toBeNull();
  });

  it('aplica os tamanhos previstos', () => {
    for (const [size, className] of [
      ['sm', 'size-7'],
      ['lg', 'size-14'],
      ['tile', 'size-12'],
      ['xl', 'size-24'],
    ] as const) {
      const { container, unmount } = render(
        <AgentAvatar avatar={DEFAULT_AGENT_AVATAR} size={size} />,
      );
      expect(outer(container).className).toContain(className);
      unmount();
    }
  });
});
