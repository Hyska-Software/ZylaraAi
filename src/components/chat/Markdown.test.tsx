// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Markdown, type MarkdownProps } from './Markdown';
import { protectEscapedDollars, SENTINEL } from './markdown/mathDollars';

const external = vi.hoisted(() => ({ openExternalUrl: vi.fn(async () => true) }));

vi.mock('./external', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./external')>();
  return { ...actual, openExternalUrl: external.openExternalUrl };
});

vi.mock('@/components/genui', async () => {
  const { createElement } = await import('react');
  return {
    GenUIBlock: ({ source }: { source: string }) =>
      createElement('div', { 'data-testid': 'genui-block' }, source),
    MermaidBlock: ({ code }: { code: string }) =>
      createElement('div', { 'data-testid': 'mermaid-block' }, code),
    ChartBlock: ({ spec }: { spec: string }) =>
      createElement('div', { 'data-testid': 'chart-block' }, spec),
    HtmlPreview: ({ html, title }: { html: string; title?: string }) =>
      createElement('div', { 'data-testid': 'html-preview' }, `${title ?? ''}:${html}`),
  };
});

const clipboardWrite = vi.fn(async () => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWrite },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderMarkdown(content: string, props: Partial<MarkdownProps> = {}) {
  const view = render(<Markdown content={content} {...props} />);
  return { ...view, prose: view.container.querySelector('.zylara-prose') as HTMLElement };
}

describe('Markdown — blocos GFM', () => {
  it('renders headings h1–h6', () => {
    const { container } = renderMarkdown(
      ['# Título 1', '## Título 2', '### Título 3', '#### Título 4', '##### Título 5', '###### Título 6'].join('\n\n'),
    );

    for (let level = 1; level <= 6; level += 1) {
      expect(container.querySelector(`h${level}`)?.textContent).toBe(`Título ${level}`);
    }
  });

  it('renders emphasis, strong and strikethrough', () => {
    const { container } = renderMarkdown('**forte** e *ênfase* e ~~riscado~~');

    expect(container.querySelector('strong')?.textContent).toBe('forte');
    expect(container.querySelector('em')?.textContent).toBe('ênfase');
    expect(container.querySelector('del')?.textContent).toBe('riscado');
  });

  it('renders inline code', () => {
    const { container } = renderMarkdown('Rode `pnpm test` no terminal.');

    const inlineCode = container.querySelector('p code');
    expect(inlineCode?.textContent).toBe('pnpm test');
    // react-markdown's `node` (hast) must never leak as a DOM attribute.
    expect(inlineCode?.getAttributeNames().sort()).toEqual([]);
  });

  it('renders nested lists and ordered list start', () => {
    const { container } = renderMarkdown(['- um', '  - um A', '- dois', '', '3. três', '4. quatro'].join('\n'));

    expect(container.querySelector('ul li ul li')?.textContent).toBe('um A');
    const ordered = container.querySelector('ol');
    expect(ordered?.getAttribute('start')).toBe('3');
    expect(ordered?.querySelectorAll('li')).toHaveLength(2);
  });

  it('renders GFM task lists with disabled, labelled checkboxes', () => {
    const { container } = renderMarkdown('- [ ] pendente\n- [x] feito');

    const list = container.querySelector('ul.contains-task-list');
    expect(list).toBeTruthy();
    expect(container.querySelectorAll('li.task-list-item')).toHaveLength(2);

    const [pending, done] = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(pending.disabled).toBe(true);
    expect(pending.checked).toBe(false);
    expect(pending.getAttribute('aria-label')).toBe('Pendente');
    expect(done.disabled).toBe(true);
    expect(done.checked).toBe(true);
    expect(done.getAttribute('aria-label')).toBe('Concluído');
  });

  it('keeps checkboxes in loose GFM task lists (blank line between items)', () => {
    const { container } = renderMarkdown('- [x] feito\n\n- [ ] aberto');

    expect(container.querySelectorAll('li.task-list-item')).toHaveLength(2);
    const inputs = Array.from(
      container.querySelectorAll<HTMLInputElement>('li.task-list-item input[type="checkbox"]'),
    );
    expect(inputs).toHaveLength(2);
    // Loose lists wrap the checkbox in a paragraph: `li.task-list-item > p > input`.
    expect(container.querySelectorAll('li.task-list-item p > input[type="checkbox"]')).toHaveLength(2);

    expect(inputs[0].disabled).toBe(true);
    expect(inputs[0].checked).toBe(true);
    expect(inputs[0].getAttribute('aria-label')).toBe('Concluído');
    expect(inputs[1].disabled).toBe(true);
    expect(inputs[1].checked).toBe(false);
    expect(inputs[1].getAttribute('aria-label')).toBe('Pendente');
  });

  it('keeps the checkbox of a task list item with multiple paragraphs', () => {
    const { container } = renderMarkdown('- [x] feito\n\n  segundo parágrafo do item');

    const item = container.querySelector('li.task-list-item');
    expect(item).toBeTruthy();
    expect(container.textContent).toContain('segundo parágrafo do item');

    const input = item?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(input).toBeTruthy();
    expect(input?.disabled).toBe(true);
    expect(input?.checked).toBe(true);
    expect(input?.getAttribute('aria-label')).toBe('Concluído');
  });

  it('renders tables inside a scroll wrapper with GFM column alignment', () => {
    const { container } = renderMarkdown('| Nome | Idade |\n| :--- | ---: |\n| Ana | 30 |');

    const wrapper = container.querySelector('.zylara-table-wrap');
    expect(wrapper).toBeTruthy();
    expect(wrapper?.className).toContain('overflow-x-auto');

    const headers = Array.from(container.querySelectorAll<HTMLTableCellElement>('th'));
    expect(headers.map((header) => header.textContent)).toEqual(['Nome', 'Idade']);
    expect(headers[0].style.textAlign).toBe('left');
    expect(headers[1].style.textAlign).toBe('right');
    expect(container.querySelectorAll('tbody td')).toHaveLength(2);
  });

  it('sizes Markdown table columns with a bounded colgroup', () => {
    const { container } = renderMarkdown(
      [
        '| # | Decisão | Alternativa descartada | Motivo |',
        '| - | :--- | :--- | :--- |',
        '| 1 | Harness em Rust | Loop no renderer | streaming robusto, cancelamento, persistência atômica |',
      ].join('\n'),
    );

    const table = container.querySelector<HTMLTableElement>('table');
    expect(table?.className).toContain('zylara-table-balanced');
    expect(table?.style.getPropertyValue('--zylara-table-cols')).toBe('4');

    const widths = Array.from(table?.querySelectorAll<HTMLTableColElement>('colgroup col') ?? []).map(
      (col) => Number.parseFloat(col.style.width),
    );
    expect(widths).toHaveLength(4);
    expect(widths.reduce((total, width) => total + width, 0)).toBeCloseTo(100, 1);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...widths)).toBeLessThanOrEqual(45);
  });

  it('expands colspan into logical columns for raw HTML tables', () => {
    const { container } = renderMarkdown(
      '<table><thead><tr><th colspan="2">Agrupado</th><th>Outro</th></tr></thead>' +
        '<tbody><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>',
    );

    expect(container.querySelectorAll('table colgroup col')).toHaveLength(3);
    expect(container.querySelectorAll('tbody td')).toHaveLength(3);
  });

  it('renders raw HTML tables with caption and sanitized alignment', () => {
    const { container } = renderMarkdown(
      '<table><caption>Legenda da tabela</caption><thead><tr><th align="center">Chave</th></tr></thead>' +
        '<tbody><tr><td style="text-align:right">valor</td></tr></tbody></table>',
    );

    expect(container.querySelector('caption')?.textContent).toBe('Legenda da tabela');
    expect(container.querySelectorAll('th')[0].style.textAlign).toBe('center');
    expect(container.querySelectorAll('td')[0].style.textAlign).toBe('right');
  });

  it('renders nested blockquotes', () => {
    const { container } = renderMarkdown('> nível um\n>\n> > nível dois');

    expect(container.querySelector('blockquote')?.textContent).toContain('nível um');
    expect(container.querySelector('blockquote blockquote')?.textContent).toContain('nível dois');
  });

  it('renders horizontal rules', () => {
    const { container } = renderMarkdown('acima\n\n---\n\nabaixo');

    expect(container.querySelector('hr')).toBeTruthy();
  });
});

describe('Markdown — GitHub alerts', () => {
  it.each([
    ['NOTE', 'Nota'],
    ['TIP', 'Dica'],
    ['IMPORTANT', 'Importante'],
    ['WARNING', 'Atenção'],
    ['CAUTION', 'Cuidado'],
  ])('renders a [!%s] blockquote as the "%s" alert', (marker, label) => {
    const { container } = renderMarkdown(`> [!${marker}]\n> Conteúdo do alerta`);

    const alert = screen.getByRole('note', { name: label });
    expect(alert.getAttribute('data-alert')).toBe(marker.toLowerCase());
    expect(alert.textContent).toContain('Conteúdo do alerta');
    expect(alert.textContent).not.toContain(`[!${marker}]`);
    expect(container.querySelector('blockquote')).toBeNull();
  });

  it('keeps inline formatting inside alerts', () => {
    renderMarkdown('> [!TIP]\n> Use **negrito** e `código` aqui');

    const alert = screen.getByRole('note', { name: 'Dica' });
    expect(within(alert).getByText('negrito').tagName).toBe('STRONG');
    expect(within(alert).getByText('código').tagName).toBe('CODE');
  });

  it('keeps unknown markers as a regular blockquote', () => {
    const { container } = renderMarkdown('> [!FOO]\n> texto qualquer');

    expect(screen.queryByRole('note')).toBeNull();
    expect(container.querySelector('blockquote')?.textContent).toContain('[!FOO]');
    expect(container.textContent).toContain('texto qualquer');
  });
});

describe('Markdown — links', () => {
  it('opens external http(s) links through the OS opener', async () => {
    const user = userEvent.setup();
    renderMarkdown('[site do Zylara](https://zylara.dev/docs?x=1)');

    const link = screen.getByRole('link', { name: 'site do Zylara' });
    expect(link.getAttribute('href')).toBe('https://zylara.dev/docs?x=1');
    expect(link.getAttribute('target')).toBeNull();

    await user.click(link);
    expect(external.openExternalUrl).toHaveBeenCalledTimes(1);
    expect(external.openExternalUrl).toHaveBeenCalledWith('https://zylara.dev/docs?x=1');
  });

  it('opens mailto links without a target=_blank', async () => {
    const user = userEvent.setup();
    renderMarkdown('[fale conosco](mailto:contato@zylara.dev)');

    const link = screen.getByRole('link', { name: 'fale conosco' });
    expect(link.getAttribute('target')).toBeNull();

    await user.click(link);
    expect(external.openExternalUrl).toHaveBeenCalledWith('mailto:contato@zylara.dev');
  });

  it('scrolls to internal anchors instead of opening the browser', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { container } = renderMarkdown('[ir para a seção](#secao)\n\n<h2 id="secao">Seção</h2>');

    const target = container.querySelector('#secao') as HTMLElement;
    expect(target).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'ir para a seção' }));
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(external.openExternalUrl).not.toHaveBeenCalled();
  });

  it('does not render unsafe URLs as clickable links', () => {
    const { container } = renderMarkdown('[perigo](javascript:alert(1))');

    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('perigo');
  });

  it('renders GFM autolinks for URLs, www and e-mail', () => {
    const { container } = renderMarkdown('veja https://zylara.dev, www.zylara.dev e contato@zylara.dev');

    const hrefs = Array.from(container.querySelectorAll('a')).map((anchor) => anchor.getAttribute('href'));
    expect(hrefs).toContain('https://zylara.dev');
    expect(hrefs).toContain('http://www.zylara.dev');
    expect(hrefs).toContain('mailto:contato@zylara.dev');
  });

  it('keeps hard line breaks', () => {
    const { container } = renderMarkdown('linha um  \nlinha dois');

    expect(container.querySelector('br')).toBeTruthy();
    expect(container.querySelector('p')?.textContent).toContain('linha um');
    expect(container.querySelector('p')?.textContent).toContain('linha dois');
  });
});

describe('Markdown — imagens', () => {
  it('renders a lazy image with alt and title', () => {
    const { container } = renderMarkdown('![Logo do Zylara](https://zylara.dev/logo.png "Logo")');

    const image = container.querySelector('img');
    expect(image).toBeTruthy();
    expect(image?.getAttribute('src')).toBe('https://zylara.dev/logo.png');
    expect(image?.getAttribute('alt')).toBe('Logo do Zylara');
    expect(image?.getAttribute('title')).toBe('Logo');
    expect(image?.getAttribute('loading')).toBe('lazy');
  });

  it('shows an accessible fallback when an image fails to load', () => {
    const { container } = renderMarkdown('![Ícone quebrado](https://zylara.dev/quebrada.png)');

    fireEvent.error(container.querySelector('img') as HTMLImageElement);

    const fallback = screen.getByRole('img', { name: 'Imagem indisponível: Ícone quebrado' });
    expect(fallback.textContent).toContain('Imagem indisponível');
    expect(fallback.textContent).toContain('Ícone quebrado');
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows the fallback for images without a usable source', () => {
    renderMarkdown('![Sem fonte]()');

    expect(screen.getByRole('img', { name: 'Imagem indisponível: Sem fonte' })).toBeTruthy();
  });
});

describe('Markdown — código', () => {
  it('renders fenced code with language header and copy action', async () => {
    const { container } = renderMarkdown('```ts\nconst valor = 1;\n```');

    expect(container.textContent).toContain('ts');
    expect(container.textContent).toContain('const valor = 1;');

    const copyButton = screen.getByRole('button', { name: 'Copiar código' });
    fireEvent.click(copyButton);
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledWith('const valor = 1;'));
  });

  it('renders indented code blocks as copyable cards', () => {
    const { container } = renderMarkdown('    codigo indentado');

    expect(container.textContent).toContain('codigo indentado');
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy();
  });

  it('renders fenced blocks without an info string', () => {
    const { container } = renderMarkdown('```\ntexto puro\n```');

    expect(container.textContent).toContain('texto puro');
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy();
  });

  it('delegates special fences to the genui blocks', () => {
    const { container } = renderMarkdown(
      [
        '```ui',
        '{"type":"card"}',
        '```',
        '',
        '```mermaid',
        'graph TD; A-->B;',
        '```',
        '',
        '```chart',
        '{"type":"bar","data":[]}',
        '```',
        '',
        '```html',
        '<h1>Oi</h1>',
        '```',
        '',
        '```svg',
        '<svg></svg>',
        '```',
      ].join('\n'),
    );

    expect(screen.getByTestId('genui-block').textContent).toBe('{"type":"card"}');
    expect(screen.getByTestId('mermaid-block').textContent).toBe('graph TD; A-->B;');
    expect(screen.getByTestId('chart-block').textContent).toBe('{"type":"bar","data":[]}');
    const previews = screen.getAllByTestId('html-preview');
    expect(previews).toHaveLength(2);
    expect(previews[0].textContent).toBe('HTML:<h1>Oi</h1>');
    expect(previews[1].textContent).toBe('SVG:<svg></svg>');
    expect(container.textContent).not.toContain('Copiar');
  });

  it('preserves literal <pre> HTML from Markdown', () => {
    const { container } = renderMarkdown('<pre>texto cru <b>negrito</b></pre>');

    const pre = container.querySelector('pre');
    expect(pre?.textContent).toBe('texto cru negrito');
    expect(pre?.querySelector('b')?.textContent).toBe('negrito');
    expect(screen.queryByRole('button', { name: 'Copiar código' })).toBeNull();
  });

  it('renders nothing for an empty <pre> wrapper', () => {
    const { container } = renderMarkdown('<pre>   </pre>');

    expect(container.querySelector('pre')).toBeNull();
  });
});

describe('Markdown — math', () => {
  it('renders inline math with KaTeX', () => {
    const { container } = renderMarkdown('A fórmula $x^2$ é simples.');

    expect(container.querySelector('.katex')).toBeTruthy();
    expect(container.querySelector('annotation')?.textContent).toBe('x^2');
    expect(container.querySelector('p')?.textContent).toContain('A fórmula');
  });

  it('renders display math without wrapping it in a <pre>', () => {
    const { container } = renderMarkdown('$$\na + b = c\n$$');

    expect(container.querySelector('.katex-display')).toBeTruthy();
    expect(container.querySelector('pre')).toBeNull();
    expect(container.querySelector('annotation')?.textContent).toContain('a + b = c');
  });
});

describe('Markdown — cifrão escapado em math (\\$)', () => {
  it('renders math whose content is a single escaped dollar', () => {
    const { container } = renderMarkdown('$\\$$');

    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
    expect(container.querySelector('.katex')).toBeTruthy();
    expect(container.querySelector('annotation')?.textContent).toContain('\\$');
  });

  it('renders the stack-alphabet definition with \\$ (real user case)', () => {
    const { container } = renderMarkdown('$\\Gamma = \\{a, b, c, S, A, \\$\\}$');

    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
    const annotation = container.querySelector('annotation')?.textContent ?? '';
    expect(annotation).toContain('\\$');
    expect(annotation).toContain('\\Gamma');
  });

  it('renders the delta transition with several escaped dollars', () => {
    const { container } = renderMarkdown('$\\delta(q, \\$, \\$) = (q_f, \\$)$');

    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
    expect(container.querySelector('annotation')?.textContent).toContain('\\$');
  });

  it('renders a table cell with the APD configuration containing \\$', () => {
    const { container } = renderMarkdown(
      '| Topo | Transição |\n|:---|:---|\n| $\\$$ | $(q,\\ accb\\$,\\ a\\,S\\,b\\,\\$)$ |',
    );

    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
    const annotations = Array.from(container.querySelectorAll('annotation')).map((node) => node.textContent ?? '');
    expect(annotations.some((annotation) => annotation.includes('accb') && annotation.includes('\\$'))).toBe(true);
    expect(container.textContent).not.toContain(SENTINEL);
  });

  it('does not cascade into the following paragraph (FOLLOW real case)', () => {
    const { container } = renderMarkdown(
      'Repare no passo 8: o $A$ só pôde virar $\\varepsilon$ porque $\\$ \\in \\text{FOLLOW}(A)$ e o lookahead era $b$. ' +
        '**É aqui que o FOLLOW entra em cena.** Sem ele, o autômato não saberia que a cadeia de $c$ terminou.',
    );

    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
    const strong = container.querySelector('strong');
    expect(strong?.textContent).toBe('É aqui que o FOLLOW entra em cena.');
    expect(container.textContent).toContain('Sem ele, o autômato não saberia que a cadeia de');
    expect(container.textContent).toContain('terminou.');
    expect(container.textContent).not.toContain(SENTINEL);
  });

  it('restores \\$ as a literal dollar in prose', () => {
    const { container } = renderMarkdown('custa \\$5 e mais \\$10 no total');

    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toBe('custa $5 e mais $10 no total');
    expect(container.textContent).not.toContain('\\$');
  });

  it('keeps \\$ literal inside inline code and fenced code', () => {
    const { container } = renderMarkdown('texto `\\$` e fenced\n\n```ts\nconst preco = "\\$";\n```');

    expect(container.querySelector('p code')?.textContent).toBe('\\$');
    expect(container.textContent).toContain('const preco = "\\$";');
    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).not.toContain(SENTINEL);
  });

  it('never leaks the protection sentinel into the DOM', () => {
    const { container } = renderMarkdown('$\\$ \\in \\text{FOLLOW}(A)$ e prosa \\$ aqui');

    expect(container.textContent).not.toContain(SENTINEL);
    expect(container.querySelectorAll('.katex-error')).toHaveLength(0);
  });

  it('protects only the escaped dollar pairs before parsing', () => {
    expect(protectEscapedDollars('$\\$$')).toBe(`$${SENTINEL}$`);
    expect(protectEscapedDollars('custa \\$5 e mais \\$10')).toBe(`custa ${SENTINEL}5 e mais ${SENTINEL}10`);
    expect(protectEscapedDollars('$x^2$ sem escape')).toBe('$x^2$ sem escape');
  });
});

describe('Markdown — notas de rodapé', () => {
  it('renders the localized footnote section, refs and backrefs', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { container } = renderMarkdown('Uma nota[^1] no texto.\n\n[^1]: Conteúdo da nota.');

    const section = container.querySelector('section.zylara-footnotes');
    expect(section).toBeTruthy();
    expect(section?.hasAttribute('data-footnotes')).toBe(true);

    const title = container.querySelector('#footnote-label');
    expect(title?.tagName).toBe('H2');
    expect(title?.textContent).toBe('Notas');
    expect(title?.className).toContain('sr-only');

    const ref = container.querySelector('a[data-footnote-ref]') as HTMLAnchorElement;
    expect(ref.getAttribute('href')).toBe('#user-content-fn-1');
    expect(ref.getAttribute('target')).toBeNull();
    expect(ref.getAttribute('data-footnote-ref')).toBe('');
    expect(ref.getAttribute('id')).toBe('user-content-fnref-1');
    expect(ref.getAttribute('aria-describedby')).toBe('footnote-label');
    expect(ref.getAttributeNames()).not.toContain('node');

    const backref = container.querySelector('a[data-footnote-backref]') as HTMLAnchorElement;
    expect(backref.getAttribute('href')).toBe('#user-content-fnref-1');
    expect(backref.getAttribute('aria-label')).toBe('Voltar para a referência 1');
    expect(backref.getAttribute('target')).toBeNull();
    expect(backref.getAttribute('data-footnote-backref')).toBe('');
    expect(backref.getAttributeNames()).not.toContain('node');

    await user.click(ref);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(external.openExternalUrl).not.toHaveBeenCalled();

    await user.click(backref);
    expect(scrollSpy).toHaveBeenCalledTimes(2);
    expect(external.openExternalUrl).not.toHaveBeenCalled();
  });

  it('localizes every backref label when a footnote is referenced twice', () => {
    const { container } = renderMarkdown('Uma nota[^1] e outra[^1].\n\n[^1]: Conteúdo da nota.');

    const labels = Array.from(container.querySelectorAll('a[data-footnote-backref]')).map((anchor) =>
      anchor.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['Voltar para a referência 1', 'Voltar para a referência 1-2']);
  });
});

describe('Markdown — HTML seguro e detalhes', () => {
  it('renders the safe raw HTML subset', () => {
    const { container } = renderMarkdown(
      '<kbd>Ctrl</kbd> <mark>marca</mark> <sup>2</sup><sub>n</sub> <br> ' +
        '<abbr title="Application Programming Interface">API</abbr> ' +
        '<details open><summary>Mais detalhes</summary>conteúdo interno</details>',
    );

    expect(container.querySelector('kbd')?.textContent).toBe('Ctrl');
    expect(container.querySelector('mark')?.textContent).toBe('marca');
    expect(container.querySelector('sup')?.textContent).toBe('2');
    expect(container.querySelector('sub')?.textContent).toBe('n');
    expect(container.querySelector('abbr')?.getAttribute('title')).toBe('Application Programming Interface');
    expect(container.querySelector('br')).toBeTruthy();

    const details = container.querySelector('details');
    expect(details?.hasAttribute('open')).toBe(true);
    expect(details?.querySelector('summary')?.textContent).toBe('Mais detalhes');
    expect(details?.textContent).toContain('conteúdo interno');
  });

  it('adds the streaming caret class only while streaming', () => {
    const streaming = renderMarkdown('Resposta parcial', { streaming: true });
    expect(streaming.container.querySelector('.zylara-prose')?.className).toContain('zylara-prose--streaming');
    cleanup();

    const idle = renderMarkdown('Resposta completa');
    expect(idle.container.querySelector('.zylara-prose')?.className).not.toContain('zylara-prose--streaming');
  });
});

describe('Markdown — variante thinking', () => {
  function renderThinking(content: string, props: Partial<MarkdownProps> = {}) {
    return renderMarkdown(content, { variant: 'thinking', ...props });
  }

  it('aplica a classe da variante e dispensa o tamanho da prosa da resposta', () => {
    const { prose } = renderThinking('Raciocínio em **Markdown**.');

    expect(prose.classList.contains('zylara-prose--thinking')).toBe(true);
    expect(prose.classList.contains('text-[15px]')).toBe(false);
  });

  it('mantém a variante default idêntica à prosa da resposta', () => {
    const { prose } = renderMarkdown('Resposta final');

    expect(prose.className).toBe('zylara-prose text-[15px]');
    expect(prose.classList.contains('zylara-prose--thinking')).toBe(false);
  });

  it('mescla className extra com a classe da variante', () => {
    const { prose } = renderThinking('texto', { className: 'minha-classe-extra' });

    expect(prose.classList.contains('zylara-prose--thinking')).toBe(true);
    expect(prose.classList.contains('minha-classe-extra')).toBe(true);
  });

  it('renderiza títulos h1–h6', () => {
    const { container } = renderThinking(
      ['# Título 1', '## Título 2', '### Título 3', '#### Título 4', '##### Título 5', '###### Título 6'].join(
        '\n\n',
      ),
    );

    for (let level = 1; level <= 6; level += 1) {
      expect(container.querySelector(`h${level}`)?.textContent).toBe(`Título ${level}`);
    }
  });

  it('renderiza ênfase, forte e riscado', () => {
    const { container } = renderThinking('**forte** e *ênfase* e ~~riscado~~');

    expect(container.querySelector('strong')?.textContent).toBe('forte');
    expect(container.querySelector('em')?.textContent).toBe('ênfase');
    expect(container.querySelector('del')?.textContent).toBe('riscado');
  });

  it('renderiza listas aninhadas e ordenadas com start', () => {
    const { container } = renderThinking(['- um', '  - um A', '- dois', '', '3. três', '4. quatro'].join('\n'));

    expect(container.querySelector('ul li ul li')?.textContent).toBe('um A');
    const ordered = container.querySelector('ol');
    expect(ordered?.getAttribute('start')).toBe('3');
    expect(ordered?.querySelectorAll('li')).toHaveLength(2);
  });

  it('renderiza task list GFM com checkbox desabilitado e rótulos pt-BR', () => {
    const { container } = renderThinking('- [ ] pendente\n- [x] feito');

    const list = container.querySelector('ul.contains-task-list');
    expect(list).toBeTruthy();
    expect(container.querySelectorAll('li.task-list-item')).toHaveLength(2);

    const [pending, done] = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(pending.disabled).toBe(true);
    expect(pending.checked).toBe(false);
    expect(pending.getAttribute('aria-label')).toBe('Pendente');
    expect(done.disabled).toBe(true);
    expect(done.checked).toBe(true);
    expect(done.getAttribute('aria-label')).toBe('Concluído');
  });

  it('renderiza tabela com alinhamento e wrapper de scroll', () => {
    const { container } = renderThinking('| Nome | Idade |\n| :--- | ---: |\n| Ana | 30 |');

    const wrapper = container.querySelector('.zylara-table-wrap');
    expect(wrapper).toBeTruthy();
    expect(wrapper?.className).toContain('overflow-x-auto');

    const headers = Array.from(container.querySelectorAll<HTMLTableCellElement>('th'));
    expect(headers.map((header) => header.textContent)).toEqual(['Nome', 'Idade']);
    expect(headers[0].style.textAlign).toBe('left');
    expect(headers[1].style.textAlign).toBe('right');
    expect(container.querySelectorAll('tbody td')).toHaveLength(2);
    expect(container.querySelectorAll('table colgroup col')).toHaveLength(2);
  });

  it('renderiza citação e alerta GitHub com rótulo pt-BR', () => {
    const { container } = renderThinking('> citação simples\n\n> [!WARNING]\n> Cuidado com **isto**');

    expect(container.querySelector('blockquote')?.textContent).toContain('citação simples');

    const alert = screen.getByRole('note', { name: 'Atenção' });
    expect(alert.getAttribute('data-alert')).toBe('warning');
    expect(alert.textContent).not.toContain('[!WARNING]');
    expect(within(alert).getByText('isto').tagName).toBe('STRONG');
  });

  it('renderiza fence com header de linguagem e botão copiar', async () => {
    const { container } = renderThinking('```ts\nconst valor = 1;\n```');

    expect(container.textContent).toContain('ts');
    expect(container.textContent).toContain('const valor = 1;');

    const copyButton = screen.getByRole('button', { name: 'Copiar código' });
    fireEvent.click(copyButton);
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledWith('const valor = 1;'));
  });

  it('renderiza código indentado e código inline', () => {
    const { container } = renderThinking('Rode `pnpm test` no terminal.\n\n    codigo indentado');

    expect(container.querySelector('p code')?.textContent).toBe('pnpm test');
    expect(container.textContent).toContain('codigo indentado');
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy();
  });

  it('renderiza math inline e display com KaTeX', () => {
    const { container } = renderThinking('Inline $x^2$ aqui.\n\n$$\na + b = c\n$$');

    expect(container.querySelector('.katex')).toBeTruthy();
    expect(container.querySelector('.katex-display')).toBeTruthy();
    const annotations = Array.from(container.querySelectorAll('annotation')).map((node) => node.textContent ?? '');
    expect(annotations.some((annotation) => annotation === 'x^2')).toBe(true);
    expect(annotations.some((annotation) => annotation.includes('a + b = c'))).toBe(true);
  });

  it('renderiza notas de rodapé localizadas', () => {
    const { container } = renderThinking('Uma nota[^1] no texto.\n\n[^1]: Conteúdo da nota.');

    const section = container.querySelector('section.zylara-footnotes');
    expect(section).toBeTruthy();

    const title = container.querySelector('#footnote-label');
    expect(title?.tagName).toBe('H2');
    expect(title?.textContent).toBe('Notas');
    expect(title?.className).toContain('sr-only');

    expect(container.querySelector('a[data-footnote-ref]')?.getAttribute('href')).toBe('#user-content-fn-1');
    expect(container.querySelector('a[data-footnote-backref]')?.getAttribute('href')).toBe('#user-content-fnref-1');
    expect(container.querySelector('a[data-footnote-backref]')?.getAttribute('aria-label')).toBe(
      'Voltar para a referência 1',
    );
  });

  it('renderiza o subconjunto seguro de HTML', () => {
    const { container } = renderThinking(
      '<kbd>Ctrl</kbd> <mark>marca</mark> <br> <details open><summary>Mais detalhes</summary>conteúdo interno</details>',
    );

    expect(container.querySelector('kbd')?.textContent).toBe('Ctrl');
    expect(container.querySelector('mark')?.textContent).toBe('marca');
    expect(container.querySelector('br')).toBeTruthy();

    const details = container.querySelector('details');
    expect(details?.hasAttribute('open')).toBe(true);
    expect(details?.querySelector('summary')?.textContent).toBe('Mais detalhes');
    expect(details?.textContent).toContain('conteúdo interno');
  });

  it('mantém quebra dura e autolinks GFM', () => {
    const { container } = renderThinking('linha um  \nlinha dois e https://zylara.dev');

    expect(container.querySelector('br')).toBeTruthy();
    expect(container.querySelector('p')?.textContent).toContain('linha um');
    expect(container.querySelector('p')?.textContent).toContain('linha dois');

    const hrefs = Array.from(container.querySelectorAll('a')).map((anchor) => anchor.getAttribute('href'));
    expect(hrefs).toContain('https://zylara.dev');
  });

  it('renderiza imagem com alt e loading lazy', () => {
    const { container } = renderThinking('![Logo do Zylara](https://zylara.dev/logo.png)');

    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('https://zylara.dev/logo.png');
    expect(image?.getAttribute('alt')).toBe('Logo do Zylara');
    expect(image?.getAttribute('loading')).toBe('lazy');
  });

  it('abre link externo pelo opener e mailto no app padrão', async () => {
    const user = userEvent.setup();
    renderThinking('[site do Zylara](https://zylara.dev/docs) e [fale conosco](mailto:contato@zylara.dev)');

    await user.click(screen.getByRole('link', { name: 'site do Zylara' }));
    expect(external.openExternalUrl).toHaveBeenCalledWith('https://zylara.dev/docs');

    await user.click(screen.getByRole('link', { name: 'fale conosco' }));
    expect(external.openExternalUrl).toHaveBeenCalledWith('mailto:contato@zylara.dev');
    expect(external.openExternalUrl).toHaveBeenCalledTimes(2);
  });

  it('renderiza régua horizontal', () => {
    const { container } = renderThinking('acima\n\n---\n\nabaixo');

    expect(container.querySelector('hr')).toBeTruthy();
  });

  it('aplica o caret de streaming junto da variante thinking', () => {
    const streaming = renderThinking('Raciocínio parcial', { streaming: true });
    expect(streaming.prose.classList.contains('zylara-prose--thinking')).toBe(true);
    expect(streaming.prose.classList.contains('zylara-prose--streaming')).toBe(true);
    cleanup();

    const idle = renderThinking('Raciocínio completo');
    expect(idle.prose.classList.contains('zylara-prose--streaming')).toBe(false);
  });

  it('produz o mesmo DOM com o mesmo pipeline e overrides nas duas variantes', () => {
    const content = [
      '# Título',
      'Texto **forte**, *ênfase*, ~~riscado~~ e `código` com $x^2$.',
      '- item\n  - aninhado\n- [x] feito',
      '3. terceiro\n4. quarto',
      '| Nome | Idade |\n| :--- | ---: |\n| Ana | 30 |',
      '> citação\n>\n> > aninhada',
      '> [!TIP]\n> Dica com **negrito**',
      '```ts\nconst valor = 1;\n```',
      '    codigo indentado',
      '$$\na + b = c\n$$',
      '<kbd>Ctrl</kbd> <mark>marca</mark> <details open><summary>Mais</summary>conteúdo</details>',
      'linha um  \nlinha dois',
      'veja https://zylara.dev',
      '![Logo do Zylara](https://zylara.dev/logo.png)',
      '[site do Zylara](https://zylara.dev/docs)',
      'Uma nota[^1].',
      '[^1]: Conteúdo da nota.',
      '---',
    ].join('\n\n');

    const resposta = renderMarkdown(content);
    const raciocinio = renderThinking(content);

    expect(raciocinio.prose.innerHTML).toBe(resposta.prose.innerHTML);
  });
});

describe('Markdown — CSS da variante thinking', () => {
  const css = readFileSync('src/styles/globals.css', 'utf8');

  function ruleBlock(selector: string): string {
    const start = css.indexOf(selector);
    expect(start, `regra ausente: ${selector}`).toBeGreaterThanOrEqual(0);
    const end = css.indexOf('}', start);
    return css.slice(start, end + 1);
  }

  it('vive em @layer components e só usa tokens', () => {
    expect(css).toMatch(/@layer components\s*\{[\s\S]*?\.zylara-prose--thinking\s*\{/);

    const block = ruleBlock('.zylara-prose--thinking {');
    expect(block).toContain('font-size: 0.8125rem');
    expect(block).toContain('line-height: 1.6');
    expect(block).toContain('color: var(--foreground-muted)');
    expect(block).toContain('overflow-wrap: anywhere');
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('escala títulos e aperta o ritmo de parágrafos e listas', () => {
    expect(ruleBlock('.zylara-prose--thinking p {')).toContain('margin-block: 0.5em');

    expect(ruleBlock('.zylara-prose--thinking h1 {')).toContain('font-size: 1.15em');
    expect(ruleBlock('.zylara-prose--thinking h6 {')).toContain('font-size: 0.95em');
    const headings = ruleBlock('.zylara-prose--thinking h1,');
    expect(headings).toContain('margin-block: 0.9em 0.35em');

    const lists = ruleBlock('.zylara-prose--thinking ul,');
    expect(lists).toContain('margin-block: 0.45em');
    expect(lists).toContain('padding-inline-start: 1.15em');
    expect(ruleBlock('.zylara-prose--thinking li {')).toContain('margin-block: 0.15em');

    expect(ruleBlock('.zylara-prose--thinking hr {')).toContain('margin-block: 1em');
  });

  it('compacta tabelas, citações, alertas, notas e código inline', () => {
    expect(ruleBlock('.zylara-prose--thinking .zylara-table-wrap table {')).toContain('font-size: 0.95em');
    expect(ruleBlock('.zylara-prose--thinking .zylara-table-wrap th,')).toContain('padding: 0.35em 0.6em');
    expect(ruleBlock('.zylara-prose--thinking blockquote {')).toContain('margin-block: 0.6em');
    expect(ruleBlock('.zylara-prose--thinking .zylara-alert {')).toContain('margin-block: 0.65em');
    expect(ruleBlock('.zylara-prose--thinking .zylara-footnotes {')).toContain('margin-top: 1.15em');
    expect(ruleBlock('.zylara-prose--thinking details {')).toContain('margin-block: 0.65em');
    expect(ruleBlock('.zylara-prose--thinking :not(pre) > code {')).toContain('font-size: 0.92em');
  });

  it('não altera a tipografia da prosa da resposta', () => {
    const base = ruleBlock('.zylara-prose {');
    expect(base).toContain('font-size: 0.9375rem');
    expect(base).toContain('line-height: 1.7');
    expect(base).toContain('color: var(--foreground)');
  });
});

describe('Markdown — bordas uniformes (regra de produto)', () => {
  const css = readFileSync('src/styles/globals.css', 'utf8');

  function ruleBlock(selector: string): string {
    const start = css.indexOf(selector);
    expect(start).toBeGreaterThanOrEqual(0);
    const end = css.indexOf('}', start);
    return css.slice(start, end + 1);
  }

  it('citações não usam borda unilateral', () => {
    const block = ruleBlock('.zylara-prose blockquote {');
    expect(block).not.toMatch(/border-inline-start|border-left|border-right/);
  });

  it('alertas GitHub não são caixas com borda/fundo', () => {
    const block = ruleBlock('.zylara-prose .zylara-alert {');
    // Pode declarar `border: 0` (reset), nunca uma borda desenhada.
    expect(block).not.toMatch(/border-(inline|left|right|top|bottom)/);
    const borderValue = /border:\s*([^;]+);/.exec(block)?.[1]?.trim();
    expect(borderValue === undefined || borderValue === '0').toBe(true);
    // Fundo é permitido apenas transparente (sem caixa colorida).
    const backgroundValue = /background:\s*([^;]+);/.exec(block)?.[1]?.trim();
    expect(backgroundValue === undefined || backgroundValue === 'transparent').toBe(true);
  });

  it('alertas continuam acessíveis (role note + rótulo pt-BR)', () => {
    renderMarkdown('> [!TIP]\n> Conteúdo');
    const alert = screen.getByRole('note', { name: 'Dica' });
    expect(alert.getAttribute('data-alert')).toBe('tip');
    expect(alert.className).not.toMatch(/border|bg-/);
  });

  it('o prose do Markdown fica em @layer components e o GenUI tem resets próprios', () => {
    // Regressão: sem o layer, os seletores de elemento do Markdown (p, ol, li,
    // details) vazam para dentro da UI generativa e desalinham os blocos.
    expect(css).toMatch(/@layer components\s*\{[\s\S]*?\.zylara-prose\s*\{/);
    expect(css).toContain('.zylara-table-balanced');
    expect(css).toContain('--zylara-table-min-col');
    for (const selector of [
      '.zylara-prose .zylara-genui p',
      '.zylara-prose .zylara-genui ol',
      '.zylara-prose .zylara-genui li',
      '.zylara-prose .zylara-genui details',
      '.zylara-prose .zylara-genui details > :not(summary)',
    ]) {
      expect(css).toContain(selector);
    }
  });
});

describe('Markdown — design system (Clesson)', () => {
  const css = readFileSync('src/styles/globals.css', 'utf8');

  function ruleBlock(selector: string): string {
    const start = css.indexOf(selector);
    expect(start, `regra ausente: ${selector}`).toBeGreaterThanOrEqual(0);
    const end = css.indexOf('}', start);
    return css.slice(start, end + 1);
  }

  const FIXED_COLOR = /(#[0-9a-f]{3,8}\b|rgba?\(\s*\d|hsla?\(\s*\d)/i;
  const CLOSED_BORDER = /[;{]\s*border\s*:\s*(?![0\s]|none\b)/;

  it('desenha as superfícies com hairline inset e gradiente tonal, sem borda fechada', () => {
    for (const selector of [
      '.zylara-prose details {',
      '.zylara-prose .zylara-table-wrap {',
      '.zylara-prose .zylara-table-wrap table {',
      '.zylara-prose kbd {',
      '.zylara-prose :not(pre) > code {',
      '.zylara-prose .zylara-md-fallback {',
      '.zylara-prose .zylara-task-checkbox {',
    ]) {
      const block = ruleBlock(selector);
      expect(block, `${selector} cor fixa`).not.toMatch(FIXED_COLOR);
      expect(block, `${selector} borda fechada`).not.toMatch(CLOSED_BORDER);
    }

    const details = ruleBlock('.zylara-prose details {');
    expect(details).toContain('inset 0 0 0 1px var(--md-hairline)');
    expect(details).toContain('background-image: linear-gradient(');

    const tableWrap = ruleBlock('.zylara-prose .zylara-table-wrap {');
    expect(tableWrap).toContain('inset 0 0 0 1px var(--md-hairline)');
    expect(tableWrap).toContain('background-image: linear-gradient(');
    expect(tableWrap).toContain('border-radius: var(--theme-radius-xl)');

    const table = ruleBlock('.zylara-prose .zylara-table-wrap table {');
    expect(table).toContain('border: 0');
    expect(table).toContain('background-color: transparent');

    const inlineCode = ruleBlock('.zylara-prose :not(pre) > code {');
    expect(inlineCode).toContain('background-color: var(--md-inset-bg)');
    expect(inlineCode).toContain('box-shadow: inset 0 0 0 1px');
  });

  it('usa hairline em gradiente na régua e checkbox de tarefa tokenizado', () => {
    const hr = ruleBlock('.zylara-prose hr {');
    expect(hr).toContain('background-image: linear-gradient(');
    expect(hr).not.toMatch(/border-top/);

    const checkbox = ruleBlock('.zylara-prose .zylara-task-checkbox {');
    expect(checkbox).toContain('appearance: none');
    expect(checkbox).toContain('box-shadow: inset 0 0 0 1.5px var(--border-strong)');
    expect(ruleBlock('.zylara-prose .zylara-task-checkbox:checked {')).toContain(
      'linear-gradient(135deg, var(--accent), var(--accent-hover))',
    );
  });

  it('dá glifo tonal a cada tipo de alerta sem criar caixa', () => {
    const tones: Array<[string, string, string]> = [
      ['NOTE', 'Nota', 'text-foreground-muted'],
      ['TIP', 'Dica', 'text-success'],
      ['IMPORTANT', 'Importante', 'text-accent'],
      ['WARNING', 'Atenção', 'text-warning'],
      ['CAUTION', 'Cuidado', 'text-danger'],
    ];
    for (const [marker, label, tone] of tones) {
      const { container } = renderMarkdown(`> [!${marker}]\n> Conteúdo`);
      const alert = screen.getByRole('note', { name: label });
      expect(alert.className).not.toMatch(/border|bg-/);
      const icon = container.querySelector('.zylara-alert-header svg');
      expect(icon?.getAttribute('class')).toContain(tone);
      cleanup();
    }
  });

  it('imagem e fallback não usam borda fechada', () => {
    const { container } = renderMarkdown('![Logo](https://zylara.dev/logo.png)');
    const image = container.querySelector('img') as HTMLImageElement;
    expect(image.className).toContain('zylara-md-image');
    expect(image.className).not.toMatch(/\bborder(-|\b)/);

    fireEvent.error(image);
    const fallback = screen.getByRole('img', { name: 'Imagem indisponível: Logo' });
    expect(fallback.className).toContain('zylara-md-fallback');
    expect(fallback.className).not.toMatch(/\bborder(-|\b)/);
  });

  it('renderiza o <pre> literal na mesma superfície borderless do código', () => {
    const { container } = renderMarkdown('<pre>texto cru</pre>');
    const pre = container.querySelector('pre');
    expect(pre?.className).toContain('zylara-md-pre');
    expect(pre?.className).not.toMatch(/\bborder(-|\b)/);
  });

  it('neutraliza transições e caret em prefers-reduced-motion e html.reduce-motion', () => {
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.zylara-prose summary::before[\s\S]*?transition:\s*none/,
    );
    expect(css).toMatch(/html\.reduce-motion\s+\.zylara-prose summary::before/);
    expect(css).toMatch(/html\.reduce-motion\s+\.zylara-prose--streaming[\s\S]*?animation:\s*none/);
  });

  it('isola a UI generativa das novas superfícies da prosa', () => {
    expect(ruleBlock('.zylara-prose .zylara-genui details {')).toContain('box-shadow: none');
    expect(ruleBlock('.zylara-prose .zylara-genui details {')).toContain('background-image: none');
    expect(ruleBlock('.zylara-prose .zylara-genui summary::before {')).toContain('content: none');
    expect(ruleBlock('.zylara-prose .zylara-genui hr {')).toContain('background-image: none');
    expect(ruleBlock('.zylara-prose .zylara-genui img {')).toContain('box-shadow: none');
  });
});
