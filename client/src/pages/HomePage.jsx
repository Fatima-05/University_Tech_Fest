import { Link } from 'react-router-dom';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { StateBadge } from '../components/StateBadge.jsx';
import { formatFee } from '../lib/format.js';

export function HomePage() {
  useDocumentTitle('Home');
  const { data, loading, error, reload } = useApiResource('/home');

  if (loading) {
    return (
      <div className="page-container">
        <h1 className="screen-reader-heading">Home</h1>
        <PageLoader label="Loading the festival…" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="page-container">
        <h1 className="screen-reader-heading">Home</h1>
        <ErrorPanel
          title="Could not load the festival"
          message={error?.message}
          onRetry={reload}
        />
      </div>
    );
  }

  const { festival, totalPublishedEvents, deadlines } = data;

  return (
    <div className="home-page">
      <section className="hero" aria-labelledby="festival-title">
        <div className="hero-orb hero-orb-one" aria-hidden="true" />
        <div className="hero-orb hero-orb-two" aria-hidden="true" />
        <div className="hero-grid-pattern" aria-hidden="true" />

        <div className="hero-content">
          <div className="hero-copy">
            <h1 className="hero-screen-name">Home</h1>
            <p className="hero-eyebrow">Three days of building, competing &amp; learning</p>
            <h2 id="festival-title" className="hero-title">
              {festival.title}
            </h2>
            <p className="hero-dates">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M3 10h18M8 3v4M16 3v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span>{festival.festivalDatesLabel}</span>
            </p>

            <div className="hero-actions">
              <Link to="/events" className="btn btn-accent btn-lg">
                Browse Events
              </Link>
              <Link to="/register" className="btn btn-light-outline btn-lg">
                Register
              </Link>
              <Link to="/signin" className="btn btn-light-outline btn-lg">
                Sign In
              </Link>
            </div>
          </div>

          <dl className="hero-stats" aria-label="Festival at a glance">
            <div className="hero-stat hero-stat-profile">
              <dt>Profile ID</dt>
              <dd>{festival.profileId}</dd>
            </div>
            <div className="hero-stat hero-stat-clock">
              <dt>Current Festival Time</dt>
              <dd>{festival.clockLabel}</dd>
            </div>
            <div className="hero-stat">
              <dt>Total Published Events</dt>
              <dd>{totalPublishedEvents}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="page-container section" aria-labelledby="deadlines-heading">
        <div className="section-head">
          <div>
            <p className="eyebrow">Plan ahead</p>
            <h2 id="deadlines-heading" className="section-title">
              Next registration deadlines
            </h2>
          </div>
          <Link to="/events" className="text-link section-link">
            View all events <span aria-hidden="true">→</span>
          </Link>
        </div>

        {deadlines.length === 0 ? (
          <div className="state-panel">
            <h3>No upcoming registration deadlines</h3>
            <p>
              Every published event has already closed, or no events have been published yet.
            </p>
            <Link to="/events" className="btn btn-primary">
              Browse Events
            </Link>
          </div>
        ) : (
          <ol className="deadline-grid">
            {deadlines.map((event, index) => (
              <li className="deadline-card" key={event.code}>
                <div className="deadline-top">
                  <span className="deadline-index" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <StateBadge state={event.state} />
                </div>

                <div className="deadline-date">
                  <span className="deadline-label">Closing</span>
                  <span className="deadline-time">{event.closingLabel}</span>
                </div>

                <p className="deadline-code">
                  {event.code} <span aria-hidden="true">·</span> {event.format}
                </p>
                <h3 className="deadline-title">
                  <Link to={event.detailsPath}>{event.title}</Link>
                </h3>

                <div className="deadline-footer">
                  <span className="deadline-fee">{formatFee(event.fee)}</span>
                  <Link
                    to={event.detailsPath}
                    className="text-link"
                    aria-label={`View details for ${event.title}`}
                  >
                    View details <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
