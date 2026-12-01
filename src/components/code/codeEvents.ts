/**
 * Local window events shared by the Code surfaces.
 *
 * `CODE_GIT_REFRESH_EVENT` (see `useCodeFileGitStatus`) only refreshes the git
 * status of the open file tabs. This one asks the Code panel for a full
 * refresh (tree, changes and branch), which is what a checkout started from a
 * GitHub tab needs.
 */

export const CODE_WORKSPACE_REFRESH_EVENT = 'zylara:code-workspace-refresh';

export function notifyCodeWorkspaceRefresh(workspaceId: string | null | undefined): void {
  if (typeof window === 'undefined' || !workspaceId) return;
  window.dispatchEvent(new CustomEvent(CODE_WORKSPACE_REFRESH_EVENT, { detail: workspaceId }));
}
