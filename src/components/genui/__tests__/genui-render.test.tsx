// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import interactiveExample from '@data/genui-example-interactive.json';
import { GENUI_ICONS, GENUI_TYPES, parseGenUI, type GenUISpec } from '@/lib/genui';
import { openExternal } from '@/lib/genui/open-external';
import { useUiStore } from '@/lib/store';
import { GenUIBlock } from '../GenUIBlock';
import { GenUIRenderer } from '../GenUIRenderer';
import { GENUI_ICON_MAP, genUIIcon } from '../icons';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('@/lib/genui/open-external', () => ({
  openExternal: vi.fn(() => Promise.resolve(true)),
  isExternalUrl: (url: string) => /^https?:\/\//i.test(url),
}));

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(openExternal).mockClear();
});

afterEach(() => {
  cleanup();
  useUiStore.setState({ layoutMode: 'chat' });
});

/** Monta um bloco ```ui a partir de componentes já em JSON. */
function renderBlock(components: unknown[]) {
  const source = JSON.stringify({ version: 2, components });
  return { source, ...render(<GenUIBlock source={source} />) };
}

/* ------------------------------------------------------------------ */
/* Primitivas base                                                     */
/* ------------------------------------------------------------------ */

describe('renderização das primitivas', () => {
  it('renderiza card com grid de stats, chart e tabela', () => {
    renderBlock([
      {
        type: 'card',
        props: { title: 'Receita do trimestre', subtitle: 'Consolidado por canal' },
        children: [
          {
            type: 'grid',
            props: { columns: 2 },
            children: [
              { type: 'stat', props: { label: 'Receita total', value: 'R$ 12,4 mi', trend: 'up' } },
              { type: 'stat', props: { label: 'Churn', value: '3,1%', trend: 'down' } },
            ],
          },
          {
            type: 'chart',
            props: {
              type: 'bar',
              title: 'Receita mensal',
              data: [
                { label: 'Jul', value: 3.8 },
                { label: 'Ago', value: 4.1 },
              ],
            },
          },
          {
            type: 'table',
            props: {
              columns: ['Canal', 'Valor'],
              rows: [['Direto', 'R$ 6,2 mi']],
            },
          },
        ],
      },
    ]);

    expect(screen.getByText('Receita do trimestre')).toBeTruthy();
    expect(screen.getByText('Consolidado por canal')).toBeTruthy();
    expect(screen.getByText('Receita total')).toBeTruthy();
    expect(screen.getByText('R$ 12,4 mi')).toBeTruthy();
    expect(screen.getByText('Churn')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Receita mensal' })).toBeTruthy();
    expect(screen.getByText('Canal')).toBeTruthy();
    expect(screen.getByText('Direto')).toBeTruthy();
  });

  it('mantém fallback discreto quando table/chart não têm dados suficientes', () => {
    // O parser rejeita tabela sem `columns`/`rows` como erro estrutural; o
    // fallback do renderer é a última defesa para specs antigos/manipulados.
    const spec: GenUISpec = {
      components: [
        { type: 'table', props: { columns: [], rows: [] } },
        { type: 'chart', props: { type: 'bar', title: 'Vazio', data: [] } },
      ],
    };

    render(<GenUIRenderer spec={spec} />);

    expect(screen.getByText('Tabela sem dados.')).toBeTruthy();
    expect(document.body.textContent).toMatch(/nenhum valor|gráfico inválido/i);
  });

  it('distribui as colunas da tabela com colgroup equilibrado', () => {
    renderBlock([
      {
        type: 'table',
        props: {
          columns: ['#', 'Decisão', 'Alternativa descartada', 'Motivo'],
          rows: [
            ['1', 'Harness em Rust', 'Loop no renderer', 'streaming robusto, cancelamento, persistência atômica'],
            ['2', 'SQLite', 'arquivos JSON por conversa', 'consultas, integridade, busca'],
          ],
          caption: 'Decisões registradas',
        },
      },
    ]);

    const table = screen.getByRole('table') as HTMLTableElement;
    expect(table.className).toContain('table-fixed');
    expect(table.className).toContain('zylara-table-balanced');
    expect(table.style.getPropertyValue('--zylara-table-cols')).toBe('4');

    const widths = Array.from(table.querySelectorAll<HTMLTableColElement>('colgroup col')).map((col) =>
      Number.parseFloat(col.style.width),
    );
    expect(widths).toHaveLength(4);
    expect(widths.reduce((total, width) => total + width, 0)).toBeCloseTo(100, 1);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...widths)).toBeLessThanOrEqual(45);
    expect(screen.getByText('Decisões registradas')).toBeTruthy();
  });

  it('renderiza o gráfico de área', () => {
    renderBlock([
      {
        type: 'chart',
        props: {
          type: 'area',
          title: 'Receita acumulada',
          data: [
            { label: 'Jan', value: 1 },
            { label: 'Fev', value: 3 },
          ],
        },
      },
    ]);
    expect(screen.getByRole('img', { name: 'Receita acumulada' })).toBeTruthy();
  });

  it('expõe os dados do heatmap em uma tabela acessível', () => {
    renderBlock([
      {
        type: 'heatmap',
        props: {
          title: 'Retenção',
          columns: ['Semana 1', 'Semana 2'],
          rows: [{ label: 'Coorte A', values: [80, 65] }],
        },
      },
    ]);
    const table = screen.getByRole('table');
    expect(within(table).getByText('Coorte A')).toBeTruthy();
    expect(within(table).getByText('Semana 2')).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* mindmap explorer                                                    */
/* ------------------------------------------------------------------ */

describe('mapa mental interativo', () => {
  const nodes = [
    { id: 'r', label: 'Sistema', description: 'Visão geral' },
    { id: 'a', label: 'Entrada', parent: 'r', description: 'Fontes de dados' },
    { id: 'b', label: 'Saída', parent: 'r' },
    { id: 'c', label: 'Detalhe', parent: 'a' },
  ];

  it('recolhe, expande e seleciona tópicos sem enviar mensagem', () => {
    const suggestions: string[] = [];
    const listener = (event: Event) => suggestions.push((event as CustomEvent<string>).detail);
    window.addEventListener('zylara:suggest', listener);
    try {
      renderBlock([
        {
          type: 'mindmapExplorer',
          props: { title: 'Explorador', defaultDepth: 1, nodes },
        },
      ]);

      // O contorno expõe a árvore navegável; `defaultDepth: 1` recolhe o ramo
      // "Entrada", então o neto "Detalhe" começa oculto.
      fireEvent.click(screen.getByRole('button', { name: 'Contorno' }));
      expect(screen.getByRole('tree', { name: 'Explorador' })).toBeTruthy();
      expect(screen.getByText('Entrada')).toBeTruthy();
      expect(screen.queryByText('Detalhe')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Expandir tudo' }));
      expect(screen.getByText('Detalhe')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Recolher tudo' }));
      expect(screen.queryByText('Detalhe')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Mostrar Entrada' }));
      expect(screen.getByText('Fontes de dados')).toBeTruthy();
      expect(suggestions).toEqual([]);
    } finally {
      window.removeEventListener('zylara:suggest', listener);
    }
  });
});

/* ------------------------------------------------------------------ */
/* actions                                                             */
/* ------------------------------------------------------------------ */

describe('actions', () => {
  it('prompt dispara zylara:suggest com o texto exato e NÃO envia mensagem', async () => {
    const received: string[] = [];
    const dispatched: string[] = [];
    const onSuggest = (event: Event) => received.push((event as CustomEvent<string>).detail);
    const onAny = (event: Event) => dispatched.push(event.type);
    window.addEventListener('zylara:suggest', onSuggest);
    window.addEventListener('zylara:suggest', onAny);
    window.addEventListener('zylara:scroll-bottom', onAny);
    window.addEventListener('zylara:focus-composer', onAny);

    try {
      renderBlock([
        {
          type: 'actions',
          props: {
            items: [
              {
                label: 'Comparar cenários',
                prompt: 'Compare os cenários A e B, canal por canal.',
                tone: 'primary',
                icon: 'arrow-right',
              },
            ],
          },
        },
      ]);

      expect(screen.getByRole('group', { name: 'Ações sugeridas' })).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Comparar cenários' }));
      });

      await waitFor(() => expect(received).toEqual(['Compare os cenários A e B, canal por canal.']));
      // Prompt só preenche o composer: nada de envio (scroll-bottom) ou toast.
      expect(dispatched).toEqual(['zylara:suggest']);
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('zylara:suggest', onSuggest);
      window.removeEventListener('zylara:suggest', onAny);
      window.removeEventListener('zylara:scroll-bottom', onAny);
      window.removeEventListener('zylara:focus-composer', onAny);
    }
  });

  it('copy copia via clipboard e confirma com toast', async () => {
    renderBlock([
      {
        type: 'actions',
        props: { items: [{ label: 'Copiar resumo', copy: 'Resumo do trimestre: alta de 12%.' }] },
      },
    ]);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copiar resumo' }));
    });

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Resumo do trimestre: alta de 12%.'));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Copiado para a área de transferência'),
    );
  });

  it('mais de uma primary ou tone inválido não quebra e normaliza para secondary', () => {
    const spec: GenUISpec = {
      components: [
        {
          type: 'actions',
          props: {
            items: [
              { label: 'Ação um', prompt: 'Primeira', tone: 'primary' },
              { label: 'Ação dois', prompt: 'Segunda', tone: 'primary' },
              { label: 'Ação três', prompt: 'Terceira', tone: 'tone-invalido' },
            ],
          },
        },
      ],
    };

    render(<GenUIRenderer spec={spec} />);

    const first = screen.getByRole('button', { name: 'Ação um' });
    const second = screen.getByRole('button', { name: 'Ação dois' });
    const third = screen.getByRole('button', { name: 'Ação três' });
    expect(first.className).toContain('ui-btn-primary');
    expect(first.className).not.toContain('border-border');
    expect(second.className).toContain('ui-btn-capsule');
    expect(third.className).toContain('ui-btn-capsule');
    expect(second.className).not.toContain('border-border');
    expect(third.className).not.toContain('border-border');
  });
});

/* ------------------------------------------------------------------ */
/* reveal                                                              */
/* ------------------------------------------------------------------ */

describe('reveal', () => {
  const revealChildren = [{ type: 'badge', props: { label: 'Conteúdo interno' } }];

  it('começa fechado e abre ao clicar no summary', () => {
    const { container } = renderBlock([
      { type: 'reveal', props: { title: 'Detalhes da conta' }, children: revealChildren },
    ]);

    const details = container.querySelector('details') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    expect(screen.getByText('Detalhes da conta')).toBeTruthy();
    expect(screen.getByText('Conteúdo interno')).toBeTruthy();

    fireEvent.click(screen.getByText('Detalhes da conta'));
    expect(details.open).toBe(true);
  });

  it('respeita open: true', () => {
    const { container } = renderBlock([
      { type: 'reveal', props: { title: 'Detalhes da conta', open: true }, children: revealChildren },
    ]);

    const details = container.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* diagnósticos                                                        */
/* ------------------------------------------------------------------ */

describe('GenUIBlock — diagnósticos', () => {
  it('JSON inválido degrada para CodeBlock com diagnósticos discretos', () => {
    const source = '{"components": [';
    render(<GenUIBlock source={source} />);

    // O fallback mantém o bloco copiável e mostra o diagnóstico.
    expect(screen.getByText('UI generativa')).toBeTruthy();
    expect(document.body.textContent).toContain('components');
    const diagnostics = screen.getByRole('list', { name: 'Diagnósticos da UI generativa' });
    expect(within(diagnostics).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(diagnostics.textContent).toMatch(/json|inválid|interpret/i);
  });

  it('tipo fora da whitelist degrada com diagnóstico', () => {
    render(<GenUIBlock source={'{"components":[{"type":"iframe","props":{}}]}'} />);

    expect(screen.getByText('UI generativa')).toBeTruthy();
    const diagnostics = screen.getByRole('list', { name: 'Diagnósticos da UI generativa' });
    expect(within(diagnostics).getAllByRole('listitem').length).toBeGreaterThan(0);
  });

  it('bloco com warning renderiza normalizado, sem faixa visual, e loga no console em DEV', () => {
    // `card` de topo sem `title`: lint warning do contrato (`ui.card-title`);
    // a UI continua renderizável, só que normalizada.
    const source = JSON.stringify({
      version: 2,
      components: [
        {
          type: 'card',
          children: [{ type: 'stat', props: { label: 'Receita', value: 'R$ 10' } }],
        },
      ],
    });
    const parsed = parseGenUI(source);
    expect(parsed.spec, parsed.error ?? '').not.toBeNull();
    expect(parsed.warnings.length).toBeGreaterThan(0);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      render(<GenUIBlock source={source} />);

      // Nada de faixa/aviso visual na mensagem.
      expect(screen.queryByText(/UI normalizada/)).toBeNull();
      expect(screen.queryByText(/aviso de design/i)).toBeNull();
      expect(screen.getByText('Receita')).toBeTruthy();

      // Feedback só no console do DevTools, com os diagnósticos estruturados.
      expect(warn).toHaveBeenCalledTimes(1);
      const [title, payload] = warn.mock.calls[0] as [string, Array<{ code: string }>];
      expect(title).toMatch(/Zylara GenUI/);
      expect(payload.some((entry) => entry.code === 'ui.card-title')).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });
});

/* ------------------------------------------------------------------ */
/* correções de a11y/UX (auditoria independente)                       */
/* ------------------------------------------------------------------ */

describe('a11y/UX das primitivas', () => {
  it('o bloco renderizado usa o escopo .zylara-genui (isolamento do prose)', () => {
    renderBlock([
      {
        type: 'reveal',
        props: { title: 'Gabarito' },
        children: [{ type: 'steps', props: { items: [{ title: 'Passo 1' }, { title: 'Passo 2' }] } }],
      },
    ]);
    const scoped = document.querySelector('.zylara-genui');
    expect(scoped).toBeTruthy();
    expect(scoped?.querySelector('details')).toBeTruthy();
  });

  it('steps: current é 1-based e marca o item atual com aria-current="step"', () => {
    renderBlock([
      {
        type: 'steps',
        props: {
          current: 2,
          items: [
            { title: 'Primeiro passo' },
            { title: 'Segundo passo' },
            { title: 'Terceiro passo' },
          ],
        },
      },
    ]);

    expect(screen.getByText('Segundo passo').getAttribute('aria-current')).toBe('step');
    expect(screen.getByText('Primeiro passo').getAttribute('aria-current')).toBeNull();
    expect(screen.getByText('Terceiro passo').getAttribute('aria-current')).toBeNull();
  });

  it('steps: current=0 (default) não marca nenhum passo como atual', () => {
    renderBlock([{ type: 'steps', props: { items: [{ title: 'Alfa' }, { title: 'Beta' }] } }]);
    expect(document.querySelectorAll('[aria-current="step"]').length).toBe(0);
  });

  it('badge sem tone usa o default neutral do contrato', () => {
    renderBlock([{ type: 'badge', props: { label: 'Etiqueta sem tom' } }]);

    const tone = screen.getByText('Etiqueta sem tom').closest('[data-tone]')?.getAttribute('data-tone');
    expect(tone).toBe('neutral');
  });

  it('progress com max=1 exibe percentual em vez de "50/1"', () => {
    renderBlock([{ type: 'progress', props: { label: 'Concluído', value: 0.5, max: 1 } }]);

    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.queryByText('50/1')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Concluído' }).getAttribute('aria-valuenow')).toBe('50');
  });

  it('progress mantém percentual e display coerentes em max=100, max=1 e max=1000', () => {
    renderBlock([
      { type: 'progress', props: { label: 'Percentual', value: 50, max: 100 } },
      { type: 'progress', props: { label: 'Fração', value: 0.5, max: 1 } },
      { type: 'progress', props: { label: 'Escala', value: 250, max: 1000 } },
    ]);

    expect(screen.getAllByText('50%')).toHaveLength(2);
    expect(screen.getByText(/250\/1[.,]?000/)).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Percentual' }).getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByRole('progressbar', { name: 'Fração' }).getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByRole('progressbar', { name: 'Escala' }).getAttribute('aria-valuenow')).toBe('25');
  });

  it('timeline comunica status com texto, não apenas com a cor do dot', () => {
    const { container } = renderBlock([
      {
        type: 'timeline',
        props: {
          items: [
            { title: 'Enviado', status: 'done' },
            { title: 'Em revisão', status: 'active' },
            { title: 'Falhou', status: 'error' },
            { title: 'Aguardando', status: 'pending' },
          ],
        },
      },
    ]);

    expect(screen.getByText('Concluído')).toBeTruthy();
    expect(screen.getByText('Em andamento')).toBeTruthy();
    expect(screen.getByText('Erro')).toBeTruthy();
    expect(screen.getByText('Pendente').className).toContain('sr-only');

    const rows = container.querySelectorAll('li[data-status]');
    expect(rows).toHaveLength(4);
    expect(rows[0].getAttribute('data-status')).toBe('done');
    // O dot colorido (aria-hidden) continua lá; o texto é o que dá o significado.
    expect(rows[0].querySelector('[aria-hidden="true"]')).toBeTruthy();
  });

  it('tabs usa alvos de 32px e content com anel de foco visível', () => {
    renderBlock([
      {
        type: 'tabs',
        children: [
          {
            type: 'stack',
            props: { label: 'Visão geral' },
            children: [{ type: 'badge', props: { label: 'Painel A' } }],
          },
          {
            type: 'stack',
            props: { label: 'Detalhes' },
            children: [{ type: 'badge', props: { label: 'Painel B' } }],
          },
        ],
      },
    ]);

    expect(screen.getByRole('tab', { name: 'Visão geral' }).className).toContain('h-8');
    expect(screen.getByRole('tabpanel').className).toContain('focus-visible:ring-2');
    expect(screen.getByRole('tabpanel').className).toContain('ring-accent/40');
  });

  it('CodeBlock mantém alvo de 32px e aria-label pt-BR no botão copiar', () => {
    renderBlock([
      { type: 'code', props: { code: 'const valor = 42;', language: 'ts', title: 'exemplo.ts' } },
    ]);

    const copy = screen.getByRole('button', { name: 'Copiar código' });
    expect(copy.className).toContain('size-8');
  });
});

/* ------------------------------------------------------------------ */
/* GenUI v3 — section/text/source                                      */
/* ------------------------------------------------------------------ */

describe('v3 — conteúdo informativo', () => {
  it('renderiza section com cabeçalho, divisor e children', () => {
    renderBlock([
      {
        type: 'section',
        props: {
          eyebrow: 'Laboratório interativo',
          title: 'Configure seu agente',
          description: 'Ajuste a missão e as capacidades.',
          icon: 'sparkles',
          divider: true,
        },
        children: [
          { type: 'text', props: { text: 'Escolha uma missão para começar.', variant: 'muted' } },
        ],
      },
    ]);

    expect(screen.getByText('Laboratório interativo')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Configure seu agente' })).toBeTruthy();
    expect(screen.getByText('Ajuste a missão e as capacidades.')).toBeTruthy();
    expect(screen.getByText('Escolha uma missão para começar.')).toBeTruthy();
    expect(document.querySelector('section hr')).toBeTruthy();
  });

  it('renderiza text nos cinco variants do contrato', () => {
    renderBlock([
      { type: 'text', props: { text: 'Corpo do texto' } },
      { type: 'text', props: { text: 'Texto atenuado', variant: 'muted' } },
      { type: 'text', props: { text: 'Texto de abertura', variant: 'lead' } },
      { type: 'text', props: { text: 'Texto forte', variant: 'strong' } },
      { type: 'text', props: { text: 'Texto pequeno', variant: 'small' } },
    ]);

    expect(screen.getByText('Corpo do texto').className).toContain('text-[13px]');
    expect(screen.getByText('Texto atenuado').className).toContain('text-foreground-muted');
    expect(screen.getByText('Texto de abertura').className).toContain('text-[15px]');
    expect(screen.getByText('Texto forte').className).toContain('font-semibold');
    expect(screen.getByText('Texto pequeno').className).toContain('text-foreground-subtle');
  });

  it('source abre o link externo, expõe title e nome acessível em pt-BR', async () => {
    renderBlock([
      {
        type: 'section',
        props: { title: 'Fontes' },
        children: [
          {
            type: 'source',
            props: { label: 'reuters.com', href: 'https://reuters.com/noticia', title: 'Manchete original' },
          },
        ],
      },
    ]);

    const chip = screen.getByRole('button', { name: 'Abrir reuters.com em nova aba' });
    expect(chip.getAttribute('title')).toBe('Manchete original');
    expect(screen.getByText('reuters.com')).toBeTruthy();

    await act(async () => {
      fireEvent.click(chip);
    });
    expect(openExternal).toHaveBeenCalledWith('https://reuters.com/noticia');
  });
});

/* ------------------------------------------------------------------ */
/* GenUI v3 — choices                                                  */
/* ------------------------------------------------------------------ */

/** Escuta o evento que o Composer usa para preencher o textarea. */
function captureSuggestions() {
  const received: string[] = [];
  const listener = (event: Event) => received.push((event as CustomEvent<string>).detail);
  window.addEventListener('zylara:suggest', listener);
  return {
    received,
    stop: () => window.removeEventListener('zylara:suggest', listener),
  };
}

const SINGLE_CHOICES = [
  {
    type: 'choices',
    props: {
      label: 'Missão',
      mode: 'single',
      layout: 'list',
      options: [
        { label: 'Agente de CRM', description: 'Qualifica leads e organiza o funil.' },
        { label: 'Agente programador', description: 'Implementa, revisa e testa código.' },
      ],
      submitLabel: 'Enviar missão',
      submitPrefix: 'Configurar agente com a missão: ',
    },
  },
];

describe('v3 — choices', () => {
  it('single (list): clique troca aria-checked e o envio preenche o composer', async () => {
    const capture = captureSuggestions();
    try {
      renderBlock(SINGLE_CHOICES);

      const first = screen.getByRole('radio', { name: /Agente de CRM/ });
      const second = screen.getByRole('radio', { name: /Agente programador/ });
      const submit = screen.getByRole('button', { name: 'Enviar missão' }) as HTMLButtonElement;

      expect(screen.getByRole('group', { name: 'Missão' })).toBeTruthy();
      expect(first.getAttribute('aria-checked')).toBe('false');
      expect(second.getAttribute('aria-checked')).toBe('false');
      expect(submit.disabled).toBe(true);

      fireEvent.click(second);
      expect(second.getAttribute('aria-checked')).toBe('true');
      expect(first.getAttribute('aria-checked')).toBe('false');

      // Comportamento de rádio: uma nova escolha substitui a anterior.
      fireEvent.click(first);
      expect(first.getAttribute('aria-checked')).toBe('true');
      expect(second.getAttribute('aria-checked')).toBe('false');

      await act(async () => {
        fireEvent.click(submit);
      });

      await waitFor(() =>
        expect(capture.received).toEqual(['Configurar agente com a missão: Agente de CRM']),
      );
      // Prompt só preenche o composer: nada de toast.
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      capture.stop();
    }
  });

  it('without selection: o envio fica desabilitado e não dispara sugestão', async () => {
    const capture = captureSuggestions();
    try {
      renderBlock(SINGLE_CHOICES);
      const submit = screen.getByRole('button', { name: 'Enviar missão' }) as HTMLButtonElement;

      expect(submit.disabled).toBe(true);
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(capture.received).toHaveLength(0);
    } finally {
      capture.stop();
    }
  });

  it('multiple: contador e progresso mudam; envio respeita a ordem das options', async () => {
    const capture = captureSuggestions();
    try {
      renderBlock([
        {
          type: 'choices',
          props: {
            label: 'Capacidades',
            mode: 'multiple',
            countLabel: 'Capacidades habilitadas',
            default: ['RAG e contexto', 'Memória persistente'],
            options: [
              { label: 'Planejamento' },
              { label: 'RAG e contexto' },
              { label: 'Ferramentas' },
              { label: 'Memória persistente' },
            ],
            submitLabel: 'Enviar capacidades',
            submitPrefix: 'Configurar agente com as capacidades: ',
          },
        },
      ]);

      const group = screen.getByRole('group', { name: 'Capacidades' });
      expect(group.getAttribute('data-selected-count')).toBe('2');
      expect(screen.getByText('2/4')).toBeTruthy();
      expect(
        screen.getByRole('progressbar', { name: 'Capacidades habilitadas' }).getAttribute('aria-valuenow'),
      ).toBe('50');

      fireEvent.click(screen.getByRole('checkbox', { name: /Planejamento/ }));
      expect(group.getAttribute('data-selected-count')).toBe('3');
      expect(screen.getByText('3/4')).toBeTruthy();
      expect(
        screen.getByRole('progressbar', { name: 'Capacidades habilitadas' }).getAttribute('aria-valuenow'),
      ).toBe('75');

      fireEvent.click(screen.getByRole('checkbox', { name: /Ferramentas/ }));
      expect(group.getAttribute('data-selected-count')).toBe('4');
      expect(screen.getByText('4/4')).toBeTruthy();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Enviar capacidades' }));
      });

      await waitFor(() =>
        expect(capture.received).toEqual([
          'Configurar agente com as capacidades: Planejamento, RAG e contexto, Ferramentas, Memória persistente',
        ]),
      );
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      capture.stop();
    }
  });

  it('segmented: seleção única e descrição da opção ativa', () => {
    renderBlock([
      {
        type: 'choices',
        props: {
          label: 'Tom',
          layout: 'segmented',
          default: ['Criativo'],
          options: [
            { label: 'Objetivo', description: 'Direto ao ponto.' },
            { label: 'Criativo', description: 'Exploratório e aberto.' },
          ],
          submitLabel: 'Aplicar tom',
        },
      },
    ]);

    const creative = screen.getByRole('radio', { name: 'Criativo' });
    expect(creative.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Exploratório e aberto.')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Objetivo' }));
    expect(screen.getByRole('radio', { name: 'Objetivo' }).getAttribute('aria-checked')).toBe('true');
    expect(creative.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Direto ao ponto.')).toBeTruthy();
    expect(screen.queryByText('Exploratório e aberto.')).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* GenUI v3 — checklist                                                */
/* ------------------------------------------------------------------ */

describe('v3 — checklist', () => {
  it('comunica cada estado com texto acessível e data-status', () => {
    const { container } = renderBlock([
      {
        type: 'checklist',
        props: {
          items: [
            { label: 'Receber objetivo', status: 'done', description: 'Objetivo qualificado.' },
            { label: 'Planejamento', status: 'active' },
            { label: 'Buscar contexto', status: 'pending' },
            { label: 'Etapa desativada', status: 'disabled' },
            { label: 'Verificar execução', status: 'error' },
          ],
        },
      },
    ]);

    for (const statusText of ['Concluído', 'Em andamento', 'Pendente', 'Desativado', 'Erro']) {
      expect(screen.getByText(statusText)).toBeTruthy();
    }
    expect(screen.getByText('Objetivo qualificado.')).toBeTruthy();

    const rows = container.querySelectorAll('li[data-status]');
    expect(rows).toHaveLength(5);
    expect([...rows].map((row) => row.getAttribute('data-status'))).toEqual([
      'done',
      'active',
      'pending',
      'disabled',
      'error',
    ]);
  });

  it('item com icon próprio usa o ícone da whitelist em vez do ícone de status', () => {
    const { container } = renderBlock([
      {
        type: 'checklist',
        props: { items: [{ label: 'Com ícone próprio', status: 'pending', icon: 'target' }] },
      },
    ]);

    const row = container.querySelector('li[data-status]');
    expect(row?.getAttribute('data-status')).toBe('pending');
    expect(row?.querySelector('svg')).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* GenUI v3 — extensões de list/image/badge/card                       */
/* ------------------------------------------------------------------ */

describe('v3 — extensões das primitivas', () => {
  it('list: item com href abre o link externo e itens com icon/status têm ícone leading', async () => {
    renderBlock([
      {
        type: 'list',
        props: {
          items: [
            { text: 'Notícia no portal', href: 'https://example.com/noticia' },
            { text: 'Etapa concluída', status: 'done' },
            { text: 'Ferramenta', icon: 'wrench' },
            { text: 'Item simples' },
          ],
        },
      },
    ]);

    const link = screen.getByRole('button', { name: /Notícia no portal/ });
    await act(async () => {
      fireEvent.click(link);
    });
    expect(openExternal).toHaveBeenCalledWith('https://example.com/noticia');

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows[1].getAttribute('data-status')).toBe('done');
    expect(rows[1].querySelector('svg')).toBeTruthy();
    expect(rows[2].querySelector('svg')).toBeTruthy();
    expect(rows[3].querySelector('svg')).toBeNull();
  });

  it('image: size/aspect expostos em data-* e classes visuais', () => {
    renderBlock([
      { type: 'image', props: { src: 'https://example.com/a.jpg', alt: 'Miniatura', size: 'thumb' } },
      { type: 'image', props: { src: 'https://example.com/b.jpg', alt: 'Avatar', size: 'avatar' } },
      {
        type: 'image',
        props: { src: 'https://example.com/c.jpg', alt: 'Capa', size: 'full', aspect: 'video' },
      },
    ]);

    const thumb = screen.getByRole('img', { name: 'Miniatura' });
    expect(thumb.getAttribute('data-size')).toBe('thumb');
    expect(thumb.className).toContain('w-32');
    expect(thumb.className).toContain('object-cover');

    const avatar = screen.getByRole('img', { name: 'Avatar' });
    expect(avatar.getAttribute('data-size')).toBe('avatar');
    expect(avatar.className).toContain('rounded-full');

    const cover = screen.getByRole('img', { name: 'Capa' });
    expect(cover.getAttribute('data-aspect')).toBe('video');
    expect(cover.className).toContain('aspect-video');
  });

  it('badge com icon renderiza o svg e mantém o tom', () => {
    renderBlock([{ type: 'badge', props: { label: 'Banco de dados', tone: 'success', icon: 'database' } }]);

    const badge = screen.getByText('Banco de dados').closest('[data-tone]');
    expect(badge?.getAttribute('data-tone')).toBe('success');
    expect(badge?.querySelector('svg')).toBeTruthy();
  });

  it('card com icon usa o header à direita e, sem header, flutua no corpo', () => {
    const withHeader = renderBlock([
      {
        type: 'card',
        props: { title: 'Card com ícone', icon: 'layers' },
        children: [{ type: 'text', props: { text: 'Conteúdo do card' } }],
      },
    ]);
    expect(withHeader.container.querySelector('section header svg')).toBeTruthy();
    cleanup();

    const floating = renderBlock([
      {
        type: 'card',
        props: { icon: 'target' },
        children: [{ type: 'text', props: { text: 'Conteúdo flutuante' } }],
      },
    ]);
    expect(floating.container.querySelector('section')?.querySelector('svg')).toBeTruthy();
    expect(screen.getByText('Conteúdo flutuante')).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* exemplo canônico interativo                                          */
/* ------------------------------------------------------------------ */

describe('v3 — exemplo canônico interativo do contrato', () => {
  it('renderiza o data/genui-example-interactive.json sem degradar', () => {
    const source = JSON.stringify(interactiveExample);
    const parsed = parseGenUI(source);
    expect(parsed.spec, parsed.error ?? '').not.toBeNull();
    expect(parsed.error).toBeNull();

    render(<GenUIBlock source={source} />);

    expect(screen.getByText('Laboratório interativo')).toBeTruthy();
    expect(screen.getByText('Configure seu agente')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Missão' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Capacidades' })).toBeTruthy();
    // Defaults do exemplo: 2 de 5 capacidades já selecionadas.
    expect(screen.getByText('2/5')).toBeTruthy();
    expect(screen.getByText('Receber objetivo')).toBeTruthy();
    // Nenhum componente caiu no fallback de tipo não suportado.
    expect(screen.queryByText(/não suportado/i)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* mapa de ícones                                                      */
/* ------------------------------------------------------------------ */

describe('mapa de ícones do contrato', () => {
  it('cobre todos os GENUI_ICONS e não inventa nomes fora da whitelist', () => {
    for (const name of GENUI_ICONS) {
      expect(genUIIcon(name), `ícone "${name}" sem mapeamento lucide`).toBeTruthy();
    }
    expect(Object.keys(GENUI_ICON_MAP).sort()).toEqual([...GENUI_ICONS].sort());
    expect(genUIIcon('nao-existe')).toBeNull();
    expect(genUIIcon(undefined)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* todos os 53 tipos têm caminho de render                             */
/* ------------------------------------------------------------------ */

interface TypeFixture {
  component: Record<string, unknown>;
  assert: () => void;
}

const TYPE_FIXTURES: Record<string, TypeFixture> = {
  card: {
    component: {
      type: 'card',
      props: { title: 'Cartão de teste' },
      children: [{ type: 'badge', props: { label: 'Conteúdo do cartão' } }],
    },
    assert: () => {
      expect(screen.getByText('Cartão de teste')).toBeTruthy();
      expect(screen.getByText('Conteúdo do cartão')).toBeTruthy();
    },
  },
  stack: {
    component: {
      type: 'stack',
      props: { direction: 'row', gap: 'sm' },
      children: [{ type: 'badge', props: { label: 'Etiqueta na pilha' } }],
    },
    assert: () => expect(screen.getByText('Etiqueta na pilha')).toBeTruthy(),
  },
  grid: {
    component: {
      type: 'grid',
      props: { columns: 2 },
      children: [
        { type: 'badge', props: { label: 'Grade um' } },
        { type: 'badge', props: { label: 'Grade dois' } },
      ],
    },
    assert: () => {
      expect(screen.getByText('Grade um')).toBeTruthy();
      expect(screen.getByText('Grade dois')).toBeTruthy();
    },
  },
  tabs: {
    component: {
      type: 'tabs',
      children: [
        {
          type: 'stack',
          props: { label: 'Visão geral' },
          children: [{ type: 'badge', props: { label: 'Painel da aba' } }],
        },
      ],
    },
    assert: () => {
      expect(screen.getByRole('tab', { name: 'Visão geral' })).toBeTruthy();
      expect(screen.getByText('Painel da aba')).toBeTruthy();
    },
  },
  reveal: {
    component: {
      type: 'reveal',
      props: { title: 'Detalhes recolhidos' },
      children: [{ type: 'badge', props: { label: 'Interior recolhido' } }],
    },
    assert: () => {
      expect(screen.getByText('Detalhes recolhidos')).toBeTruthy();
      expect(screen.getByText('Interior recolhido')).toBeTruthy();
    },
  },
  divider: {
    component: { type: 'divider', props: { label: 'Separador' } },
    assert: () => expect(screen.getByText('Separador')).toBeTruthy(),
  },
  table: {
    component: {
      type: 'table',
      props: { columns: ['Coluna A', 'Coluna B'], rows: [['Célula A', 'Célula B']] },
    },
    assert: () => {
      expect(screen.getByText('Coluna A')).toBeTruthy();
      expect(screen.getByText('Célula A')).toBeTruthy();
    },
  },
  chart: {
    component: {
      type: 'chart',
      props: {
        type: 'line',
        title: 'Gráfico de teste',
        data: [
          { label: 'Jan', value: 1 },
          { label: 'Fev', value: 2 },
        ],
      },
    },
    assert: () => expect(screen.getByRole('img', { name: 'Gráfico de teste' })).toBeTruthy(),
  },
  gauge: {
    component: { type: 'gauge', props: { title: 'CPU', value: 72, max: 100, target: 80, suffix: '%' } },
    assert: () => {
      expect(screen.getByRole('img', { name: /CPU/ })).toBeTruthy();
      expect(screen.getAllByText('72%').length).toBeGreaterThan(0);
    },
  },
  funnel: {
    component: {
      type: 'funnel',
      props: {
        title: 'Funil de teste',
        stages: [
          { label: 'Visitas', value: 100 },
          { label: 'Leads', value: 40 },
        ],
      },
    },
    assert: () => {
      expect(screen.getByRole('img', { name: 'Funil de teste' })).toBeTruthy();
      expect(screen.getAllByText('Visitas').length).toBeGreaterThan(0);
    },
  },
  waterfall: {
    component: {
      type: 'waterfall',
      props: {
        title: 'Cascata de teste',
        items: [
          { label: 'Base', value: 100 },
          { label: 'Total', value: 120, kind: 'total' },
        ],
      },
    },
    assert: () => {
      expect(screen.getByRole('img', { name: 'Cascata de teste' })).toBeTruthy();
      expect(screen.getAllByText('Base').length).toBeGreaterThan(0);
    },
  },
  heatmap: {
    component: {
      type: 'heatmap',
      props: {
        title: 'Calor de teste',
        columns: ['A', 'B'],
        rows: [{ label: 'Linha', values: [1, 2] }],
      },
    },
    assert: () => expect(screen.getByRole('img', { name: 'Calor de teste' })).toBeTruthy(),
  },
  scatter: {
    component: {
      type: 'scatter',
      props: {
        title: 'Dispersão de teste',
        points: [
          { x: 1, y: 2 },
          { x: 3, y: 5 },
        ],
      },
    },
    assert: () => expect(screen.getByRole('img', { name: 'Dispersão de teste' })).toBeTruthy(),
  },
  radar: {
    component: {
      type: 'radar',
      props: {
        title: 'Radar de teste',
        axes: [
          { label: 'Um', value: 1 },
          { label: 'Dois', value: 2 },
          { label: 'Três', value: 3 },
        ],
      },
    },
    assert: () => {
      expect(screen.getByRole('img', { name: 'Radar de teste' })).toBeTruthy();
      expect(screen.getAllByText('Um').length).toBeGreaterThan(0);
    },
  },
  candlestick: {
    component: {
      type: 'candlestick',
      props: {
        title: 'Candles de teste',
        items: [
          { label: 'Seg', open: 10, high: 14, low: 9, close: 13 },
          { label: 'Ter', open: 13, high: 15, low: 11, close: 12 },
        ],
      },
    },
    assert: () => expect(screen.getByRole('img', { name: 'Candles de teste' })).toBeTruthy(),
  },
  mindmap: {
    component: {
      type: 'mindmap',
      props: {
        title: 'Mapa de teste',
        layout: 'tree',
        nodes: [
          { id: 'r', label: 'Raiz' },
          { id: 'a', label: 'Ramo A', parent: 'r' },
          { id: 'b', label: 'Ramo B', parent: 'a' },
        ],
      },
    },
    assert: () => {
      expect(screen.getByRole('img', { name: 'Mapa de teste' })).toBeTruthy();
      expect(screen.getAllByText('Ramo A').length).toBeGreaterThan(0);
    },
  },
  mindmapExplorer: {
    component: {
      type: 'mindmapExplorer',
      props: {
        title: 'Explorador de teste',
        defaultDepth: 1,
        nodes: [
          { id: 'r', label: 'Sistema' },
          { id: 'a', label: 'Entrada', parent: 'r' },
          { id: 'b', label: 'Saída', parent: 'r' },
        ],
      },
    },
    assert: () => {
      expect(screen.getByRole('button', { name: 'Expandir tudo' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Recolher tudo' })).toBeTruthy();
      expect(screen.getByRole('group', { name: 'Visões do mapa mental' })).toBeTruthy();
    },
  },
  stat: {
    component: { type: 'stat', props: { label: 'Métrica de teste', value: '42' } },
    assert: () => {
      expect(screen.getByText('Métrica de teste')).toBeTruthy();
      expect(screen.getByText('42')).toBeTruthy();
    },
  },
  progress: {
    component: { type: 'progress', props: { label: 'Progresso de teste', value: 50, max: 100 } },
    assert: () => {
      expect(screen.getByText('Progresso de teste')).toBeTruthy();
      expect(screen.getByText('50%')).toBeTruthy();
    },
  },
  timeline: {
    component: {
      type: 'timeline',
      props: { items: [{ title: 'Evento inicial' }, { title: 'Evento final' }] },
    },
    assert: () => {
      expect(screen.getByText('Evento inicial')).toBeTruthy();
      expect(screen.getByText('Evento final')).toBeTruthy();
    },
  },
  steps: {
    component: {
      type: 'steps',
      props: { items: [{ title: 'Primeiro passo' }, { title: 'Segundo passo' }], current: 1 },
    },
    assert: () => {
      expect(screen.getByText('Primeiro passo')).toBeTruthy();
      expect(screen.getByText('Segundo passo')).toBeTruthy();
    },
  },
  keyvalue: {
    component: {
      type: 'keyvalue',
      props: { items: [{ label: 'Chave de teste', value: 'Valor de teste' }] },
    },
    assert: () => {
      expect(screen.getByText('Chave de teste')).toBeTruthy();
      expect(screen.getByText('Valor de teste')).toBeTruthy();
    },
  },
  list: {
    component: { type: 'list', props: { items: ['Item de teste'] } },
    assert: () => expect(screen.getByText('Item de teste')).toBeTruthy(),
  },
  code: {
    component: {
      type: 'code',
      props: { code: 'const valor = 42;', language: 'ts', title: 'exemplo.ts' },
    },
    assert: () => expect(screen.getByText('exemplo.ts')).toBeTruthy(),
  },
  quote: {
    component: { type: 'quote', props: { text: 'Citação de teste', cite: 'Autora' } },
    assert: () => {
      expect(screen.getByText('Citação de teste')).toBeTruthy();
      expect(screen.getByText('— Autora')).toBeTruthy();
      // Regra de produto: blocos de conteúdo não usam borda (nem unilateral).
      const blockquote = screen.getByText('Citação de teste').closest('blockquote');
      expect(blockquote).toBeTruthy();
      expect(blockquote?.className ?? '').not.toMatch(/border/);
    },
  },
  callout: {
    component: { type: 'callout', props: { title: 'Aviso de teste', text: 'Mensagem do aviso' } },
    assert: () => {
      expect(screen.getByText('Aviso de teste')).toBeTruthy();
      expect(screen.getByText('Mensagem do aviso')).toBeTruthy();
    },
  },
  badge: {
    component: { type: 'badge', props: { label: 'Etiqueta de teste' } },
    assert: () => expect(screen.getByText('Etiqueta de teste')).toBeTruthy(),
  },
  image: {
    component: {
      type: 'image',
      props: { src: 'https://example.com/imagem.png', alt: 'Imagem de teste', caption: 'Legenda' },
    },
    assert: () => {
      expect(screen.getByRole('img', { name: 'Imagem de teste' })).toBeTruthy();
      expect(screen.getByText('Legenda')).toBeTruthy();
    },
  },
  link: {
    component: { type: 'link', props: { href: 'https://example.com', label: 'Link de teste' } },
    assert: () => expect(screen.getByText('Link de teste')).toBeTruthy(),
  },
  actions: {
    component: {
      type: 'actions',
      props: { items: [{ label: 'Ação primitiva', prompt: 'Próximo passo' }] },
    },
    assert: () => expect(screen.getByRole('button', { name: 'Ação primitiva' })).toBeTruthy(),
  },
  section: {
    component: {
      type: 'section',
      props: { title: 'Seção de teste', eyebrow: 'Eyebrow' },
      children: [{ type: 'badge', props: { label: 'Conteúdo da seção' } }],
    },
    assert: () => {
      expect(screen.getByText('Seção de teste')).toBeTruthy();
      expect(screen.getByText('Conteúdo da seção')).toBeTruthy();
    },
  },
  text: {
    component: { type: 'text', props: { text: 'Parágrafo de teste', variant: 'lead' } },
    assert: () => expect(screen.getByText('Parágrafo de teste')).toBeTruthy(),
  },
  source: {
    component: {
      type: 'source',
      props: { label: 'exemplo.com', href: 'https://exemplo.com/pagina' },
    },
    assert: () => {
      expect(screen.getByRole('button', { name: 'Abrir exemplo.com em nova aba' })).toBeTruthy();
      expect(screen.getByText('exemplo.com')).toBeTruthy();
    },
  },
  choices: {
    component: {
      type: 'choices',
      props: {
        label: 'Opções de teste',
        options: [{ label: 'Opção A' }, { label: 'Opção B' }],
        submitLabel: 'Enviar',
      },
    },
    assert: () => {
      expect(screen.getByRole('group', { name: 'Opções de teste' })).toBeTruthy();
      expect(screen.getByRole('radio', { name: 'Opção A' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Enviar' })).toBeTruthy();
    },
  },
  checklist: {
    component: {
      type: 'checklist',
      props: {
        items: [
          { label: 'Item concluído', status: 'done' },
          { label: 'Item pendente', status: 'pending' },
        ],
      },
    },
    assert: () => {
      expect(screen.getByText('Item concluído')).toBeTruthy();
      expect(screen.getByText('Item pendente')).toBeTruthy();
    },
  },
  videoCard: {
    component: {
      type: 'videoCard',
      props: { title: 'Vídeo de teste', thumbnail: 'https://example.com/v.jpg', alt: 'Miniatura do vídeo', href: 'https://example.com/v' },
    },
    assert: () => {
      expect(screen.getByText('Vídeo de teste')).toBeTruthy();
      expect(screen.getByRole('img', { name: 'Miniatura do vídeo' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Assistir Vídeo de teste' })).toBeTruthy();
    },
  },
  newsFeed: {
    component: {
      type: 'newsFeed',
      props: {
        title: 'Notícias',
        items: [{ title: 'Manhã', href: 'https://example.com/a', source: 'Fonte', thumbnail: 'https://example.com/a.jpg', alt: 'Foto da manhã' }],
      },
    },
    assert: () => {
      expect(screen.getByText('Notícias')).toBeTruthy();
      expect(screen.getByText('Manhã')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Abrir Manhã no navegador padrão' })).toBeTruthy();
    },
  },
  linkPreview: {
    component: {
      type: 'linkPreview',
      props: { href: 'https://example.com/artigo', title: 'Artigo', description: 'Resumo do artigo', thumbnail: 'https://example.com/og.png', alt: 'Imagem do artigo' },
    },
    assert: () => {
      expect(screen.getByText('Artigo')).toBeTruthy();
      expect(screen.getByText('Resumo do artigo')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Abrir Artigo no navegador padrão' })).toBeTruthy();
    },
  },
  gallery: {
    component: {
      type: 'gallery',
      props: {
        columns: 2,
        items: [{ src: 'https://example.com/1.png', alt: 'Foto um', caption: 'Legenda um' }],
      },
    },
    assert: () => {
      expect(screen.getByRole('group', { name: 'Galeria de imagens' })).toBeTruthy();
      expect(screen.getByRole('img', { name: 'Foto um' })).toBeTruthy();
      expect(screen.getByText('Legenda um')).toBeTruthy();
    },
  },
  productCard: {
    component: {
      type: 'productCard',
      props: { name: 'Produto', price: 'R$ 10', href: 'https://example.com/p', rating: 4, reviews: 3 },
    },
    assert: () => {
      expect(screen.getByText('Produto')).toBeTruthy();
      expect(screen.getByText('R$ 10')).toBeTruthy();
      expect(screen.getByRole('img', { name: 'Nota 4 de 5' })).toBeTruthy();
    },
  },
  entityCard: {
    component: {
      type: 'entityCard',
      props: { name: 'Pessoa', href: 'https://example.com/pessoa', facts: [{ label: 'Área', value: 'TI' }] },
    },
    assert: () => {
      expect(screen.getByText('Pessoa')).toBeTruthy();
      expect(screen.getByText('Área')).toBeTruthy();
      expect(screen.getByText('TI')).toBeTruthy();
    },
  },
  eventCard: {
    component: {
      type: 'eventCard',
      props: { title: 'Evento', start: 'Amanhã', status: 'scheduled', href: 'https://example.com/e' },
    },
    assert: () => {
      expect(screen.getByText('Evento')).toBeTruthy();
      expect(screen.getByText('Agendado')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Abrir Evento no navegador padrão' })).toBeTruthy();
    },
  },
  mapCard: {
    component: {
      type: 'mapCard',
      props: { label: 'Local', address: 'Rua A', href: 'https://example.com/mapa', badge: 'Matriz' },
    },
    assert: () => {
      expect(screen.getByText('Local')).toBeTruthy();
      expect(screen.getByText('Rua A')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Abrir Local no navegador padrão' })).toBeTruthy();
    },
  },
  comparison: {
    component: {
      type: 'comparison',
      props: {
        title: 'Planos',
        items: [
          { name: 'Básico', price: 'R$ 1', recommended: true },
          { name: 'Pro', price: 'R$ 2' },
        ],
      },
    },
    assert: () => {
      expect(screen.getByText('Planos')).toBeTruthy();
      expect(screen.getByText('Básico')).toBeTruthy();
      expect(screen.getByText('Recomendado')).toBeTruthy();
    },
  },
  codeDiff: {
    component: {
      type: 'codeDiff',
      props: { file: 'a.ts', additions: 1, lines: [{ kind: 'add', text: 'linha nova' }] },
    },
    assert: () => {
      expect(screen.getByText('a.ts')).toBeTruthy();
      expect(screen.getByText('linha nova')).toBeTruthy();
      expect(screen.getByText('+1')).toBeTruthy();
    },
  },
  terminal: {
    component: {
      type: 'terminal',
      props: { command: 'npm test', output: 'ok', exitCode: 0 },
    },
    assert: () => {
      expect(screen.getByText('npm test')).toBeTruthy();
      expect(screen.getByText('ok')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Copiar comando' })).toBeTruthy();
    },
  },
  fileChanges: {
    component: {
      type: 'fileChanges',
      props: { title: 'Alterações', files: [{ path: 'src/a.ts', status: 'modified', additions: 2 }] },
    },
    assert: () => {
      expect(screen.getByText('Alterações')).toBeTruthy();
      expect(screen.getByText('src/a.ts')).toBeTruthy();
      expect(screen.getByText('Modificado')).toBeTruthy();
    },
  },
  testRun: {
    component: {
      type: 'testRun',
      props: { passed: 3, failed: 1, skipped: 0, failures: [{ name: 'teste falho' }] },
    },
    assert: () => {
      expect(screen.getByText('3 aprovados')).toBeTruthy();
      expect(screen.getByText('1 falharam')).toBeTruthy();
      expect(screen.getByText('teste falho')).toBeTruthy();
    },
  },
  agentCard: {
    component: {
      type: 'agentCard',
      props: { name: 'Agente', role: 'Dev', status: 'running' },
      children: [{ type: 'actions', props: { items: [{ label: 'Ver detalhes', prompt: 'Mostre os detalhes do agente.' }] } }],
    },
    assert: () => {
      expect(screen.getByRole('region', { name: 'Agente' })).toBeTruthy();
      expect(screen.getByText('Executando')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Ver detalhes' })).toBeTruthy();
    },
  },
  activityFeed: {
    component: {
      type: 'activityFeed',
      props: { title: 'Atividade', items: [{ actor: 'Ana', action: 'abriu', target: 'PR 1', status: 'done', time: '10:00' }] },
    },
    assert: () => {
      expect(screen.getByText('Atividade')).toBeTruthy();
      expect(screen.getByText('Ana', { exact: false })).toBeTruthy();
      expect(screen.getByText('Concluído')).toBeTruthy();
    },
  },
  quiz: {
    component: {
      type: 'quiz',
      props: { title: 'Quiz de teste', questions: [{ prompt: 'Quanto é 2 + 2?', options: ['4', '5'], answer: '4' }] },
    },
    assert: () => {
      expect(screen.getByText('Quiz de teste')).toBeTruthy();
      expect(screen.getByRole('radiogroup', { name: 'Quanto é 2 + 2?' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Verificar resposta' })).toBeTruthy();
    },
  },
  flashcards: {
    component: { type: 'flashcards', props: { title: 'Cartões', cards: [{ front: 'Frente', back: 'Verso' }] } },
    assert: () => {
      expect(screen.getByText('Cartões')).toBeTruthy();
      expect(screen.getAllByText('Frente').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('button', { name: 'Mostrar verso' }).length).toBeGreaterThan(0);
    },
  },
  carousel: {
    component: {
      type: 'carousel',
      props: { title: 'Carrossel', items: [{ title: 'Item A' }, { title: 'Item B' }] },
    },
    assert: () => {
      expect(screen.getByRole('region', { name: 'Carrossel' })).toBeTruthy();
      expect(screen.getByText('Item A')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Próximo item' })).toBeTruthy();
    },
  },
  walkthrough: {
    component: {
      type: 'walkthrough',
      props: { title: 'Guia' },
      children: [
        { type: 'stack', props: { label: 'Intro' }, children: [{ type: 'text', props: { text: 'Conteúdo do passo' } }] },
        { type: 'stack', props: { label: 'Fim' }, children: [{ type: 'text', props: { text: 'Fim do guia' } }] },
      ],
    },
    assert: () => {
      expect(screen.getByText('Guia')).toBeTruthy();
      expect(screen.getByText('Conteúdo do passo')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Intro' })).toBeTruthy();
    },
  },
  lesson: {
    component: {
      type: 'lesson',
      props: { title: 'Lição', objective: 'Aprender conceitos', sections: [{ title: 'Seção um' }] },
    },
    assert: () => {
      expect(screen.getByText('Lição')).toBeTruthy();
      expect(screen.getByText('Aprender conceitos')).toBeTruthy();
      expect(screen.getByText('Seção um')).toBeTruthy();
    },
  },
  glossary: {
    component: { type: 'glossary', props: { items: [{ term: 'Termo', definition: 'Definição' }] } },
    assert: () => {
      expect(screen.getByText('Termo')).toBeTruthy();
      expect(screen.getByText('Definição')).toBeTruthy();
    },
  },
  examplePair: {
    component: { type: 'examplePair', props: { before: 'Valor antes', after: 'Valor depois' } },
    assert: () => {
      expect(screen.getByText('Valor antes')).toBeTruthy();
      expect(screen.getByText('Valor depois')).toBeTruthy();
    },
  },
  prosCons: {
    component: { type: 'prosCons', props: { pros: ['Ponto forte'], cons: ['Ponto fraco'] } },
    assert: () => {
      expect(screen.getByText('Vantagens')).toBeTruthy();
      expect(screen.getByText('Desvantagens')).toBeTruthy();
      expect(screen.getByText('Ponto forte')).toBeTruthy();
    },
  },
  conceptMap: {
    component: {
      type: 'conceptMap',
      props: {
        title: 'Mapa',
        nodes: [{ id: 'a', label: 'Conceito A' }, { id: 'b', label: 'Conceito B' }],
        edges: [{ from: 'a', to: 'b', label: 'contém' }],
      },
    },
    assert: () => {
      expect(screen.getByText('Conceito A')).toBeTruthy();
      expect(screen.getByText('Conceito B')).toBeTruthy();
      expect(screen.getByText(/contém/)).toBeTruthy();
    },
  },
  equation: {
    component: { type: 'equation', props: { latex: 'a^2+b^2=c^2' } },
    assert: () => expect(screen.getByRole('math', { name: 'a^2+b^2=c^2' })).toBeTruthy(),
  },
  diagram: {
    component: { type: 'diagram', props: { title: 'Fluxo', source: 'flowchart LR\nA-->B' } },
    assert: () => expect(screen.getByText('Fluxo')).toBeTruthy(),
  },
  annotatedCode: {
    component: { type: 'annotatedCode', props: { code: 'const x = 1;', annotations: [{ line: 1, note: 'Nota da linha' }] } },
    assert: () => {
      expect(screen.getByText('const x = 1;')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy();
      expect(screen.getAllByText('Nota da linha').length).toBeGreaterThan(0);
    },
  },
  agentActionCard: {
    component: {
      type: 'agentActionCard',
      props: {
        eyebrow: 'Tarefa programada',
        title: 'Alerta vermelho',
        description: 'Avisa quando houver alerta.',
        icon: 'calendar',
        tone: 'warning',
      },
      children: [
        { type: 'actions', props: { items: [{ label: 'Ver tarefa programada', prompt: 'Mostre a tarefa.' }] } },
      ],
    },
    assert: () => {
      expect(screen.getByText('Alerta vermelho')).toBeTruthy();
      expect(screen.getByText('Tarefa programada')).toBeTruthy();
      expect(screen.getByText('Avisa quando houver alerta.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Ver tarefa programada' })).toBeTruthy();
    },
  },
  taskCard: {
    component: { type: 'taskCard', props: { title: 'Tarefa de teste', status: 'review' } },
    assert: () => expect(screen.getByText('Tarefa de teste')).toBeTruthy(),
  },
  taskBoard: {
    component: { type: 'taskBoard', props: { items: [{ title: 'Tarefa no quadro', status: 'queued' }] } },
    assert: () => expect(screen.getByText('Tarefa no quadro')).toBeTruthy(),
  },
  handoffCard: {
    component: { type: 'handoffCard', props: { from: 'Origem', to: 'Destino', status: 'pending' } },
    assert: () => {
      expect(screen.getByText('Origem')).toBeTruthy();
      expect(screen.getByText('Destino')).toBeTruthy();
    },
  },
  agentMessage: {
    component: { type: 'agentMessage', props: { from: 'Emissor', content: 'Mensagem do canal' } },
    assert: () => expect(screen.getByText('Mensagem do canal')).toBeTruthy(),
  },
  routineCard: {
    component: { type: 'routineCard', props: { title: 'Rotina de teste', schedule: 'daily' } },
    assert: () => expect(screen.getByText('Rotina de teste')).toBeTruthy(),
  },
  routineRuns: {
    component: { type: 'routineRuns', props: { runs: [{ at: '09:00', status: 'ok' }, { at: '10:00', status: 'error' }] } },
    assert: () => expect(screen.getByText('09:00')).toBeTruthy(),
  },
  appCall: {
    component: { type: 'appCall', props: { app: 'Planilhas', status: 'done' } },
    assert: () => expect(screen.getByText('Planilhas')).toBeTruthy(),
  },
  teamPulse: {
    component: { type: 'teamPulse', props: { agents: [{ name: 'Agente A' }, { name: 'Agente B' }] } },
    assert: () => expect(screen.getByText('Agente A')).toBeTruthy(),
  },
};

describe('novos cartões de mídia e trabalho', () => {
  it('abre links dinâmicos no navegador padrão', () => {
    renderBlock([
      {
        type: 'newsFeed',
        props: { items: [{ title: 'Notícia externa', href: 'https://example.com/noticia' }] },
      },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Notícia externa no navegador padrão' }));
    expect(openExternal).toHaveBeenCalledWith('https://example.com/noticia');
  });

  it('copia o comando do terminal sem executá-lo', async () => {
    const source = JSON.stringify({
      version: 2,
      components: [{ type: 'terminal', props: { command: 'npm test', output: 'ok' } }],
    });
    render(<GenUIBlock source={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar comando' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('npm test'));
  });

  it('desativa links com protocolo inseguro', () => {
    const source = JSON.stringify({
      version: 2,
      components: [{ type: 'linkPreview', props: { title: 'Link', href: 'javascript:alert(1)' } }],
    });
    render(<GenUIBlock source={source} />);
    // O validador rejeita o bloco; nada navegável é renderizado.
    expect(screen.queryByRole('button', { name: /Link/ })).toBeNull();
  });
});

describe('interação local e visuais didáticos', () => {
  it('revela a resposta do quiz sem enviar mensagem', () => {
    renderBlock([
      {
        type: 'quiz',
        props: { questions: [{ prompt: 'Pergunta', options: ['Certo', 'Errado'], answer: 'Certo', explanation: 'Explicação da resposta' }] },
      },
    ]);
    fireEvent.click(screen.getByRole('radio', { name: 'Certo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Verificar resposta' }));
    expect(screen.getByText('Correto')).toBeTruthy();
    expect(screen.getByText('Explicação da resposta')).toBeTruthy();
  });

  it('vira o flashcard e avança o carrossel localmente', () => {
    renderBlock([{ type: 'flashcards', props: { cards: [{ front: 'Frente', back: 'Verso' }] } }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Mostrar verso' })[0]);
    expect(screen.getAllByText('Verso').length).toBeGreaterThan(0);
    cleanup();
    renderBlock([{ type: 'carousel', props: { items: [{ title: 'Item A' }, { title: 'Item B' }] } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Próximo item' }));
    expect(screen.getByText('Item B')).toBeTruthy();
  });

  it('avança as etapas do walkthrough', () => {
    renderBlock([
      {
        type: 'walkthrough',
        children: [
          { type: 'stack', props: { label: 'Primeiro' }, children: [{ type: 'text', props: { text: 'Conteúdo inicial' } }] },
          { type: 'stack', props: { label: 'Segundo' }, children: [{ type: 'text', props: { text: 'Conteúdo final' } }] },
        ],
      },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Próximo passo' }));
    expect(screen.getByText('Conteúdo final')).toBeTruthy();
  });

  it('sanitiza SVG inline e aceita imagem local e data SVG', () => {
    const dangerous = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="4"/></svg>';
    const dataSvg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')}`;
    renderBlock([
      { type: 'glossary', props: { items: [{ term: 'Vetor', definition: 'SVG', svg: dangerous, alt: 'Vetor seguro' }] } },
      { type: 'carousel', props: { items: [
        { title: 'Local', image: 'asset://localhost/a.png', alt: 'Imagem local' },
        { title: 'Embutido', image: dataSvg, alt: 'Imagem embutida' },
      ] } },
    ]);
    expect(screen.getByRole('img', { name: 'Vetor seguro' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Imagem local' })).toBeTruthy();
    expect(document.querySelector('script')).toBeNull();
  });
});

describe('dispatch de tipos do contrato', () => {
  it('todo tipo de GENUI_TYPES tem fixture e teste de render', () => {
    expect(Object.keys(TYPE_FIXTURES).sort()).toEqual([...GENUI_TYPES].sort());
  });

  for (const type of GENUI_TYPES) {
    it(`renderiza "${type}" por um caminho próprio (sem cair no fallback)`, () => {
      const fixture = TYPE_FIXTURES[type];
      expect(fixture, `sem fixture de render para "${type}"`).toBeTruthy();
      if (!fixture) return;

      // Universal components work in every surface; agent-only ones need the
      // Agents surface both in the parser and in the mounted layout.
      useUiStore.setState({ layoutMode: 'agent' });
      const source = JSON.stringify({ version: 2, components: [fixture.component] });
      const parsed = parseGenUI(source, { surface: 'agent' });
      expect(parsed.spec, parsed.error ?? '').not.toBeNull();

      render(<GenUIBlock source={source} />);

      expect(screen.queryByText(/não suportado/i)).toBeNull();
      fixture.assert();
    });
  }
});
