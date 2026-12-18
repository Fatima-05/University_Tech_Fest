import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { entriesLabel, formatFee } from '../lib/format.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { StateBadge } from '../components/StateBadge.jsx';

export function ManageEventsPage() {
  useDocumentTitle('Manage Events');
  const location = useLocation();
  const { refresh } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = (searchParams.get('search') || '').trim();
  const [searchInput, setSearchInput] = useState(search);

  const [actionPending, setActionPending] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState(location.state?.message || '');

  // Keep the input aligned when the URL changes externally (Clear Search,
  // browser Back/Forward) without disturbing trailing spaces while typing.
  useEffect(() => {
    setSearchInput((current) => (current.trim() === search ? current : search));
  }, [search]);

  // Debounced search by owned event title or code. The query is stored in the
  // URL so refreshing or sharing the view preserves it.
  useEffect(() => {
    const target = searchInput.trim();
    if (target === search) return undefined;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (target) next.set('search', target);
      else next.delete('search');
      setSearchParams(next, { replace: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, searchParams, setSearchParams]);

  const query = search ? `?search=${encodeURIComponent(search)}` : '';
  const { data, loading, error, reload } = useApiResource(`/organizer/events${query}`);

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  function clearSearch() {
    setSearchInput('');
    const next = new URLSearchParams(searchParams);
    next.delete('search');
    setSearchParams(next, { replace: true });
    setActionError('');
  }

  async function handleTogglePublication(event) {
    const action = event.published ? 'unpublish' : 'publish';
    setActionError('');
    setActionSuccess('');
    setActionPending(event.code);
    try {
      const result = await apiFetch(
        `/organizer/events/${encodeURIComponent(event.code)}/${action}`,
        { method: 'POST' },
      );
      setActionSuccess(result.message || `Event ${event.code} ${action}ed.`);
      reload();
    } catch (actionFailure) {
      if (actionFailure?.status === 401) {
        await refresh();
        return;
      }
      // A rejected action never changes the stored event; leave the current
      // list and counts in place and show the server's reason.
      setActionError(actionFailure?.message || `Unable to ${action} this event.`);
    } finally {
      setActionPending('');
    }
  }

  return (
    <div className="page-container">
      <Link to="/organizer" className="back-link">
        <span aria-hidden="true">←</span> Back to Organizer Dashboard
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Organizer tools</p>
        <h1 className="page-title">Manage Events</h1>
        <p className="page-lead">
          Search the events you own by title or code, edit their details, and publish or
          unpublish them before their opening time.
        </p>
      </div>

      <section className="filters-card" aria-label="Search owned events">
        <div className="manage-toolbar">
          <div className="field manage-search">
            <label htmlFor="managed-events-search">Search owned events by title or code</label>
            <input
              id="managed-events-search"
              type="search"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value);
                setActionError('');
              }}
              placeholder="Try a title or event code"
              autoComplete="off"
            />
          </div>
          <div className="manage-toolbar-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={clearSearch}
              disabled={!search && !searchInput}
            >
              Clear Search
            </button>
            <Link to="/organizer/events/new" className="btn btn-primary">
              Create Event
            </Link>
          </div>
        </div>
      </section>

      {actionSuccess ? (
        <div className="form-success" role="status">
          {actionSuccess}
        </div>
      ) : null}
      {actionError ? (
        <div className="form-error form-error-spaced" role="alert">
          {actionError}
        </div>
      ) : null}

      {loading ? (
        <PageLoader label="Loading your events…" />
      ) : error ? (
        <ErrorPanel
          title="Could not load your events"
          message={error.message}
          onRetry={reload}
        />
      ) : data ? (
        <>
          <section className="clock-strip" aria-label="Festival clock and dates">
            <div className="clock-strip-main">
              <span className="clock-strip-label">Festival Clock</span>
              <strong className="clock-strip-value">{data.festival.clockLabel}</strong>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">Festival Dates</span>
              <span className="clock-strip-text">{data.festival.festivalDatesLabel}</span>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">Owned Events</span>
              <span className="clock-strip-text">{data.counts.total} total</span>
            </div>
          </section>

          <div className="results-head">
            <p className="result-summary" role="status" aria-live="polite">
              {search ? (
                <>
                  Owned events matching <strong>{search}</strong>: <strong>{data.totalItems}</strong>
                </>
              ) : (
                <>
                  Total owned events: <strong>{data.totalItems}</strong>
                </>
              )}
            </p>
            <div className="count-pill-row" aria-label="Owned event counts by state">
              <span className="count-pill">Draft {data.counts.Draft}</span>
              <span className="count-pill">Upcoming {data.counts.Upcoming}</span>
              <span className="count-pill">Open {data.counts.Open}</span>
              <span className="count-pill">Closed {data.counts.Closed}</span>
            </div>
          </div>

          {data.items.length === 0 ? (
            <div className="state-panel">
              <span className="state-icon" aria-hidden="true">
                ⌕
              </span>
              <h2>{search ? 'No owned events match your search' : 'No events yet'}</h2>
              <p>
                {search
                  ? 'No event you own has a title or code containing that text. Clear the search to see all your events.'
                  : 'Create your first event. New events are saved as drafts and stay private until you publish them.'}
              </p>
              {search ? (
                <button type="button" className="btn btn-primary" onClick={clearSearch}>
                  Clear Search
                </button>
              ) : (
                <Link to="/organizer/events/new" className="btn btn-primary">
                  Create Event
                </Link>
              )}
            </div>
          ) : (
            <ul className="managed-list">
              {data.items.map((event) => (
                <li className="managed-card" key={event.code}>
                  <div className="managed-card-main">
                    <div className="managed-card-top">
                      <span className="event-code">{event.code}</span>
                      <StateBadge state={event.state} />
                    </div>
                    <h2 className="managed-card-title">
                      <Link to={event.detailsPath}>{event.title}</Link>
                    </h2>
                    <dl className="managed-meta">
                      <div>
                        <dt>Format</dt>
                        <dd>{event.format}</dd>
                      </div>
                      <div>
                        <dt>Entry Fee</dt>
                        <dd>{formatFee(event.fee)}</dd>
                      </div>
                      <div>
                        <dt>Capacity</dt>
                        <dd>{entriesLabel(event.capacity)}</dd>
                      </div>
                      <div>
                        <dt>Opening</dt>
                        <dd>{event.openingLabel}</dd>
                      </div>
                      <div>
                        <dt>Closing</dt>
                        <dd>{event.closingLabel}</dd>
                      </div>
                    </dl>
                    {event.published && event.openingPassed ? (
                      <p className="field-hint manage-note">
                        This published event has opened. Only its title and description can still
                        be edited, and it cannot be unpublished.
                      </p>
                    ) : null}
                    {!event.published && event.openingPassed ? (
                      <p className="field-hint manage-note">
                        This draft&rsquo;s opening time has passed. Reschedule it to a later window
                        before publishing.
                      </p>
                    ) : null}
                  </div>
                  <div className="managed-card-actions">
                    <Link
                      to={`/organizer/events/${encodeURIComponent(event.code)}/entries`}
                      className="btn btn-outline btn-small"
                    >
                      Entries
                    </Link>
                    <Link
                      to={`/organizer/events/${encodeURIComponent(event.code)}/edit`}
                      className="btn btn-outline btn-small"
                    >
                      Edit
                    </Link>
                    <button
                      type="button"
                      className={
                        event.published
                          ? 'btn btn-outline btn-small'
                          : 'btn btn-primary btn-small'
                      }
                      onClick={() => handleTogglePublication(event)}
                      disabled={Boolean(actionPending)}
                    >
                      {event.published ? 'Unpublish' : 'Publish'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
