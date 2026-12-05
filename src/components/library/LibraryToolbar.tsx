import {
  ArrowUpDown,
  ChevronDown,
  LayoutGrid,
  List,
  Upload,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  IconButton,
  SegmentedControl,
} from '@/components/ui';
import { CatalogSearchRow } from '@/components/layout/CatalogPage';
import { LIBRARY_SORTS, librarySortLabel, type LibrarySortId } from './filters';

export type LibraryViewMode = 'grid' | 'list';

interface SortMenuProps {
  sort: LibrarySortId;
  onSortChange: (sort: LibrarySortId) => void;
}

function SortMenu({ sort, onSortChange }: SortMenuProps) {
  const { t } = useTranslation('library');
  const label = librarySortLabel(sort);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="secondary"
          aria-label={t('library:header.sortAria', { label })}
          leftIcon={<ArrowUpDown aria-hidden="true" className="size-3.5" />}
          rightIcon={<ChevronDown aria-hidden="true" className="size-3.5" />}
        >
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('library:header.sortMenu')}</DropdownMenuLabel>
        {LIBRARY_SORTS.map((option) => (
          <DropdownMenuItem
            key={option.id}
            checked={option.id === sort}
            onSelect={() => onSortChange(option.id)}
          >
            {librarySortLabel(option.id)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface LibraryControlsProps {
  query: string;
  onQueryChange: (value: string) => void;
  sort: LibrarySortId;
  onSortChange: (sort: LibrarySortId) => void;
  view: LibraryViewMode;
  onViewChange: (view: LibraryViewMode) => void;
  importing: boolean;
  onUpload: () => void;
}

/**
 * Library tools in the shared catalog search row: search, ordering, grid/list
 * toggle and the primary upload button. The page chrome and title live in the
 * CatalogPage shell now.
 */
export function LibraryControls({
  query,
  onQueryChange,
  sort,
  onSortChange,
  view,
  onViewChange,
  importing,
  onUpload,
}: LibraryControlsProps) {
  const { t } = useTranslation('library');
  const viewOptions = [
    {
      value: 'grid',
      title: t('library:header.grid'),
      label: (
        <span className="inline-flex items-center">
          <LayoutGrid aria-hidden="true" className="size-4" strokeWidth={1.9} />
          <span className="sr-only">{t('library:header.grid')}</span>
        </span>
      ),
    },
    {
      value: 'list',
      title: t('library:header.list'),
      label: (
        <span className="inline-flex items-center">
          <List aria-hidden="true" className="size-4" strokeWidth={1.9} />
          <span className="sr-only">{t('library:header.list')}</span>
        </span>
      ),
    },
  ];

  return (
    <CatalogSearchRow
      value={query}
      onChange={onQueryChange}
      label={t('library:header.searchAria')}
      placeholder={t('library:header.searchPlaceholder')}
      wrap
      trailing={
        <>
          {query ? (
            <IconButton
              label={t('library:header.clearSearch')}
              size="sm"
              onClick={() => onQueryChange('')}
            >
              <X aria-hidden="true" className="size-3.5" />
            </IconButton>
          ) : null}
          <SortMenu sort={sort} onSortChange={onSortChange} />
          <SegmentedControl
            size="sm"
            ariaLabel={t('library:header.viewAria')}
            options={viewOptions}
            value={view}
            onChange={(value) => onViewChange(value === 'list' ? 'list' : 'grid')}
          />
          <Button
            size="sm"
            variant="primary"
            loading={importing}
            leftIcon={<Upload aria-hidden="true" className="size-3.5" />}
            onClick={onUpload}
          >
            {importing ? t('library:header.uploading') : t('library:header.upload')}
          </Button>
        </>
      }
    />
  );
}

export default LibraryControls;
