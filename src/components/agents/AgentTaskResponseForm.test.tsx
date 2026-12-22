// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ respondAgentTask: vi.fn() }));
vi.mock('@/lib/api', () => ({ api }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
import { AgentTaskResponseForm } from './AgentTaskResponseForm';

afterEach(cleanup);

describe('task response', () => {
  it('sends the answer to the selected task and clears the form', async () => {
    api.respondAgentTask.mockResolvedValue({});
    render(<AgentTaskResponseForm taskId="task-1" />);
    const input = screen.getByRole('textbox', { name: 'tasks.response' });
    const submit = screen.getByRole('button', { name: 'tasks.sendResponse' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: '  sample.txt  ' } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.respondAgentTask).toHaveBeenCalledWith('task-1', 'sample.txt'));
    await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe(''));
  });

  it('usa poço tonal e ação primária Clesson', () => {
    render(<AgentTaskResponseForm taskId="task-1" />);
    const textbox = screen.getByRole('textbox', { name: 'tasks.response' });
    const well = textbox.closest('div.rounded-xl');
    expect(well?.className).toContain('bg-surface/60');
    expect(well?.className).toContain('ring-1');
    expect(well?.className).toContain('ring-border/60');

    const submit = screen.getByRole('button', { name: 'tasks.sendResponse' });
    expect(submit.className).toContain('ui-btn-primary');
    expect(submit.className).toContain('w-full');
  });
});
