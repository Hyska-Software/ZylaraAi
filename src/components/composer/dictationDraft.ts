/**
 * Helpers puros do ditado no rascunho do composer.
 *
 * O texto do ditado entra no ponto do cursor (fim da seleção) sem apagar o
 * texto existente. As regras de espaço são script-aware: palavras latinas
 * ganham um espaço simples; escritas sem espaço (chinês, japonês etc.),
 * pontuação e abertura de parênteses/aspa colam sem espaço.
 */

export interface DictationInsertion {
  before: string;
  after: string;
}

function isUnspacedCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x3040 && codePoint <= 0x30ff) || // hiragana + katakana
    (codePoint >= 0x31f0 && codePoint <= 0x31ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0x20000 && codePoint <= 0x2a6df) ||
    (codePoint >= 0x0e00 && codePoint <= 0x0e7f) || // tailandês
    (codePoint >= 0x0e80 && codePoint <= 0x0eff) || // lao
    (codePoint >= 0x1000 && codePoint <= 0x109f) || // birmanês
    (codePoint >= 0x1780 && codePoint <= 0x17ff) // khmer
  );
}

/** `true` para escritas sem espaço entre palavras (CJK etc.). */
export function isUnspacedChar(char: string): boolean {
  const codePoint = char.codePointAt(0);
  return codePoint !== undefined && isUnspacedCodePoint(codePoint);
}

const PUNCTUATION_RE = /\p{P}/u;
const OPEN_PUNCTUATION = new Set(['(', '[', '{', '"', "'", '«', '“', '‘', '¡', '¿']);
const WHITESPACE_RE = /\s/;

export function isPunctuationLike(char: string): boolean {
  return PUNCTUATION_RE.test(char);
}

function lastChar(text: string): string {
  const chars = Array.from(text);
  return chars[chars.length - 1] ?? '';
}

function firstChar(text: string): string {
  return Array.from(text)[0] ?? '';
}

/** Trim + colapso de espaços da transcrição vinda do backend. */
export function sanitizeDictation(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Decide se é necessário inserir um espaço na fronteira `left` | `right`.
 * Nunca adiciona espaço quando já há whitespace, em pontuação, depois de
 * abertura de parêntese/aspa ou entre caracteres de escrita sem espaço.
 */
export function needsBoundarySpace(left: string, right: string): boolean {
  if (!left || !right) return false;
  const last = lastChar(left);
  const first = firstChar(right);
  if (!last || !first) return false;
  if (WHITESPACE_RE.test(last) || WHITESPACE_RE.test(first)) return false;
  if (isUnspacedChar(last) || isUnspacedChar(first)) return false;
  if (isPunctuationLike(first) || OPEN_PUNCTUATION.has(last)) return false;
  return true;
}

/** Junta dois trechos de transcrição com a mesma regra do backend. */
export function joinTranscript(left: string, right: string): string {
  const head = left.trimEnd();
  const tail = right.trimStart();
  if (!head) return tail;
  if (!tail) return head;
  return needsBoundarySpace(head, tail) ? `${head} ${tail}` : `${head}${tail}`;
}

/** Texto visível do ditado: parte confirmada + parte interina. */
export function transcriptText(committed: string, interim: string): string {
  return joinTranscript(committed, interim);
}

/** Snapshots do texto antes/depois do ponto de inserção (cursor no fim da seleção). */
export function insertionAt(value: string, caret: number | null | undefined): DictationInsertion {
  const position =
    typeof caret === 'number' && Number.isFinite(caret)
      ? Math.max(0, Math.min(Math.trunc(caret), value.length))
      : value.length;
  return { before: value.slice(0, position), after: value.slice(position) };
}

/**
 * Aplica a transcrição corrente no rascunho ao redor do ponto de inserção.
 * Transcrição vazia devolve o rascunho original (sem alterar nada).
 */
export function applyDictation(insertion: DictationInsertion, transcript: string): string {
  const text = sanitizeDictation(transcript);
  if (!text) return insertion.before + insertion.after;
  const lead = needsBoundarySpace(insertion.before, text) ? ' ' : '';
  const trail = needsBoundarySpace(text, insertion.after) ? ' ' : '';
  return `${insertion.before}${lead}${text}${trail}${insertion.after}`;
}

/** Tamanho aproximado em MB (suficiente para os cartões de modelo). */
export function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
