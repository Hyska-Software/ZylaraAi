import { describe, expect, it } from 'vitest';

import { AGENT_TEMPLATES } from './agentTemplates';
import { CHANNEL_TEMPLATES, localizedChannelTemplate } from './channelTemplates';

const ROLE_IDS = new Set(AGENT_TEMPLATES.map((template) => template.id));

describe('bundled channel templates', () => {
  it('defines unique teams of known roles with exactly one leader', () => {
    expect(CHANNEL_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    expect(new Set(CHANNEL_TEMPLATES.map((template) => template.id)).size).toBe(
      CHANNEL_TEMPLATES.length,
    );

    for (const template of CHANNEL_TEMPLATES) {
      expect(template.members.length).toBeGreaterThanOrEqual(3);
      expect(template.members.length).toBeLessThanOrEqual(6);
      for (const member of template.members) expect(ROLE_IDS.has(member.role)).toBe(true);

      const leaders = template.members.filter((member) => member.leader);
      expect(leaders).toHaveLength(1);
      expect(template.members).toContain(leaders[0]);
    }
  });

  it('resolves localized name, description and channel name', () => {
    for (const template of CHANNEL_TEMPLATES) {
      const localized = localizedChannelTemplate(template);
      expect(localized.id).toBe(template.id);
      for (const value of [localized.name, localized.description, localized.channelName]) {
        expect(value.length).toBeGreaterThan(0);
        expect(value).not.toContain('channelTemplates.');
      }
      expect(localized.channelName.length).toBeLessThanOrEqual(60);
    }
  });
});
