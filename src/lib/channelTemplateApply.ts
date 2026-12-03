import { api } from './api';
import { AGENT_TEMPLATES, localizedAgentTemplate, templateCapabilities } from './agentTemplates';
import { localizedChannelTemplate, type ChannelTemplate } from './channelTemplates';
import { t } from './i18n';
import { useAgentStore, useAppStore, useChatStore } from './store';
import type { AgentChannel, AgentInput } from './types';

/** Tasks are how a channel leader delegates work and workers report back. */
const CHANNEL_TASK_TOOLS = [
  'delegate_task',
  'task_list',
  'task_get',
  'task_cancel',
  'accept_task',
  'decline_task',
  'update_task',
  'finish_task',
  'agent_directory',
  'agent_usage',
  'agent_inbox',
  'agent_message',
];

/**
 * Creates a channel from a bundled template: one new persona per role plus the
 * shared channel itself. Existing agents and channels are never modified.
 */
export async function createChannelFromTemplate(template: ChannelTemplate): Promise<AgentChannel> {
  const { channelName } = localizedChannelTemplate(template);
  const { providers, selection } = useAppStore.getState();
  const provider = providers.find((entry) => entry.id === selection.providerId) ?? providers[0];
  if (!provider) throw new Error(t('agents:channelTemplatesDialog.noProvider'));

  const createdIds: string[] = [];
  let leaderAgentId: string | null = null;
  try {
    for (const member of template.members) {
      const role = AGENT_TEMPLATES.find((entry) => entry.id === member.role);
      if (!role) {
        throw new Error(t('agents:channelTemplatesDialog.unknownRole', { role: member.role }));
      }
      const localized = localizedAgentTemplate(role);
      const capabilities = templateCapabilities(role);
      const input: AgentInput = {
        name: localized.name,
        role: localized.role,
        description: localized.description,
        avatar: role.avatar,
        department: localized.department,
        providerId: provider.id,
        modelId: provider.defaultModelId,
        reasoning: null,
        instructions: localized.instructions,
        starters: localized.starters,
        capabilities: {
          ...capabilities,
          tools: [...new Set([...(capabilities.tools ?? []), ...CHANNEL_TASK_TOOLS])],
        },
        memoryEnabled: role.memoryEnabled ?? false,
        workspaceId: null,
        // The leader delegates tasks in the shared thread; keep it writable
        // even when the underlying role profile is normally read-only.
        permissionMode: member.leader ? 'edit' : (localized.permissionMode ?? 'autonomous'),
        template: localized.template ?? null,
      };
      const agent = await useAgentStore.getState().create(input);
      createdIds.push(agent.id);
      if (member.leader) leaderAgentId = agent.id;
    }

    const channel = await api.createAgentChannel({
      name: channelName,
      memberIds: createdIds,
      leaderAgentId,
    });
    await useChatStore.getState().refreshConversations();
    return channel;
  } catch (error) {
    // No backend transaction spans both operations; remove only the personas
    // created by this attempt so a failed template leaves no half team behind.
    for (const id of createdIds) {
      try {
        await useAgentStore.getState().remove(id);
      } catch {
        // Best effort: the original creation error is the one worth showing.
      }
    }
    throw error;
  }
}
