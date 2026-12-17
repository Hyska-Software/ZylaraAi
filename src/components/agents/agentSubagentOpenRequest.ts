import type { CodeSubagentTab } from '@/lib/store';

export interface AgentSubagentOpenRequest {
  parentConversationId: string;
  target: CodeSubagentTab;
}

const OPEN_REQUEST_EVENT = 'zylara:agent-subagent-open-request';

export function requestOpenAgentSubagent(request: AgentSubagentOpenRequest): void {
  window.dispatchEvent(
    new CustomEvent<AgentSubagentOpenRequest>(OPEN_REQUEST_EVENT, { detail: request }),
  );
}

export function listenForAgentSubagentOpenRequest(
  listener: (request: AgentSubagentOpenRequest) => void,
): () => void {
  const handleRequest = (event: Event) => {
    const request = (event as CustomEvent<AgentSubagentOpenRequest>).detail;
    if (
      !request ||
      typeof request.parentConversationId !== 'string' ||
      !request.target?.conversationId
    ) {
      return;
    }
    listener(request);
  };

  window.addEventListener(OPEN_REQUEST_EVENT, handleRequest);
  return () => window.removeEventListener(OPEN_REQUEST_EVENT, handleRequest);
}
