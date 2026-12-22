import { describe, expect, it } from 'vitest';

import {
  applyDictation,
  formatMegabytes,
  insertionAt,
  isUnspacedChar,
  joinTranscript,
  needsBoundarySpace,
  sanitizeDictation,
  transcriptText,
} from './dictationDraft';

describe('dictationDraft', () => {
  it('inserts at the caret without deleting the surrounding draft', () => {
    const value = 'Olá mundo';
    const insertion = insertionAt(value, 3);
    // "Olá" + texto + " mundo": espaço nas duas fronteiras.
    expect(applyDictation(insertion, 'como vai')).toBe('Olá como vai mundo');
  });

  it('preserves the existing whitespace at the boundaries', () => {
    expect(applyDictation(insertionAt('Olá ', 4), 'mundo')).toBe('Olá mundo');
    expect(applyDictation(insertionAt('Olá', 3), 'mundo')).toBe('Olá mundo');
    expect(applyDictation(insertionAt('Olá', 3), ', mundo')).toBe('Olá, mundo');
    expect(applyDictation(insertionAt('', 0), 'primeira frase')).toBe('primeira frase');
    expect(applyDictation(insertionAt('Olá', 3), '')).toBe('Olá');
    expect(applyDictation(insertionAt('Olá', 3), '   ')).toBe('Olá');
  });

  it('keeps punctuation attached and handles an insertion in the middle of a paragraph', () => {
    expect(applyDictation(insertionAt('Nota:  fim', 6), 'muito importante')).toBe(
      'Nota: muito importante fim',
    );
    expect(applyDictation(insertionAt('Olá', 3), '.')).toBe('Olá.');
    expect(applyDictation(insertionAt('abre (', 6), 'texto)')).toBe('abre (texto)');
    expect(joinTranscript('olá', 'mundo')).toBe('olá mundo');
    expect(joinTranscript('olá', ', mundo')).toBe('olá, mundo');
    expect(joinTranscript('', 'olá')).toBe('olá');
  });

  it('does not add spaces between unspaced scripts (zh/ja/yue)', () => {
    expect(applyDictation(insertionAt('', 0), '你好世界')).toBe('你好世界');
    expect(applyDictation(insertionAt('你好', 2), '世界')).toBe('你好世界');
    expect(applyDictation(insertionAt('前', 1), '后')).toBe('前后');
    expect(applyDictation(insertionAt('こんにちは', 5), '世界')).toBe('こんにちは世界');
    expect(applyDictation(insertionAt('', 0), '你好，世界')).toBe('你好，世界');
    expect(needsBoundarySpace('你好', '世界')).toBe(false);
    expect(needsBoundarySpace('olá', '世界')).toBe(false);
    expect(isUnspacedChar('你')).toBe(true);
    expect(isUnspacedChar('あ')).toBe(true);
    expect(isUnspacedChar('a')).toBe(false);
    expect(isUnspacedChar('한')).toBe(false);
  });

  it('adds spaces for other spaced scripts including RTL and Indic languages', () => {
    expect(applyDictation(insertionAt('', 0), 'مرحبا بالعالم')).toBe('مرحبا بالعالم');
    expect(applyDictation(insertionAt('مرحبا', 5), 'بالعالم')).toBe('مرحبا بالعالم');
    expect(applyDictation(insertionAt('नमस्ते', 6), 'दुनिया')).toBe('नमस्ते दुनिया');
    expect(applyDictation(insertionAt('안녕하세요', 5), '세계')).toBe('안녕하세요 세계');
    expect(applyDictation(insertionAt('Olá', 3), 'mundo')).toBe('Olá mundo');
  });

  it('collapses whitespace in the transcript and builds the live text from both parts', () => {
    expect(sanitizeDictation('  olá   mundo \n como vai ')).toBe('olá mundo como vai');
    expect(transcriptText('olá mundo', 'como vai')).toBe('olá mundo como vai');
    expect(transcriptText('你好', '世界')).toBe('你好世界');
    expect(transcriptText('olá', '')).toBe('olá');
    expect(transcriptText('', 'olá')).toBe('olá');
  });

  it('clamps the caret and treats a missing caret as the end of the draft', () => {
    expect(insertionAt('abc', -5)).toEqual({ before: '', after: 'abc' });
    expect(insertionAt('abc', 99)).toEqual({ before: 'abc', after: '' });
    expect(insertionAt('abc', null)).toEqual({ before: 'abc', after: '' });
    expect(insertionAt('abc', undefined)).toEqual({ before: 'abc', after: '' });
    expect(insertionAt('abc', 1.9)).toEqual({ before: 'a', after: 'bc' });
  });

  it('formats model sizes in MB', () => {
    expect(formatMegabytes(59_707_625)).toBe('57 MB');
    expect(formatMegabytes(190_085_487)).toBe('181 MB');
    expect(formatMegabytes(0)).toBe('0 MB');
  });
});
