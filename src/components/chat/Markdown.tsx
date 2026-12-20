import {
  Children,
  isValidElement,
  memo,
  useMemo,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { Element, ElementContent } from 'hast';
import { useTranslation } from 'react-i18next';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { ChartBlock, GenUIBlock, HtmlPreview, MermaidBlock } from '@/components/genui';
import { Slot } from '@/components/plugins/ui/Slot';
import { t } from '@/lib/i18n';
import { tableColumnLayout } from '@/lib/tableLayout';
import { cn } from '@/lib/utils';
import { CodeBlock, normalizeLanguage } from './CodeBlock';
import { GitHubAlert, parseGitHubAlert } from './markdown/GitHubAlert';
import { MarkdownImage } from './markdown/MarkdownImage';
import { MarkdownLink } from './markdown/MarkdownLink';
import { protectEscapedDollars, remarkRestoreMathDollars } from './markdown/mathDollars';
import { childrenToText, isIgnorableNode } from './markdown/reactText';
import { rehypeSafeHtml } from './markdown/rehypeSafeHtml';

type MarkdownCodeProps = ComponentPropsWithoutRef<'code'> & ExtraProps;

function renderDefaultFence(
  language: string,
  code: string,
  className: string | undefined,
): ReactNode {
  switch (language) {
    case 'ui':
      return <GenUIBlock source={code} />;
    case 'mermaid':
      return <MermaidBlock code={code} />;
    case 'chart':
      return <ChartBlock spec={code} />;
    case 'html':
      return <HtmlPreview html={code} title="HTML" />;
    case 'svg':
      return <HtmlPreview html={code} title="SVG" />;
    default:
      return (
        <CodeBlock
          code={code}
          language={normalizeLanguage(language)}
          label={language}
          className={className}
        />
      );
  }
}

function MarkdownCode({ node, className, children, ...rest }: MarkdownCodeProps) {
  const match = /language-([\w+#.-]+)/.exec(className ?? '');
  if (!match) {
    const text = childrenToText(children);
    // Fenced blocks without an info string still render as code, not inline.
    if (text.includes('\n')) {
      return <CodeBlock code={text.replace(/\n$/, '')} label="text" />;
    }
    return (
      <code {...rest} className={className}>
        {children}
      </code>
    );
  }
  const fenceLanguage = match[1].toLowerCase();
  // `language-math` is consumed by rehype-katex before rendering; if a math
  // element ever survives, fall back to the raw source instead of a Prism card.
  if (fenceLanguage === 'math') {
    return <code className={className}>{children}</code>;
  }
  const code = childrenToText(children).replace(/\n$/, '');
  if (!code.trim()) return null;

  return (
    <Slot
      name="chat.markdown.fence"
      entryKey={fenceLanguage}
      owner={{ language: fenceLanguage, code }}
      fallback={renderDefaultFence(fenceLanguage, code, className)}
    />
  );
}

/** True when the `<pre>` child will become a block card (code card / KaTeX display). */
function isBlockPreChild(children: ReactNode): boolean {
  const nodes = Children.toArray(children).filter((node) => !isIgnorableNode(node));
  if (nodes.length !== 1) return false;
  const child = nodes[0];
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return false;

  if (child.type === MarkdownCode) {
    const hasInfoString = /(^|\s)language-/.test(child.props.className ?? '');
    return hasInfoString || childrenToText(child.props.children).includes('\n');
  }
  if (child.type === 'span') {
    return (child.props.className ?? '').split(/\s+/).includes('katex-display');
  }
  return false;
}

/**
 * Keeps literal `<pre>` HTML from Markdown while letting code cards and KaTeX
 * display math escape the invalid `<pre><div>` nesting.
 */
function MarkdownPre({ children }: { children?: ReactNode }) {
  const nodes = Children.toArray(children).filter((node) => !isIgnorableNode(node));
  if (nodes.length === 0) return null;
  if (isBlockPreChild(nodes)) return <>{children}</>;
  return (
    <pre className="my-3 overflow-x-auto rounded-xl bg-surface p-3 font-mono text-[12.5px] leading-6 text-foreground ring-1 ring-inset ring-border">
      {children}
    </pre>
  );
}

type BlockquoteProps = ComponentPropsWithoutRef<'blockquote'> & ExtraProps;

function MarkdownBlockquote({ children }: BlockquoteProps) {
  const alert = parseGitHubAlert(children);
  if (alert) return <GitHubAlert kind={alert.kind}>{alert.content}</GitHubAlert>;
  return <blockquote>{children}</blockquote>;
}

/** Disabled GFM task-list checkbox with a localized accessible label. */
function TaskListCheckbox({ checked }: ComponentPropsWithoutRef<'input'>) {
  const done = checked === true;
  return (
    <input
      type="checkbox"
      disabled
      checked={done}
      aria-label={done ? t('chat:markdown.taskDone') : t('chat:markdown.taskPending')}
      className="zylara-task-checkbox"
    />
  );
}

/** Footnote section generated by `remark-gfm`, styled and localized. */
function MarkdownFootnotesSection({ node, className, children, ...props }: ComponentPropsWithoutRef<'section'> & ExtraProps) {
  const isFootnotes = node?.properties?.dataFootnotes !== undefined;
  return (
    <section {...props} className={cn(className, isFootnotes && 'zylara-footnotes')}>
      {children}
    </section>
  );
}

/** The generated footnote title is hidden and localized ("Notes"). */
function MarkdownHeading2({ node, children, ...props }: ComponentPropsWithoutRef<'h2'> & ExtraProps) {
  if (node?.properties?.id === 'footnote-label') {
    return (
      <h2 id="footnote-label" className="sr-only">
        {t('chat:markdown.footnotes')}
      </h2>
    );
  }
  return <h2 {...props}>{children}</h2>;
}

/** Flattens the sanitized hast subtree of a cell into sizing text. */
function hastText(node: ElementContent): string {
  if (node.type === 'text') return node.value;
  if (node.type !== 'element') return '';
  return node.children.map(hastText).join(' ');
}

/**
 * Extracts one string per logical column from the sanitized hast table.
 * `colspan` is expanded so the generated `<colgroup>` cannot be shorter than a
 * raw HTML row; GFM tables naturally produce one cell per column.
 */
function hastTableRows(node: Element | undefined): string[][] {
  const rows: string[][] = [];
  if (!node) return rows;

  const visit = (element: Element): void => {
    if (element.tagName === 'tr') {
      const cells: string[] = [];
      for (const child of element.children) {
        if (child.type !== 'element' || (child.tagName !== 'th' && child.tagName !== 'td')) continue;
        const span = Number(child.properties?.colSpan ?? 1);
        const count = Number.isFinite(span) ? Math.min(Math.max(Math.trunc(span), 1), 12) : 1;
        const text = hastText(child).trim();
        for (let index = 0; index < count; index += 1) cells.push(text);
      }
      rows.push(cells);
      return;
    }
    for (const child of element.children) {
      if (child.type === 'element') visit(child);
    }
  };

  visit(node);
  return rows;
}

function MarkdownTable({ node, children, ...props }: ComponentPropsWithoutRef<'table'> & ExtraProps) {
  const layout = tableColumnLayout(hastTableRows(node));
  const style = {
    ...props.style,
    '--zylara-table-cols': layout.columns,
  } as CSSProperties;

  return (
    <div className="zylara-table-wrap my-3 w-full overflow-x-auto">
      <table {...props} className={cn(props.className, 'zylara-table-balanced')} style={style}>
        {layout.columns > 0 ? (
          <colgroup>
            {layout.widths.map((width, index) => (
              <col key={index} style={{ width: `${width}%` }} />
            ))}
          </colgroup>
        ) : null}
        {children}
      </table>
    </div>
  );
}

const COMPONENTS: Components = {
  pre: MarkdownPre,
  code: MarkdownCode,
  a: MarkdownLink,
  img: MarkdownImage,
  blockquote: MarkdownBlockquote,
  input: TaskListCheckbox,
  table: MarkdownTable,
  section: MarkdownFootnotesSection,
  h2: MarkdownHeading2,
};

const REMARK_PLUGINS = [remarkGfm, remarkMath, remarkRestoreMathDollars];
const REHYPE_PLUGINS = [rehypeRaw, rehypeSafeHtml, rehypeKatex];

export interface MarkdownProps {
  content: string;
  className?: string;
  /** Adds the blinking stream caret to the last text block. */
  streaming?: boolean;
  /** `thinking`: prosa compacta e discreta usada pela timeline de raciocínio. */
  variant?: 'default' | 'thinking';
}

/** GFM + math markdown renderer tuned by the global `.zylara-prose` styles. */
export const Markdown = memo(function Markdown({
  content,
  className,
  streaming = false,
  variant = 'default',
}: MarkdownProps) {
  // Subscribes the tree to language changes: the child components resolve
  // their labels through the global translator at render time.
  useTranslation('chat');
  // `\$` must be protected before parsing (see `markdown/mathDollars.ts`);
  // `remarkRestoreMathDollars` puts the per-node semantics back afterwards.
  const source = useMemo(() => protectEscapedDollars(content), [content]);

  return (
    <div
      className={cn(
        'zylara-prose',
        variant === 'thinking' ? 'zylara-prose--thinking' : 'text-[15px]',
        streaming && 'zylara-prose--streaming',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={COMPONENTS}>
        {source}
      </ReactMarkdown>
    </div>
  );
});
