// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  importAgentAvatarImage: vi.fn(),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open }));
vi.mock('@/lib/api', () => ({ api: { importAgentAvatarImage: mocks.importAgentAvatarImage } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import { AgentAvatarPicker } from './AgentAvatarPicker';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import type { AgentAvatar } from '@/lib/types';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPicker(value: AgentAvatar = DEFAULT_AGENT_AVATAR) {
  const onChange = vi.fn();
  render(<AgentAvatarPicker value={value} onChange={onChange} />);
  return onChange;
}

function openTab(name: string) {
  // Radix Tabs activates on pointer/mouse down, not on a bare click.
  fireEvent.mouseDown(screen.getByRole('tab', { name }));
}

describe('AgentAvatarPicker', () => {
  it('mostra as abas Forma, Cor e Rosto para o mascote, sem controle de formato', () => {
    renderPicker();
    expect(screen.getByRole('tab', { name: 'Forma' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Cor' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Rosto' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Quadrado' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Preto' })).toBeNull();
    const avatarMark = document.querySelector<HTMLElement>('[data-avatar-kind]');
    expect(avatarMark?.className).not.toContain('bg-surface-active/70');
    expect(avatarMark?.parentElement?.className).not.toContain('agent-frame');
  });

  it('troca o corpo para estrela', () => {
    const onChange = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Corpo Estrela' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ body: 'star' }));
  });

  it('seleciona uma nova silhueta de coração', () => {
    const onChange = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Corpo Coração' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ body: 'heart' }));
  });

  it('troca a cor predefinida para vermelho e limpa a cor personalizada', () => {
    const onChange = renderPicker({
      ...DEFAULT_AGENT_AVATAR,
      color: 'blue',
      colorCustom: '#00ff7f',
    });
    openTab('Cor');
    fireEvent.click(screen.getByRole('button', { name: 'Cor Vermelho' }));
    const next = onChange.mock.calls[0][0] as AgentAvatar;
    expect(next).toMatchObject({ kind: 'mascot', color: 'red' });
    expect(next).not.toHaveProperty('colorCustom');
  });

  it('aplica uma cor personalizada pelo seletor nativo', () => {
    const onChange = renderPicker();
    openTab('Cor');
    const picker = screen.getByLabelText('Escolher cor personalizada');
    expect(picker.getAttribute('type')).toBe('color');
    expect((picker as HTMLInputElement).value).toBe('#5865f2');
    fireEvent.change(picker, { target: { value: '#00c8ff' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'mascot', color: 'blue', colorCustom: '#00c8ff' }),
    );
  });

  it('aplica uma cor hexadecimal digitada e sinaliza valor inválido', () => {
    const onChange = renderPicker();
    openTab('Cor');
    const input = screen.getByLabelText('Cor hexadecimal');
    fireEvent.change(input, { target: { value: '#0F8' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ colorCustom: '#00ff88' }),
    );

    fireEvent.change(input, { target: { value: 'roxo' } });
    expect(screen.getByText('Use uma cor hexadecimal como #5865F2')).toBeTruthy();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('mostra a cor personalizada salvando sobrepondo a predefinição', () => {
    renderPicker({
      ...DEFAULT_AGENT_AVATAR,
      color: 'red',
      colorCustom: '#112233',
    });
    openTab('Cor');
    expect((screen.getByLabelText('Cor hexadecimal') as HTMLInputElement).value).toBe(
      '#112233',
    );
    expect(
      screen.getByRole('button', { name: 'Cor Vermelho' }).getAttribute('aria-pressed'),
    ).toBe('false');
    expect(
      screen.getByRole('button', { name: 'Cor Azul' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('escolhe uma cor predefinida para o rosto e mantém a cor do corpo', () => {
    const onChange = renderPicker({ ...DEFAULT_AGENT_AVATAR, faceColor: '#ed4245' });
    openTab('Cor');
    expect(
      screen.getByRole('button', { name: 'Cor do rosto Vermelho' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      screen.getByRole('button', { name: 'Cor Vermelho' }).getAttribute('aria-pressed'),
    ).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Cor do rosto Azul' }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'mascot', color: 'blue', faceColor: '#5865f2' }),
    );
  });

  it('volta o rosto para a cor automática de contraste', () => {
    const onChange = renderPicker({ ...DEFAULT_AGENT_AVATAR, faceColor: '#5865f2' });
    openTab('Cor');
    const auto = screen.getByRole('button', {
      name: 'Usar cor automática de contraste para o rosto',
    });
    expect(auto.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(auto);
    const next = onChange.mock.calls[0][0] as AgentAvatar;
    expect(next).not.toHaveProperty('faceColor');
    expect(next).toMatchObject({ kind: 'mascot', color: 'blue' });
  });

  it('aplica uma cor personalizada ao rosto pelo seletor nativo', () => {
    const onChange = renderPicker({ ...DEFAULT_AGENT_AVATAR, faceColor: '#5865f2' });
    openTab('Cor');
    const picker = screen.getByLabelText('Escolher cor personalizada do rosto');
    expect(picker.getAttribute('type')).toBe('color');
    expect((picker as HTMLInputElement).value).toBe('#5865f2');
    fireEvent.change(picker, { target: { value: '#00c8ff' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'mascot', faceColor: '#00c8ff' }),
    );
  });

  it('aplica cor hexadecimal do rosto e sinaliza valor inválido', () => {
    const onChange = renderPicker();
    openTab('Cor');
    const input = screen.getByLabelText('Cor hexadecimal do rosto');
    fireEvent.change(input, { target: { value: '#0F8' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ faceColor: '#00ff88' }),
    );

    fireEvent.change(input, { target: { value: 'roxo' } });
    expect(screen.getByText('Use uma cor hexadecimal como #5865F2')).toBeTruthy();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('troca a expressão para feliz na aba Rosto', () => {
    const onChange = renderPicker();
    openTab('Rosto');
    fireEvent.click(screen.getByRole('button', { name: 'Expressão Feliz' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ expression: 'happy' }));
  });

  it('troca o corpo para coroa e foguete', () => {
    const onChange = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Corpo Coroa' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ body: 'crown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Corpo Foguete' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ body: 'rocket' }));
  });

  it('seleciona uma nova cor predefinida índigo', () => {
    const onChange = renderPicker();
    openTab('Cor');
    fireEvent.click(screen.getByRole('button', { name: 'Cor Índigo' }));
    const next = onChange.mock.calls[0][0] as AgentAvatar;
    expect(next).toMatchObject({ color: 'indigo' });
    expect(next).not.toHaveProperty('colorCustom');
  });

  it('troca a expressão para ciclope na aba Rosto', () => {
    const onChange = renderPicker();
    openTab('Rosto');
    fireEvent.click(screen.getByRole('button', { name: 'Expressão Ciclope' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ expression: 'cyclops' }));
  });

  it('seleciona uma nova expressão empolgada', () => {
    const onChange = renderPicker();
    openTab('Rosto');
    fireEvent.click(screen.getByRole('button', { name: 'Expressão Empolgado' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ expression: 'excited' }));
  });

  it('troca o formato para quadrado em avatares que não são mascote', () => {
    const onChange = renderPicker({
      kind: 'emoji',
      value: '🛠️',
      shape: 'rounded',
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Quadrado' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ shape: 'square' }));
  });

  it('redefine para o mascote padrão limpando a cor personalizada', () => {
    const onChange = renderPicker({
      ...DEFAULT_AGENT_AVATAR,
      color: 'red',
      colorCustom: '#112233',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Redefinir mascote' }));
    expect(onChange).toHaveBeenCalledWith(DEFAULT_AGENT_AVATAR);
  });

  it('envia uma imagem e força o formato círculo a partir de mascote', async () => {
    mocks.open.mockResolvedValue('C:/avatar.png');
    mocks.importAgentAvatarImage.mockResolvedValue('data:image/png;base64,AAAA');
    const onChange = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: /Enviar imagem/ }));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({
        kind: 'image',
        dataUrl: 'data:image/png;base64,AAAA',
        shape: 'circle',
      }),
    );
    expect(mocks.importAgentAvatarImage).toHaveBeenCalledWith('C:/avatar.png');
  });
});
