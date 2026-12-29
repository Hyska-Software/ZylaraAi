/**
 * Bundled translation resources. English is the source-of-truth catalog; every
 * other locale must expose the same keys (enforced by `pnpm i18n:check` and
 * the catalog parity test).
 */
import ruAgents from '@/locales/ru/agents.json';
import ruArtifacts from '@/locales/ru/artifacts.json';
import ruChat from '@/locales/ru/chat.json';
import ruCode from '@/locales/ru/code.json';
import ruCommon from '@/locales/ru/common.json';
import ruComposer from '@/locales/ru/composer.json';
import ruGenui from '@/locales/ru/genui.json';
import ruInstaller from '@/locales/ru/installer.json';
import ruLibrary from '@/locales/ru/library.json';
import ruModels from '@/locales/ru/models.json';
import ruPalette from '@/locales/ru/palette.json';
import ruPlugins from '@/locales/ru/plugins.json';
import ruSettings from '@/locales/ru/settings.json';

import frAgents from '@/locales/fr/agents.json';
import frArtifacts from '@/locales/fr/artifacts.json';
import frChat from '@/locales/fr/chat.json';
import frCode from '@/locales/fr/code.json';
import frCommon from '@/locales/fr/common.json';
import frComposer from '@/locales/fr/composer.json';
import frGenui from '@/locales/fr/genui.json';
import frInstaller from '@/locales/fr/installer.json';
import frLibrary from '@/locales/fr/library.json';
import frModels from '@/locales/fr/models.json';
import frPalette from '@/locales/fr/palette.json';
import frPlugins from '@/locales/fr/plugins.json';
import frSettings from '@/locales/fr/settings.json';

import zhAgents from '@/locales/zh-CN/agents.json';
import zhArtifacts from '@/locales/zh-CN/artifacts.json';
import zhChat from '@/locales/zh-CN/chat.json';
import zhCode from '@/locales/zh-CN/code.json';
import zhCommon from '@/locales/zh-CN/common.json';
import zhComposer from '@/locales/zh-CN/composer.json';
import zhGenui from '@/locales/zh-CN/genui.json';
import zhInstaller from '@/locales/zh-CN/installer.json';
import zhLibrary from '@/locales/zh-CN/library.json';
import zhModels from '@/locales/zh-CN/models.json';
import zhPalette from '@/locales/zh-CN/palette.json';
import zhPlugins from '@/locales/zh-CN/plugins.json';
import zhSettings from '@/locales/zh-CN/settings.json';

import enAgents from '@/locales/en/agents.json';
import enArtifacts from '@/locales/en/artifacts.json';
import enChat from '@/locales/en/chat.json';
import enCode from '@/locales/en/code.json';
import enCommon from '@/locales/en/common.json';
import enComposer from '@/locales/en/composer.json';
import enGenui from '@/locales/en/genui.json';
import enInstaller from '@/locales/en/installer.json';
import enLibrary from '@/locales/en/library.json';
import enModels from '@/locales/en/models.json';
import enPalette from '@/locales/en/palette.json';
import enPlugins from '@/locales/en/plugins.json';
import enSettings from '@/locales/en/settings.json';

import esAgents from '@/locales/es/agents.json';
import esArtifacts from '@/locales/es/artifacts.json';
import esChat from '@/locales/es/chat.json';
import esCode from '@/locales/es/code.json';
import esCommon from '@/locales/es/common.json';
import esComposer from '@/locales/es/composer.json';
import esGenui from '@/locales/es/genui.json';
import esInstaller from '@/locales/es/installer.json';
import esLibrary from '@/locales/es/library.json';
import esModels from '@/locales/es/models.json';
import esPalette from '@/locales/es/palette.json';
import esPlugins from '@/locales/es/plugins.json';
import esSettings from '@/locales/es/settings.json';

import ptAgents from '@/locales/pt-BR/agents.json';
import ptArtifacts from '@/locales/pt-BR/artifacts.json';
import ptChat from '@/locales/pt-BR/chat.json';
import ptCode from '@/locales/pt-BR/code.json';
import ptCommon from '@/locales/pt-BR/common.json';
import ptComposer from '@/locales/pt-BR/composer.json';
import ptGenui from '@/locales/pt-BR/genui.json';
import ptInstaller from '@/locales/pt-BR/installer.json';
import ptLibrary from '@/locales/pt-BR/library.json';
import ptModels from '@/locales/pt-BR/models.json';
import ptPalette from '@/locales/pt-BR/palette.json';
import ptPlugins from '@/locales/pt-BR/plugins.json';
import ptSettings from '@/locales/pt-BR/settings.json';

export const resources = {
  en: {
    common: enCommon,
    chat: enChat,
    composer: enComposer,
    models: enModels,
    settings: enSettings,
    code: enCode,
    agents: enAgents,
    artifacts: enArtifacts,
    library: enLibrary,
    palette: enPalette,
    plugins: enPlugins,
    genui: enGenui,
    installer: enInstaller,
  },
  'pt-BR': {
    common: ptCommon,
    chat: ptChat,
    composer: ptComposer,
    models: ptModels,
    settings: ptSettings,
    code: ptCode,
    agents: ptAgents,
    artifacts: ptArtifacts,
    library: ptLibrary,
    palette: ptPalette,
    plugins: ptPlugins,
    genui: ptGenui,
    installer: ptInstaller,
  },
  es: {
    common: esCommon,
    chat: esChat,
    composer: esComposer,
    models: esModels,
    settings: esSettings,
    code: esCode,
    agents: esAgents,
    artifacts: esArtifacts,
    library: esLibrary,
    palette: esPalette,
    plugins: esPlugins,
    genui: esGenui,
    installer: esInstaller,
  },
  'zh-CN': {
    common: zhCommon,
    chat: zhChat,
    composer: zhComposer,
    models: zhModels,
    settings: zhSettings,
    code: zhCode,
    agents: zhAgents,
    artifacts: zhArtifacts,
    library: zhLibrary,
    palette: zhPalette,
    plugins: zhPlugins,
    genui: zhGenui,
    installer: zhInstaller,
  },
  fr: {
    common: frCommon,
    chat: frChat,
    composer: frComposer,
    models: frModels,
    settings: frSettings,
    code: frCode,
    agents: frAgents,
    artifacts: frArtifacts,
    library: frLibrary,
    palette: frPalette,
    plugins: frPlugins,
    genui: frGenui,
    installer: frInstaller,
  },
  ru: {
    common: ruCommon,
    chat: ruChat,
    composer: ruComposer,
    models: ruModels,
    settings: ruSettings,
    code: ruCode,
    agents: ruAgents,
    artifacts: ruArtifacts,
    library: ruLibrary,
    palette: ruPalette,
    plugins: ruPlugins,
    genui: ruGenui,
    installer: ruInstaller,
  },
} as const;
