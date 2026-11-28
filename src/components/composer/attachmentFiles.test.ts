import { afterEach, describe, expect, it, vi } from 'vitest';

const dialog = vi.hoisted(() => ({ open: vi.fn() }));

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: dialog.open }));

import { t } from '@/lib/i18n';
import { attachmentFilters, pickAttachmentPaths } from './attachmentFiles';

afterEach(() => {
  vi.clearAllMocks();
});

describe('attachmentFilters', () => {
  it('starts with the all-files filter as the native default', () => {
    expect(attachmentFilters()[0]).toEqual({
      name: t('composer:attachments.filters.all'),
      extensions: ['*'],
    });
  });

  it('keeps the documents and images filters available', () => {
    const filters = attachmentFilters();
    expect(filters).toContainEqual({
      name: t('composer:attachments.filters.documents'),
      extensions: ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'json', 'csv'],
    });
    expect(filters).toContainEqual({
      name: t('composer:attachments.filters.images'),
      extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
    });
  });
});

describe('pickAttachmentPaths', () => {
  it('opens the picker with all files selected by default', async () => {
    dialog.open.mockResolvedValueOnce(['C:/docs/report.pdf']);
    await expect(pickAttachmentPaths()).resolves.toEqual(['C:/docs/report.pdf']);

    expect(dialog.open).toHaveBeenCalledTimes(1);
    const options = dialog.open.mock.calls[0][0];
    expect(options.multiple).toBe(true);
    expect(options.filters[0]).toEqual({
      name: t('composer:attachments.filters.all'),
      extensions: ['*'],
    });
  });

  it('normalizes a single selection to an array', async () => {
    dialog.open.mockResolvedValueOnce('C:/image.png');
    await expect(pickAttachmentPaths()).resolves.toEqual(['C:/image.png']);
  });
});
