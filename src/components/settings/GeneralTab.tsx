import { useTranslation } from 'react-i18next';

import { SUPPORTED_LANGUAGES, type AppLocale } from '@/lib/i18n/languages';
import {
  FONT_SCALE_MAX_PERCENT,
  FONT_SCALE_MIN_PERCENT,
  FONT_SCALE_STEP_PERCENT,
  percentToScale,
  scaleToPercent,
} from '@/lib/fontScale';
import { LAYOUT_MODES } from '@/lib/layoutModes';
import { useAppStore, useUiStore } from '@/lib/store';
import {
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch,
} from '@/components/ui';
import { SettingRow, SettingsSection } from './shared';

export function GeneralTab() {
  const { t } = useTranslation('settings');
  const common = useTranslation('common');
  const settings = useAppStore((state) => state.settings);
  const saveSettings = useAppStore((state) => state.saveSettings);
  const enabledLayouts = useUiStore((state) => state.enabledLayouts);
  const setLayoutEnabled = useUiStore((state) => state.setLayoutEnabled);
  const enabledCount = LAYOUT_MODES.filter((mode) => enabledLayouts[mode.value]).length;
  const fontScalePercent = scaleToPercent(settings.fontScale);

  const sendOptions = [
    { value: 'enter', label: 'Enter' },
    { value: 'ctrl+enter', label: 'Ctrl+Enter' },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title={t('general.languageAndText.title')}
        description={t('general.languageAndText.description')}
      >
        <SettingRow
          label={t('general.language.label')}
          description={t('general.language.description')}
        >
          <Select
            value={settings.locale}
            onValueChange={(value) => void saveSettings({ locale: value as AppLocale })}
          >
            <SelectTrigger aria-label={t('general.language.aria')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUPPORTED_LANGUAGES.map((language) => (
                <SelectItem key={language.code} value={language.code}>
                  {language.nativeName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          vertical
          label={t('general.fontSize.label')}
          description={t('general.fontSize.description', {
            percent: fontScalePercent,
          })}
        >
          <Slider
            min={FONT_SCALE_MIN_PERCENT}
            max={FONT_SCALE_MAX_PERCENT}
            step={FONT_SCALE_STEP_PERCENT}
            value={fontScalePercent}
            valueLabel={`${fontScalePercent}%`}
            onValueChange={(value) => void saveSettings({ fontScale: percentToScale(value) })}
            aria-label={t('general.fontSize.aria')}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        title={t('general.layouts.title')}
        description={t('general.layouts.description')}
      >
        {LAYOUT_MODES.map((mode) => {
          const label = common.t(mode.labelKey);
          return (
            <SettingRow
              key={mode.value}
              label={label}
              description={common.t(mode.descriptionKey)}
            >
              <Switch
                checked={enabledLayouts[mode.value]}
                disabled={enabledLayouts[mode.value] && enabledCount === 1}
                onCheckedChange={(checked) => setLayoutEnabled(mode.value, checked)}
                aria-label={t('general.layouts.toggleAria', { name: label })}
              />
            </SettingRow>
          );
        })}
        <SettingRow
          label={t('general.legacyLayout.label')}
          description={t('general.legacyLayout.description')}
        >
          <Switch
            checked={settings.legacyLayoutEnabled === true}
            onCheckedChange={(checked) => void saveSettings({ legacyLayoutEnabled: checked })}
            aria-label={t('general.legacyLayout.aria')}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        title={t('general.behavior.title')}
        description={t('general.behavior.description')}
      >
        <SettingRow
          label={t('general.sendWith.label')}
          description={t('general.sendWith.description')}
        >
          <SegmentedControl
            options={sendOptions}
            value={settings.sendKey}
            onChange={(value) =>
              void saveSettings({ sendKey: value === 'ctrl+enter' ? 'ctrl+enter' : 'enter' })
            }
            ariaLabel={t('general.sendWith.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.showTokenUsage.label')}
          description={t('general.showTokenUsage.description')}
        >
          <Switch
            checked={settings.showTokenUsage}
            onCheckedChange={(checked) => void saveSettings({ showTokenUsage: checked })}
            aria-label={t('general.showTokenUsage.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.thinkingCollapsed.label')}
          description={t('general.thinkingCollapsed.description')}
        >
          <Switch
            checked={settings.thinkingCollapsedByDefault}
            onCheckedChange={(checked) =>
              void saveSettings({ thinkingCollapsedByDefault: checked })
            }
            aria-label={t('general.thinkingCollapsed.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.detailedAgentSteps.label')}
          description={t('general.detailedAgentSteps.description')}
        >
          <Switch
            checked={settings.detailedAgentStepsEnabled === true}
            onCheckedChange={(checked) =>
              void saveSettings({ detailedAgentStepsEnabled: checked })
            }
            aria-label={t('general.detailedAgentSteps.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.agentStepViewer.label')}
          description={t('general.agentStepViewer.description')}
        >
          <Switch
            checked={settings.agentStepViewerEnabled === true}
            onCheckedChange={(checked) =>
              void saveSettings({ agentStepViewerEnabled: checked })
            }
            aria-label={t('general.agentStepViewer.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.agentBubbleMessages.label')}
          description={t('general.agentBubbleMessages.description')}
        >
          <Switch
            checked={settings.agentBubbleMessagesEnabled !== false}
            onCheckedChange={(checked) =>
              void saveSettings({ agentBubbleMessagesEnabled: checked })
            }
            aria-label={t('general.agentBubbleMessages.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.compactContextManager.label')}
          description={t('general.compactContextManager.description')}
        >
          <Switch
            checked={settings.compactContextManager === true}
            onCheckedChange={(checked) => void saveSettings({ compactContextManager: checked })}
            aria-label={t('general.compactContextManager.aria')}
          />
        </SettingRow>

      </SettingsSection>

      <SettingsSection
        title={t('general.appBehavior.title')}
        description={t('general.appBehavior.description')}
      >
        <SettingRow
          label={t('general.reduceMotion.label')}
          description={t('general.reduceMotion.description')}
        >
          <Switch
            checked={settings.reduceMotion}
            onCheckedChange={(checked) => void saveSettings({ reduceMotion: checked })}
            aria-label={t('general.reduceMotion.aria')}
          />
        </SettingRow>

        <SettingRow
          label={t('general.keepInTray.label')}
          description={t('general.keepInTray.description')}
        >
          <Switch
            checked={settings.closeToTray !== false}
            onCheckedChange={(checked) => void saveSettings({ closeToTray: checked })}
            aria-label={t('general.keepInTray.aria')}
          />
        </SettingRow>
      </SettingsSection>
    </div>
  );
}
