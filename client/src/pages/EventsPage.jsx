import { useEffect, useRef, useState } from 'react';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { useEventFilters } from '../lib/format.js';
import { EventCard } from '../components/EventCard.jsx';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { CardsSkeleton } from '../components/PageLoader.jsx';

const FORMATS = ['Workshop', 'Competition'];
const STATES = ['Closed', 'Upcoming', 'Open'];
const SORTS = ['default', 'fee_asc', 'fee_desc', 'closing_asc', 'closing_desc'];

function normalizeValue(raw, allowed, fallback) {
  return allowed.includes(raw) ? raw : fallback;
}

function buildPageItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  if (currentPage <= 3) [2, 3, 4].forEach((page) => pages.add(page));
  if (currentPage >= totalPages - 2) {
    [totalPages - 3, totalPages - 2, totalPages - 1].forEach((page) => pages.add(page));
  }

  const sorted = [...pages].filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const items = [];
  let previous = 0;
  for (const page of sorted) {
    if (previous && page - previous > 1) items.push(`gap-${previous}`);
    items.push(page);
    previous = page;
  }
  return items;
}

function Pagination({ page, totalPages, onPageChange }) {
  if (totalPages <= 1) return null;
  const items = buildPageItems(page, totalPages);

  return (
    <nav className="pagination" aria-label="Events pagination">
      <button
        type="button"
        className="page-btn page-btn-nav"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
      >
        <span aria-hidden="true">←</span> Previous
      </button>

      <div className="page-numbers">
        {items.map((item) =>
          typeof item === 'number' ? (
            <button
              key={item}
              type="button"
              className={`page-btn page-number${item === page ? ' is-current' : ''}`}
              onClick={() => onPageChange(item)}
              aria-current={item === page ? 'page' : undefined}
            >
              {item}
            </button>
          ) : (
            <span className="page-gap" key={item} aria-hidden="true">
              …
            </span>
          ),
        )}
      </div>

      <button
        type="button"
        className="page-btn page-btn-nav"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages}
      >
        Next <span aria-hidden="true">→</span>
      </button>
    </nav>
  );
}

export function EventsPage() {
  useDocumentTitle('Events');
  const { searchParams, updateParams } = useEventFilters();
  const resultsTopRef = useRef(null);
  const resultsRef = useRef(null);

  const search = (searchParams.get('search') || '').trim();
  const format = normalizeValue(searchParams.get('format') || '', FORMATS, '');
  const state = normalizeValue(searchParams.get('state') || '', STATES, '');
  const sort = normalizeValue(searchParams.get('sort') || 'default', SORTS, 'default');

  const pageRaw = searchParams.get('page') || '1';
  const pageNumber = /^\d+$/.test(pageRaw) ? Number(pageRaw) : Number.NaN;
  const page = Number.isSafeInteger(pageNumber) && pageNumber >= 1 ? pageNumber : 1;

  const [searchInput, setSearchInput] = useState(search);

  // Keep the input aligned when URL search changes externally (Clear Filters,
  // browser Back/Forward) without disturbing trailing spaces while typing.
  useEffect(() => {
    setSearchInput((current) => (current.trim() === search ? current : search));
  }, [search]);

  // Debounced title search. Any search change resets pagination to page 1.
  useEffect(() => {
    const target = searchInput.trim();
    if (target === search) return undefined;
    const timer = window.setTimeout(() => {
      updateParams({ search: target || null });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, updateParams]);

  const apiQuery = new URLSearchParams();
  if (search) apiQuery.set('search', search);
  if (format) apiQuery.set('format', format);
  if (state) apiQuery.set('state', state);
  if (sort !== 'default') apiQuery.set('sort', sort);
  if (page > 1) apiQuery.set('page', String(page));
  const queryString = apiQuery.toString();
  const apiPath = queryString ? `/events?${queryString}` : '/events';

  const { data, loading, error, reload } = useApiResource(apiPath);

  function clearFilters() {
    setSearchInput('');
    updateParams({ search: null, format: null, state: null, sort: null, page: null });
  }

  function goToPage(nextPage) {
    updateParams({ page: nextPage });
    if (resultsTopRef.current) {
      resultsTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const totalItems = data?.totalItems ?? 0;
  const startItem = totalItems === 0 ? 0 : (page - 1) * (data?.pageSize ?? 6) + 1;
  const endItem = data ? Math.min(page * data.pageSize, totalItems) : 0;

  return (
    <div className="page-container">
      <div className="page-heading">
        <p className="eyebrow">Explore the program</p>
        <h1 className="page-title">Events</h1>
        <p className="page-lead">
          Browse workshops and competitions, compare entry fees and closing times, and find your
          next challenge.
        </p>
      </div>

      <section className="filters-card" aria-label="Search, filter and sort events">
        <div className="filter-grid">
          <div className="field filter-search">
            <label htmlFor="events-search">Search by title</label>
            <input
              id="events-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Try “hackathon” or “lab”"
              autoComplete="off"
            />
          </div>

          <div className="field">
            <label htmlFor="events-format">Format</label>
            <select
              id="events-format"
              value={format}
              onChange={(event) => updateParams({ format: event.target.value || null })}
            >
              <option value="">All formats</option>
              <option value="Workshop">Workshop</option>
              <option value="Competition">Competition</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="events-state">State</label>
            <select
              id="events-state"
              value={state}
              onChange={(event) => updateParams({ state: event.target.value || null })}
            >
              <option value="">All states</option>
              <option value="Closed">Closed</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Open">Open</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="events-sort">Sort by</label>
            <select
              id="events-sort"
              value={sort}
              onChange={(event) => updateParams({ sort: event.target.value || null })}
            >
              <option value="default">Default order</option>
              <option value="fee_asc">Entry Fee: low to high</option>
              <option value="fee_desc">Entry Fee: high to low</option>
              <option value="closing_asc">Closing time: earliest first</option>
              <option value="closing_desc">Closing time: latest first</option>
            </select>
          </div>

          <div className="filter-action">
            <button type="button" className="btn btn-outline" onClick={clearFilters}>
              Clear Filters
            </button>
          </div>
        </div>
      </section>

      <div className="results-head" ref={resultsTopRef}>
        <p className="result-summary" role="status" aria-live="polite">
          {loading ? (
            'Loading events…'
          ) : error ? (
            'Events could not be loaded.'
          ) : (
            <>
              Total matching events: <strong>{totalItems}</strong>
              {totalItems > 0 ? (
                <span className="result-range">
                  {' '}
                  · Showing {startItem}–{endItem}
                </span>
              ) : null}
            </>
          )}
        </p>
      </div>

      <section
        className="events-results"
        aria-label="Event results"
        aria-busy={loading}
        ref={resultsRef}
      >
        {loading ? (
          <>
            <span className="visually-hidden">Loading events…</span>
            <CardsSkeleton count={6} />
          </>
        ) : error ? (
          <ErrorPanel title="Could not load events" message={error.message} onRetry={reload} />
        ) : totalItems === 0 ? (
          <div className="state-panel">
            <span className="state-icon" aria-hidden="true">
              ⌕
            </span>
            <h2>No events found</h2>
            <p>
              No events match your current search and filters. Try a different search or use{' '}
              <strong>Clear Filters</strong> to restore the full catalog.
            </p>
          </div>
        ) : data.items.length === 0 ? (
          <div className="state-panel">
            <h2>No events on this page</h2>
            <p>
              Page {page} is beyond the last page of results. There are {totalItems} matching
              events across {data.totalPages} pages.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => goToPage(1)}>
              Go to page 1
            </button>
          </div>
        ) : (
          <div className="event-grid">
            {data.items.map((event) => (
              <EventCard key={event.code} event={event} />
            ))}
          </div>
        )}
      </section>

      {!loading && !error && data && data.totalPages > 1 ? (
        <Pagination page={page} totalPages={data.totalPages} onPageChange={goToPage} />
      ) : null}
    </div>
  );
}
