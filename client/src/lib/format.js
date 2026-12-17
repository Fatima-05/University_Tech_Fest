import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

const FEE_FORMATTER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function formatFee(fee) {
  const amount = Number(fee);
  if (!Number.isFinite(amount)) return 'PKR 0';
  return `PKR ${FEE_FORMATTER.format(amount)}`;
}

export function entriesLabel(capacity) {
  if (capacity === 1) return '1 entry';
  return `${capacity} entries`;
}

/**
 * Landing route for each signed-in role.
 */
export function roleHome(role) {
  switch (role) {
    case 'participant':
      return '/participant';
    case 'organizer':
      return '/organizer';
    case 'admin':
      return '/admin';
    case 'judge':
      return '/judge';
    default:
      return '/';
  }
}

export function roleHomeLabel(role) {
  switch (role) {
    case 'participant':
      return 'Participant Dashboard';
    case 'organizer':
      return 'Organizer Dashboard';
    case 'admin':
      return 'Admin Dashboard';
    case 'judge':
      return 'Judge';
    default:
      return 'Home';
  }
}

export function isSafeInternalPath(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');
}

/**
 * Update URL query parameters. Any change other than `page` resets to page 1.
 * Empty, default-sort and page-1 values are removed to keep URLs clean.
 */
export function useEventFilters() {
  const [searchParams, setSearchParams] = useSearchParams();

  const updateParams = useCallback(
    (changes) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(changes)) {
        const isDefault =
          value === null ||
          value === undefined ||
          value === '' ||
          (key === 'sort' && value === 'default') ||
          (key === 'page' && String(value) === '1');
        if (isDefault) next.delete(key);
        else next.set(key, String(value));
      }
      if (!Object.prototype.hasOwnProperty.call(changes, 'page')) {
        next.delete('page');
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  return { searchParams, updateParams };
}
