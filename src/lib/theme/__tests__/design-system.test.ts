// @vitest-environment node
/**
 * Design-system source guards for the Clesson-derived visual language.
 *
 * Themes override semantic palette tokens inline on <html> and toggle `.dark`,
 * so every new ambient/glow/hairline utility must be derived from those tokens
 * with `var()`/`color-mix` instead of carrying a fixed palette of its own.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import themeTokens from '@data/theme-tokens.json';

const CSS_PATH = resolve(process.cwd(), 'src/styles/globals.css');

function readCss(): string {
  return readFileSync(CSS_PATH, 'utf8');
}

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listSourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

/** First declaration block that starts at `selector {`, brace-matched. */
function firstBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `missing rule ${selector}`).toBeGreaterThan(-1);
  const open = css.indexOf('{', start);
  let depth = 0;
  let close = css.length;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}') {
      depth -= 1;
      if (depth === 0) {
        close = index;
        break;
      }
    }
  }
  return css.slice(open + 1, close);
}

const FIXED_COLOR = /(#[0-9a-f]{3,8}\b|rgba?\(\s*\d|hsla?\(\s*\d)/i;

describe('Clesson-derived design-system tokens', () => {
  it('keeps every required palette token in both built-in modes', () => {
    const css = readCss();
    const light = firstBlock(css, ':root');
    const dark = firstBlock(css, '.dark');

    for (const token of themeTokens.required) {
      expect(light, `light --${token}`).toContain(`--${token}:`);
      expect(dark, `dark --${token}`).toContain(`--${token}:`);
    }
  });

  it('derives glow and shadow tokens from semantic palette tokens', () => {
    const css = readCss();
    const light = firstBlock(css, ':root');
    const dark = firstBlock(css, '.dark');

    for (const token of ['--ui-accent-shadow', '--ui-accent-shadow-strong']) {
      expect(light, `light ${token}`).toContain(`${token}:`);
      expect(dark, `dark ${token}`).toContain(`${token}:`);
      expect(light, `light ${token} uses var()`).toMatch(new RegExp(`${token}:[^;]*var\\(--`));
      expect(dark, `dark ${token} uses var()`).toMatch(new RegExp(`${token}:[^;]*var\\(--`));
    }

    const derivedLines = [light, dark]
      .map((block) =>
        block
          .split('\n')
          .filter((line) => /--ui-(ambient|accent|elevation|popover)/.test(line))
          .join('\n'),
      )
      .join('\n');
    expect(derivedLines).toContain('color-mix(');
    expect(derivedLines).not.toMatch(FIXED_COLOR);
  });

  it('exposes theme-aware shadow utilities through Tailwind theme variables', () => {
    const css = readCss();
    const theme = firstBlock(css, '@theme inline');

    expect(theme).toContain('--shadow-glow:');
    expect(theme).toContain('--shadow-glow-strong:');
    expect(theme).toContain('--shadow-elevated:');
    expect(theme).toContain('--shadow-popover:');
    expect(theme).toMatch(/--shadow-glow:[^;]*var\(--ui-accent-shadow\)/);
    expect(theme).toMatch(/--shadow-elevated:[^;]*var\(--ui-elevation-shadow\)/);
  });

  it('retires ambient background glow and keeps sources free of ui-ambient-canvas', () => {
    const css = readCss();
    expect(css).not.toContain('.ui-ambient-canvas');
    expect(css).not.toContain('--ui-ambient-accent');
    expect(css).not.toContain('--ui-ambient-success');

    for (const file of listSourceFiles(resolve(process.cwd(), 'src'))) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} uses retired ui-ambient-canvas`).not.toContain('ui-ambient-canvas');
    }
  });

  it('ships the Clesson utilities without raw colors or closed borders', () => {
    const css = readCss();
    for (const selector of [
      '.ui-card',
      '.ui-info-card',
      '.ui-composer-card',
      '.ui-btn-primary',
      '.ui-btn-capsule',
      '.ui-btn-capsule-hover',
      '.ui-menu-item',
      '.ui-btn-motion',
      '.ui-composer-tool',
      '.ui-composer-chip',
      '.ui-composer-send',
      '.ui-tabs-indicator',
      '.ui-segmented-indicator',
      '.ui-code-tab-indicator',
      '.ui-code-tab-trigger',
      '.ui-rail-item',
      '.ui-nav-active',
      '.ui-sidebar',
      '.ui-sidebar-row',
      '.ui-sidebar-cta',
      '.ui-sidebar-footer',
      '.ui-sidebar-workspace-current',
      '.ui-sidebar-workspace-scrim',
      '.ui-context-trigger',
      '.ui-context-popover',
      '.ui-context-section',
      '.ui-context-bar',
      '.ui-user-bubble',
      '.ui-agent-bubble',
      '.ui-chat-capsule',
      '.ui-chat-panel',
      '.ui-chat-subagent-card',
      '.ui-chat-divider-line',
      '.ui-chat-divider-capsule',
      '.ui-chat-alert',
      '.ui-chat-edit-card',
      '.ui-chat-queue-tray',
      '.ui-chat-source-chip',
      '.ui-chat-source-card',
      '.ui-chat-jump',
      '.ui-chat-skeleton',
      '.ui-switch',
      '.ui-thinking-track',
      '.ui-thinking-pattern',
      '.ui-thinking-tick',
      '.ui-panel-surface',
      '.ui-panel-header',
      '.ui-panel-footer',
      '.ui-panel-tabs',
    ]) {
      const block = firstBlock(css, selector);
      expect(block.trim().length, `${selector} is not empty`).toBeGreaterThan(0);
      expect(block, `${selector} raw color`).not.toMatch(FIXED_COLOR);
      expect(block, `${selector} closed border`).not.toMatch(/(^|[;{\s])border(-[a-z]+)?\s*:/);
    }
  });

  it('keeps the user bubble on the neutral composer surface without accent glow', () => {
    const block = firstBlock(readCss(), '.ui-user-bubble');

    expect(block).not.toContain('var(--accent)');
    expect(block).not.toContain('--ui-accent-shadow');
    expect(block).not.toContain('gradient(');
    expect(block).toContain('var(--border)');
    expect(block).toContain('var(--ui-elevation-shadow)');
  });

  it('derives the agent-tinted bubble hairline from its contrasting ink', () => {
    const block = firstBlock(readCss(), '.ui-agent-bubble');

    expect(block).toContain('color-mix(');
    expect(block).toContain('currentColor');
    expect(block).toContain('var(--ui-elevation-shadow)');
    expect(block).not.toMatch(FIXED_COLOR);
  });

  it('styles native checkbox and radio controls with themes while sparing Markdown task lists', () => {
    const css = readCss();
    expect(css).toContain("input[type='checkbox']:not(.zylara-task-checkbox)");
    expect(css).toContain("input[type='radio']:not(.zylara-task-checkbox)");
    expect(css).toMatch(/input\[type='checkbox'\][^{]*:checked/);
    expect(css).toMatch(/input\[type='checkbox'\][^{]*:checked::after/);
  });

  it('ships the GenUI visual system with three surface profiles and tokenized utilities', () => {
    const css = readCss();

    for (const selector of [
      '.genui-root',
      ".genui-root[data-genui-surface='chat']",
      ".genui-root[data-genui-surface='code']",
      ".genui-root[data-genui-surface='agent']",
      '.genui-card',
      '.genui-tile',
      '.genui-inset',
      '.genui-icon-tile',
      '.genui-marker-tile',
      '.genui-empty',
      '.genui-media',
      '.genui-chip',
      '.genui-list-frame',
      '.genui-tone-rail',
      '.genui-code-block',
      '.genui-card-header',
      '.genui-card-body',
      '.genui-option',
      '.genui-option-mark',
      '.genui-segmented',
      '.genui-segmented-indicator',
      '.genui-reveal-frame',
      '.genui-flashcard-inner',
      '.genui-panel-enter',
      '.genui-live-dot',
      '.genui-skeleton',
      '.genui-grid',
      '.genui-tabs .genui-tabs-list',
      '.genui-tabs .genui-tab-trigger',
      '.genui-tabs .ui-tabs-indicator',
      '.genui-lift',
    ]) {
      const block = firstBlock(css, selector);
      expect(block.trim().length, `${selector} is not empty`).toBeGreaterThan(0);
      expect(block, `${selector} raw color`).not.toMatch(FIXED_COLOR);
      expect(block, `${selector} closed border`).not.toMatch(/(^|[;{\s])border(?!-radius)(-[a-z]+)?\s*:/);
    }

    for (const keyframe of [
      'genui-rise',
      'genui-glint',
      'genui-body-in',
      'genui-panel-in',
      'genui-pop',
      'genui-pop-in',
      'genui-live',
      'genui-grow-y',
      'genui-grow-x',
      'genui-draw',
      'genui-fade',
    ]) {
      expect(css).toContain(`@keyframes ${keyframe}`);
    }

    expect(css).toContain('@container (min-width: 24rem)');
    expect(css).toContain('@container (min-width: 40rem)');
    expect(css).toMatch(/html\.reduce-motion\s+\.genui-reveal/);
    expect(css).toMatch(/html\.reduce-motion\s+\.genui-lift:hover/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.genui-reveal/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.genui-skeleton\s*\{[^}]*animation:\s*none/);
    expect(css).toMatch(/\[data-genui-anim='draw'\]\s*\{[^}]*stroke-dasharray:\s*1/);
    expect(css).toContain('.genui-tabs .genui-tab-trigger + .genui-tab-trigger::before');
    expect(css).toMatch(/\.genui-tabs \.ui-tabs-indicator\s*\{[^}]*box-shadow:/);
    expect(css).toMatch(/\.ui-tabs-indicator\[data-ready='true'\]\s*\{[^}]*transition:/);

    // Ícones são fill-free; apenas marcadores numéricos/de letra mantêm o tile.
    const iconTile = firstBlock(css, '.genui-icon-tile');
    expect(iconTile).not.toMatch(/(^|[;{\s])background(-[a-z]+)?\s*:/);
    expect(iconTile).not.toMatch(/(^|[;{\s])box-shadow\s*:/);
    expect(iconTile).toContain('color: var(--genui-tone, var(--accent))');
    expect(firstBlock(css, '.genui-marker-tile')).toContain('background-color:');
  });

  it('neutralizes the new primary-button motion under the in-app reduce-motion setting', () => {
    const css = readCss();
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-btn-primary[^{]*\{[^}]*transform:\s*none/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-btn-primary/);
  });

  it('neutralizes composer tool/send transforms and keeps their states tokenized', () => {
    const css = readCss();
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-composer-tool:active[^{]*\{[^}]*transform:\s*none/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-composer-send:not\(:disabled\):hover/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-composer-tool:active/);
    expect(css).toMatch(/\.ui-composer-tool:active:not\(:disabled\)\s*\{[^}]*scale\(0\.98\)/);
    expect(css).not.toMatch(/\.ui-composer-send:not\(:disabled\):hover\s*\{[^}]*scale\(/);
    expect(css).toMatch(/\.ui-composer-send:not\(:disabled\):active\s*\{[^}]*scale\(0\.98\)/);
    expect(css).not.toMatch(/transform:\s*scale\(1\.02\)/);
    // Disabled send uses only semantic tokens, never a gray/white literal.
    const disabled = firstBlock(css, '.ui-composer-send:disabled');
    expect(disabled).toContain('color-mix(');
    expect(disabled).not.toMatch(FIXED_COLOR);
  });

  it('keeps the composer card free of an accent perimeter on focus', () => {
    const css = readCss();
    expect(css).not.toContain('.ui-composer-card:focus-within');
  });

  it('ships the Clesson tab, selector and press-keyframe motion with tokenized colors', () => {
    const css = readCss();
    const theme = firstBlock(css, '@theme inline');

    for (const token of [
      '--ease-swift:',
      '--animate-tab-icon-pop:',
      '--animate-tab-panel-enter:',
      '--animate-tooltip-in:',
      '--animate-menu-in:',
      '--animate-menu-out:',
    ]) {
      expect(theme).toContain(token);
    }
    for (const name of ['tab-icon-pop', 'tab-panel-enter', 'tooltip-in', 'menu-in', 'menu-out']) {
      expect(css).toContain(`@keyframes ${name}`);
    }
    expect(css).not.toContain('--animate-tab-glow');
    expect(css).not.toContain('@keyframes tab-glow');
    expect(css).not.toContain('.ui-tab-trigger-animated::after');
    expect(theme).not.toContain('--animate-tab-glow');

    for (const selector of [
      '.ui-btn-motion',
      '.ui-tabs-indicator',
      '.ui-segmented-indicator',
      '.ui-code-tab-indicator',
      '.ui-code-tab-trigger',
    ]) {
      const block = firstBlock(css, selector);
      expect(block.trim().length, `${selector} is not empty`).toBeGreaterThan(0);
      expect(block, `${selector} raw color`).not.toMatch(FIXED_COLOR);
      expect(block, `${selector} closed border`).not.toMatch(/(^|[;{\s])border(-[a-z]+)?\s*:/);
    }

    expect(css).toMatch(/\.ui-tabs-indicator,[\s\S]{0,160}top:\s*0;/);
    expect(css).toMatch(/\.ui-tabs-indicator\[data-ready='true'\][^{]*\{[^}]*transition:/);

    // Default tabs use the neutral context-trigger capsule (no accent/glow).
    const indicator = firstBlock(css, '.ui-tabs-indicator');
    expect(indicator).toContain('var(--surface-hover)');
    expect(indicator).toContain('var(--border)');
    expect(indicator).not.toContain('radial-gradient');
    expect(indicator).not.toContain('accent');
    expect(css).toContain('.ui-tabs-list .ui-tab-trigger + .ui-tab-trigger::before');
    expect(css).toContain(
      ".ui-tabs-list[data-orientation='vertical'] .ui-tab-trigger + .ui-tab-trigger::before",
    );
    expect(css).toMatch(
      /\.ui-tabs-list \.ui-tab-trigger\[data-state='active'\] \+ \.ui-tab-trigger::before\s*\{[^}]*opacity:\s*0/,
    );
    expect(css).toMatch(/\.ui-segmented-indicator\[data-ready='true'\][^{]*\{[^}]*transition:/);
    expect(css).toMatch(/\.ui-code-tab-indicator\[data-ready='true'\][^{]*\{[^}]*transition:/);
    expect(css).toMatch(
      /\.ui-code-tab-trigger\[aria-selected='true'\][^{]*>\s*svg[^{]*\{[^}]*animation:\s*tab-icon-pop/,
    );
    expect(css).toMatch(
      /html\.reduce-motion\s+\.ui-tabs-indicator,[\s\S]{0,180}html\.reduce-motion\s+\.ui-code-tab-indicator[^{]*\{[^}]*transition-duration:\s*0\.01ms/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-code-tab-indicator\s*\{[^}]*transition:\s*none/,
    );
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-tab-panel[^{]*\{[^}]*animation:\s*none/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-btn-motion:hover/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-tab-panel/);
  });

  it('ships the shared right-sidebar chrome with tokenized hairlines and transparent tabs', () => {
    const css = readCss();

    for (const selector of ['.ui-panel-surface', '.ui-panel-header', '.ui-panel-footer']) {
      const block = firstBlock(css, selector);
      expect(block, `${selector} uses semantic tokens`).toContain('var(--');
      expect(block, `${selector} uses color-mix`).toContain('color-mix(');
    }
    const tabStrip = firstBlock(css, '.ui-panel-tabs');
    expect(tabStrip).not.toContain('accent');
    expect(tabStrip).not.toContain('background');
    expect(tabStrip).not.toContain('box-shadow');
    expect(css).not.toContain('.ui-panel-tabs [data-panel-tab-slot]');
  });

  it('ships the Clesson sidebar rail with tokenized active glow and reduced-motion neutralization', () => {
    const css = readCss();

    expect(css).toContain('@keyframes sidebar-rail-in');
    expect(css).toMatch(
      /\.ui-sidebar\s+\.ui-nav-active,[\s\S]{0,240}\.ui-sidebar\s+\.ui-sidebar-row\[data-active='true'\][^{]*\{[^}]*background-image:\s*linear-gradient/,
    );
    expect(css).toMatch(
      /\.ui-sidebar\s+\.ui-nav-active::before,[\s\S]{0,240}\.ui-sidebar\s+\.ui-sidebar-row\[data-active='true'\]::before[^{]*\{[^}]*left:\s*calc\(-1 \* var\(--ui-sidebar-gutter\)\)/,
    );
    expect(css).toMatch(
      /\.ui-sidebar\s+\.ui-nav-active::before,[\s\S]{0,420}box-shadow:\s*0 0 12px var\(--ui-accent-shadow-strong\)/,
    );
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-sidebar\s+\.ui-nav-active::before/);
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-sidebar\s+\.ui-nav-active::before/,
    );
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-sidebar button\.ui-sidebar-row:active/);
  });

  it('ships the chat transcript surfaces with tokenized keyframes and reduced-motion neutralization', () => {
    const css = readCss();
    const theme = firstBlock(css, '@theme inline');

    for (const token of [
      '--animate-chat-panel-in:',
      '--animate-chat-divider-in:',
      '--animate-chat-alert-in:',
      '--animate-chat-live-pulse:',
    ]) {
      expect(theme).toContain(token);
    }
    for (const name of [
      'chat-panel-in',
      'chat-divider-in',
      'chat-alert-in',
      'chat-live-pulse',
    ]) {
      expect(css).toContain(`@keyframes ${name}`);
    }

    expect(css).toMatch(/html\.reduce-motion\s+button\.ui-chat-capsule:hover:not\(:disabled\)/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-chat-jump:hover svg/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-chat-skeleton\s*\{[^}]*background-image:\s*none/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-chat-jump:hover svg/);
  });

  it('keeps transcript capsules, panels and cards transparent and borderless', () => {
    const css = readCss();
    for (const selector of [
      '.ui-chat-capsule',
      '.ui-chat-panel',
      '.ui-chat-divider-capsule',
      '.ui-chat-queue-tray',
      '.ui-chat-source-chip',
      '.ui-chat-source-card',
    ]) {
      const block = firstBlock(css, selector);
      expect(block, `${selector} keeps no background fill`).not.toMatch(
        /(^|[;{\s])background(-[a-z]+)?\s*:/,
      );
      expect(block, `${selector} keeps no inset hairline`).not.toMatch(
        /(^|[;{\s])box-shadow\s*:[^;]*inset/,
      );
    }
    expect(css).not.toContain('.ui-chat-typing-dot');
    expect(css).not.toContain('chat-dot-bounce');
    expect(css).not.toContain('.ui-chat-turn[data-streaming');
    expect(css).not.toMatch(/\.ui-chat-(panel|divider-capsule|source-card|queue-tray)[^{]*\{[^}]*box-shadow\s*:[^;]*inset/);
    expect(css).toMatch(
      /button\.ui-chat-capsule:hover:not\(:disabled\)\s*\{[^}]*box-shadow:\s*[^;]*inset/,
    );
    expect(css).toMatch(/\.ui-chat-capsule\[data-live='true'\]\s*\{[^}]*box-shadow:\s*none/);
    expect(css).toMatch(
      /button\.ui-chat-capsule\[data-live='true'\]:hover:not\(:disabled\)\s*\{[^}]*box-shadow:\s*none/,
    );
  });

  it('frames the chat subagent card with the button-capsule surface and state-toned hairlines', () => {
    const css = readCss();
    const base = firstBlock(css, '.ui-chat-subagent-card');

    expect(base).toMatch(/background-color:\s*color-mix\([^;]*var\(--surface-hover\)\s*64%/);
    expect(base).toMatch(/background-image:\s*linear-gradient\(/);
    expect(base).toContain('var(--foreground) 5%');
    expect(base).toContain('var(--foreground) 6%');
    expect(base).toContain('color-mix(in oklab, var(--border) 82%, transparent)');
    expect(base).toMatch(/transition:/);

    const running =
      css.match(/\.ui-chat-subagent-card\[data-state='running'\]\s*\{[^}]*\}/)?.[0] ?? '';
    expect(running).toContain('var(--accent-soft)');
    expect(running).toContain('var(--accent)');
    expect(running).toContain('var(--ui-accent-shadow-strong)');

    const error =
      css.match(/\.ui-chat-subagent-card\[data-state='error'\]\s*\{[^}]*\}/)?.[0] ?? '';
    expect(error).toContain('var(--danger-soft)');
    expect(error).toContain('var(--danger)');

    expect(css).not.toMatch(/\.ui-chat-subagent-card\[data-state='(done|cancelled)'\]/);
  });

  it('keeps the Settings rail tabs without the left-edge indicator', () => {
    const css = readCss();

    expect(css).toMatch(
      /\.ui-sidebar\s+\.ui-tab-trigger\[data-tab-variant='sidebar'\]::before\s*\{[^}]*content:\s*none/,
    );
  });

  it('styles the selected CompactRail item and rail tabs with the context trigger surface and tokenized motion', () => {
    const css = readCss();

    expect(css).not.toContain('.ui-rail-indicator');
    expect(css).toMatch(
      /\.ui-rail-item\[aria-pressed='true'\],[\s\S]{0,140}\.ui-tab-trigger\[data-tab-variant='rail'\]\[data-state='active'\][^{]*\{[^}]*color-mix\([^}]*var\(--surface-hover\)/,
    );
    expect(css).toMatch(
      /\.ui-rail-item\[aria-pressed='true'\],[\s\S]{0,140}\.ui-tab-trigger\[data-tab-variant='rail'\]\[data-state='active'\][^{]*\{[^}]*var\(--border\)/,
    );
    expect(css).toMatch(
      /\.ui-rail-item\[aria-pressed='true'\]:hover,[\s\S]{0,400}\.ui-tab-trigger\[data-tab-variant='rail'\]\[data-state='active'\]:hover,[\s\S]{0,160}\{[^}]*background-color:\s*var\(--accent-soft\)/,
    );
    expect(css).toMatch(
      /\.ui-rail-item\[aria-pressed='true'\][^{]*>\s*svg,[\s\S]{0,160}\.ui-tab-trigger\[data-tab-variant='rail'\]\[data-state='active'\][^{]*>\s*svg[^{]*\{[^}]*animation:\s*tab-icon-pop/,
    );
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-rail-item\s*>\s*svg/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-rail-item\s*>\s*svg/);
  });

  it('ships the Clesson context trigger, popover, hero sections and bars with tokenized reduced-motion states', () => {
    const css = readCss();

    expect(css).toMatch(/\.ui-context-trigger\s*\{[^}]*color-mix\(/);
    expect(css).toMatch(/\.ui-btn-capsule\s*\{[^}]*color-mix\(/);
    expect(css).toMatch(/\.ui-btn-capsule:hover:not\(:disabled\)\s*\{[^}]*var\(--accent-soft\)/);
    expect(css).toMatch(/\.ui-btn-capsule-hover\s*\{[^}]*transition:/);
    expect(css).toMatch(
      /\.ui-btn-capsule-hover:hover:not\(:disabled\)\s*\{[^}]*color-mix\(/,
    );
    expect(css).not.toMatch(
      /\.ui-btn-capsule-hover:hover:not\(:disabled\)\s*\{[^}]*scale\(/,
    );
    expect(css).toMatch(
      /\.ui-btn-capsule-hover:active:not\(:disabled\)\s*\{[^}]*var\(--accent-soft\)/,
    );
    expect(css).toMatch(
      /\.ui-btn-capsule-hover\[data-no-scale='true'\]:hover:not\(:disabled\)/,
    );
    expect(css).toMatch(/\.ui-menu-item\s*\{[^}]*transition:/);
    expect(css).toMatch(
      /\.ui-menu-item\[data-highlighted\][^{]*\{[^}]*color-mix\(/,
    );
    expect(css).not.toMatch(
      /\.ui-menu-item\[data-highlighted\][^{]*\{[^}]*scale\(/,
    );
    expect(css).toMatch(
      /\.ui-menu-item\[data-selected='true'\][^{]*\{[^}]*var\(--accent-soft\)/,
    );
    expect(css).toMatch(
      /\.ui-menu-item\[data-state='checked'\][^{]*\{[^}]*var\(--accent-soft\)/,
    );
    expect(css).toMatch(
      /\.ui-menu-item\[data-variant='danger'\][^{]*\{[^}]*var\(--danger-soft\)/,
    );
    expect(css).toMatch(
      /\.ui-menu-item\[data-no-scale='true'\][^{]*\{[^}]*transform:\s*none/,
    );
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-menu-item\[data-highlighted\]/);
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-menu-item\[data-highlighted\]/,
    );
    const agentCard =
      css.match(/\.ui-menu-item\.ui-agent-row-card\[data-selected='true'\]\s*\{[^}]*\}/)?.[0] ??
      '';
    expect(agentCard).toContain('var(--agent-row-tint, var(--accent))');
    expect(agentCard).toContain('color-mix(');
    expect(agentCard).toContain('linear-gradient(');
    expect(agentCard).toContain('var(--surface)');
    expect(agentCard).toContain('var(--border)');
    expect(agentCard).not.toContain('--accent-soft');
    expect(css).toMatch(
      /\.ui-menu-item\.ui-agent-row-card\[data-selected='true'\]:hover[^{]*\{[^}]*var\(--agent-row-tint, var\(--accent\)\)/,
    );
    expect(css).toMatch(/\.ui-context-trigger\[data-tier='critical'\]\s*\{[^}]*var\(--danger-soft\)/);
    expect(css).toMatch(/\.ui-context-section\s*\{[^}]*color-mix\(/);
    expect(css).toMatch(/\.ui-context-bar\s*\{[^}]*var\(--surface-active\)/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-context-trigger:active:not\(:disabled\)/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-btn-capsule:active:not\(:disabled\)/);
    expect(css).toMatch(/html\.reduce-motion\s+\.ui-btn-capsule-hover:hover:not\(:disabled\)/);
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-context-trigger:active:not\(:disabled\)/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-btn-capsule:active:not\(:disabled\)/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-btn-capsule-hover:hover:not\(:disabled\)/,
    );
  });

  it('ships the Clesson Markdown prose with tokenized surfaces and no closed borders', () => {
    const css = readCss();
    const start = css.indexOf('/* Markdown / prose');
    const end = css.indexOf('/* Streaming caret', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const prose = css.slice(start, end);
    expect(prose, 'prose raw color').not.toMatch(FIXED_COLOR);

    const base = firstBlock(css, '.zylara-prose');
    expect(base).toContain('--md-hairline: color-mix(');
    expect(base).toContain('--md-surface-top:');
    expect(base).toContain('--md-elevation:');

    for (const selector of [
      '.zylara-prose details',
      '.zylara-prose .zylara-table-wrap',
      '.zylara-prose .zylara-table-wrap table',
      '.zylara-prose kbd',
      '.zylara-prose :not(pre) > code',
      '.zylara-prose .zylara-md-fallback',
      '.zylara-prose .zylara-task-checkbox',
    ]) {
      const block = firstBlock(css, selector);
      expect(block.trim().length, `${selector} is not empty`).toBeGreaterThan(0);
      expect(block, `${selector} raw color`).not.toMatch(FIXED_COLOR);
      expect(block, `${selector} closed border`).not.toMatch(/[;{]\s*border\s*:\s*(?![0\s]|none\b)/);
    }

    expect(firstBlock(css, '.zylara-prose details')).toContain('inset 0 0 0 1px var(--md-hairline)');
    expect(firstBlock(css, '.zylara-prose .zylara-table-wrap')).toContain(
      'inset 0 0 0 1px var(--md-hairline)',
    );
    expect(firstBlock(css, '.zylara-prose hr')).toContain('background-image: linear-gradient(');
    expect(firstBlock(css, '.zylara-prose hr')).not.toMatch(/border-top/);
  });

  it('ships the Clesson toast recipe with semantic tones, tokenized actions and reduced motion', () => {
    const css = readCss();

    const vars = firstBlock(css, '.zylara-toaster[data-sonner-toaster][data-sonner-theme]');
    expect(vars).toContain('--normal-bg: var(--surface-raised)');
    expect(vars).toContain('--normal-bg-hover: var(--surface-hover)');
    expect(vars).toContain('--normal-border: var(--border)');
    expect(vars).toContain('--normal-text: var(--foreground)');
    expect(vars).toContain('--border-radius: var(--theme-radius-2xl)');
    expect(vars).toContain('font-family: var(--theme-ui-font)');
    expect(vars).not.toMatch(FIXED_COLOR);

    const toast = firstBlock(css, ".zylara-toaster [data-sonner-toast][data-styled='true']");
    expect(toast).toContain('border: 0;');
    expect(toast).toContain('background-color: color-mix(');
    expect(toast).toContain('background-image:');
    expect(toast).toMatch(
      /linear-gradient\(\s*90deg,\s*transparent,\s*color-mix\(in oklab, var\(--zylara-toast-tone\)/,
    );
    expect(toast).toContain('color-mix(in oklab, var(--surface-raised)');
    expect(toast).toContain('inset 0 0 0 1px color-mix(in oklab, var(--border)');
    expect(toast).toContain('hsl(var(--shadow-color)');
    expect(toast).toContain('--zylara-toast-tone: var(--accent)');
    expect(toast).toContain('--zylara-toast-soft: var(--accent-soft)');
    expect(toast).not.toMatch(FIXED_COLOR);
    expect(toast).not.toMatch(/border:\s*1px/);

    for (const [type, tone, soft] of [
      ['success', 'success', 'success-soft'],
      ['error', 'danger', 'danger-soft'],
      ['warning', 'warning', 'warning-soft'],
    ] as const) {
      const block = firstBlock(
        css,
        `.zylara-toaster [data-sonner-toast][data-styled='true'][data-type='${type}']`,
      );
      expect(block, type).toContain(`--zylara-toast-tone: var(--${tone});`);
      expect(block, type).toContain(`--zylara-toast-soft: var(--${soft});`);
      expect(block, type).not.toMatch(FIXED_COLOR);
    }

    const title = firstBlock(
      css,
      ".zylara-toaster [data-sonner-toast][data-styled='true'] [data-title]",
    );
    expect(title).toContain('font-size: 13px');
    expect(title).toContain('font-weight: 600');
    expect(title).toContain('color: var(--foreground)');
    expect(title).not.toMatch(FIXED_COLOR);

    const description = firstBlock(
      css,
      ".zylara-toaster [data-sonner-toast][data-styled='true'] [data-description]",
    );
    expect(description).toContain('font-size: 12px');
    expect(description).toContain('color: var(--foreground-muted)');
    expect(description).not.toMatch(FIXED_COLOR);

    const icon = firstBlock(
      css,
      ".zylara-toaster [data-sonner-toast][data-styled='true'] [data-icon]",
    );
    expect(icon).toContain('background-color: var(--zylara-toast-soft)');
    expect(icon).toContain('color: var(--zylara-toast-tone)');
    expect(icon).toContain(
      'inset 0 0 0 1px color-mix(in oklab, var(--zylara-toast-tone) 26%, transparent)',
    );
    expect(icon).toContain('border-radius: var(--theme-radius-lg)');
    expect(icon).not.toMatch(FIXED_COLOR);

    const action = firstBlock(
      css,
      ".zylara-toaster [data-sonner-toast][data-styled='true'] [data-button]",
    );
    expect(action).toMatch(/background-image:\s*linear-gradient\(\s*135deg/);
    expect(action).toContain('var(--accent)');
    expect(action).toContain('var(--accent-hover)');
    expect(action).toContain('color: var(--accent-foreground)');
    expect(action).toContain('border-radius: var(--theme-radius-lg)');
    expect(action).not.toMatch(FIXED_COLOR);

    const cancel = firstBlock(
      css,
      ".zylara-toaster [data-sonner-toast][data-styled='true'] [data-button][data-cancel]",
    );
    expect(cancel).toContain('background-image: none');
    expect(cancel).toContain('background-color: color-mix(in oklab, var(--surface-hover)');
    expect(cancel).toContain('color: var(--foreground)');
    expect(cancel).toContain('inset 0 0 0 1px color-mix(in oklab, var(--border)');
    expect(cancel).not.toMatch(FIXED_COLOR);

    const close = firstBlock(
      css,
      ".zylara-toaster [data-sonner-toast][data-styled='true'][data-y-position] [data-close-button]",
    );
    expect(close).toContain('border: 0;');
    expect(close).toContain('width: 24px');
    expect(close).toContain('height: 24px');
    expect(close).toContain('inset 0 0 0 1px color-mix(in oklab, var(--border)');
    expect(close).toContain('color: var(--foreground-muted)');
    expect(close).not.toMatch(FIXED_COLOR);

    expect(css).toMatch(
      /\.zylara-toaster \[data-sonner-toast\]\[data-styled='true'\] \[data-button\]:focus-visible[\s\S]{0,240}outline: 2px solid var\(--accent\)/,
    );
    expect(css).toMatch(
      /html\.reduce-motion\s+\.zylara-toaster\s+\[data-sonner-toast\]\[data-styled='true'\]\s+\[data-button\]:hover[\s\S]{0,200}transform: none/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.zylara-toaster\s+\[data-sonner-toast\]\[data-styled='true'\]\s+\[data-button\]:hover[\s\S]{0,200}transform: none/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce\)[\s\S]*?\.zylara-toaster\s+\[data-icon\] \.animate-spin[\s\S]{0,140}animation: none/,
    );
  });
});
