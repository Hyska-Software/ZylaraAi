import { t } from './i18n';

/** One member of a channel team, expressed as a bundled agent role. */
export interface ChannelTemplateMember {
  /** Id of an `AGENT_TEMPLATES` entry. */
  role: string;
  /** Exactly one member per template is the channel leader. */
  leader?: boolean;
}

/** A ready-made channel: name, purpose and the team that works in it. */
export interface ChannelTemplate {
  id: string;
  nameKey: string;
  descriptionKey: string;
  channelNameKey: string;
  /** 3–6 roles; the leader must also be a member. */
  members: ChannelTemplateMember[];
}

export interface LocalizedChannelTemplate {
  id: string;
  name: string;
  description: string;
  channelName: string;
}

export const CHANNEL_TEMPLATES: ChannelTemplate[] = [
  {
    id: 'launch',
    nameKey: 'channelTemplates.launch.name',
    descriptionKey: 'channelTemplates.launch.description',
    channelNameKey: 'channelTemplates.launch.channelName',
    members: [
      { role: 'ops', leader: true },
      { role: 'researcher' },
      { role: 'writer' },
      { role: 'reviewer' },
      { role: 'support' },
    ],
  },
  {
    id: 'codeReview',
    nameKey: 'channelTemplates.codeReview.name',
    descriptionKey: 'channelTemplates.codeReview.description',
    channelNameKey: 'channelTemplates.codeReview.channelName',
    members: [
      { role: 'engineer', leader: true },
      { role: 'reviewer' },
      { role: 'analyst' },
    ],
  },
  {
    id: 'supportDesk',
    nameKey: 'channelTemplates.supportDesk.name',
    descriptionKey: 'channelTemplates.supportDesk.description',
    channelNameKey: 'channelTemplates.supportDesk.channelName',
    members: [
      { role: 'support', leader: true },
      { role: 'researcher' },
      { role: 'writer' },
      { role: 'analyst' },
    ],
  },
  {
    id: 'dataBrief',
    nameKey: 'channelTemplates.dataBrief.name',
    descriptionKey: 'channelTemplates.dataBrief.description',
    channelNameKey: 'channelTemplates.dataBrief.channelName',
    members: [
      { role: 'analyst', leader: true },
      { role: 'researcher' },
      { role: 'writer' },
      { role: 'ops' },
    ],
  },
];

/** Literal keys keep every template string visible to the i18n parity gate. */
export function localizedChannelTemplate(template: ChannelTemplate): LocalizedChannelTemplate {
  switch (template.id) {
    case 'launch':
      return {
        id: template.id,
        name: t('agents:channelTemplates.launch.name'),
        description: t('agents:channelTemplates.launch.description'),
        channelName: t('agents:channelTemplates.launch.channelName'),
      };
    case 'codeReview':
      return {
        id: template.id,
        name: t('agents:channelTemplates.codeReview.name'),
        description: t('agents:channelTemplates.codeReview.description'),
        channelName: t('agents:channelTemplates.codeReview.channelName'),
      };
    case 'supportDesk':
      return {
        id: template.id,
        name: t('agents:channelTemplates.supportDesk.name'),
        description: t('agents:channelTemplates.supportDesk.description'),
        channelName: t('agents:channelTemplates.supportDesk.channelName'),
      };
    case 'dataBrief':
    default:
      return {
        id: template.id,
        name: t('agents:channelTemplates.dataBrief.name'),
        description: t('agents:channelTemplates.dataBrief.description'),
        channelName: t('agents:channelTemplates.dataBrief.channelName'),
      };
  }
}
