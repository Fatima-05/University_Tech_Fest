import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';

const COUNT_CARDS = [
  { key: 'total', label: 'Total Owned Events', hint: 'Drafts and published events' },
  { key: 'Draft', label: 'Draft', hint: 'Not visible publicly' },
  { key: 'Upcoming', label: 'Upcoming', hint: 'Published, opening later' },
  { key: 'Open', label: 'Open', hint: 'Registration open now' },
  { key: 'Closed', label: 'Closed', hint: 'Registration has closed' },
];

export function OrganizerDashboardPage() {
  useDocumentTitle('Organizer Dashboard');
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/organizer/dashboard');

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  return (
    <div className="page-container">
      <div className="page-heading">
        <p className="eyebrow">Organizer workspace</p>
        <h1 className="page-title">Organizer Dashboard</h1>
        <p className="page-lead">
          See how many events you own in each registration state, then create a new event or
          manage your drafts and published listings.
        </p>
      </div>

      {loading ? (
        <PageLoader label="Loading your organizer dashboard…" />
      ) : error ? (
        <ErrorPanel
          title="Could not load your organizer dashboard"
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
              <span className="clock-strip-label">Festival</span>
              <span className="clock-strip-text">{data.festival.title}</span>
            </div>
          </section>

          <div className="dashboard-actions">
            <Link to="/organizer/events/new" className="btn btn-primary btn-lg">
              Create Event
            </Link>
            <Link to="/organizer/events" className="btn btn-outline btn-lg">
              Manage Events
            </Link>
          </div>

          <section className="section-tight" aria-labelledby="owned-event-counts-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Your events</p>
                <h2 id="owned-event-counts-heading" className="section-title">
                  Owned events by state
                </h2>
              </div>
              <span className="count-pill">{data.counts.total} owned in total</span>
            </div>

            <div className="stat-grid stat-grid-five">
              {COUNT_CARDS.map((card) => (
                <article className="stat-card" key={card.key}>
                  <p className="stat-label">{card.label}</p>
                  <p className="stat-value">{data.counts[card.key]}</p>
                  <p className="stat-hint">{card.hint}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="section-tight" aria-labelledby="organizer-next-steps-heading">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Next steps</p>
                  <h2 id="organizer-next-steps-heading" className="panel-title">
                    Manage your events
                  </h2>
                </div>
                <Link to="/organizer/events" className="btn btn-primary btn-small">
                  Manage Events
                </Link>
              </div>
              <p className="panel-copy">
                New events always start as drafts and only appear publicly after you publish
                them. Use <strong>Manage Events</strong> to search your events by title or code,
                edit drafts, publish or unpublish before opening, and update title or description
                after an event opens. Open <strong>Entries</strong> on any owned event to review
                capacity, occupancy, waiting claims and rosters, or to withdraw an entry with a
                required reason.
              </p>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
