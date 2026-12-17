import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { EventCard } from '../components/EventCard.jsx';
import { PageLoader } from '../components/PageLoader.jsx';

export function ParticipantDashboardPage() {
  useDocumentTitle('Participant Dashboard');
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/participant/dashboard');

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  return (
    <div className="page-container">
      <div className="page-heading">
        <p className="eyebrow">Your festival hub</p>
        <h1 className="page-title">Participant Dashboard</h1>
        <p className="page-lead">
          Keep track of your details and discover events whose registration is open right now.
        </p>
      </div>

      {loading ? (
        <PageLoader label="Loading your dashboard…" />
      ) : error ? (
        <ErrorPanel
          title="Could not load your dashboard"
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
              <span className="clock-strip-label">Profile ID</span>
              <span className="clock-strip-text">{data.festival.profileId}</span>
            </div>
          </section>

          <section className="panel details-panel" aria-labelledby="participant-details-heading">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Personal details</p>
                <h2 id="participant-details-heading" className="panel-title">
                  {data.profile.name}
                </h2>
              </div>
              <Link to="/profile" className="btn btn-outline btn-small">
                Edit Profile
              </Link>
            </div>

            <dl className="profile-grid">
              <div>
                <dt>Name</dt>
                <dd>{data.profile.name}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{data.profile.email}</dd>
              </div>
              <div>
                <dt>University</dt>
                <dd>{data.profile.university}</dd>
              </div>
              <div>
                <dt>Academic Division</dt>
                <dd>{data.profile.academicDivision}</dd>
              </div>
            </dl>
          </section>

          <section className="section" aria-labelledby="open-events-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Registration is open</p>
                <h2 id="open-events-heading" className="section-title">
                  Open Events
                </h2>
              </div>
              <span className="count-pill">
                {data.openEvents.length} open {data.openEvents.length === 1 ? 'event' : 'events'}
              </span>
            </div>

            {data.openEvents.length === 0 ? (
              <div className="state-panel">
                <h3>No open events right now</h3>
                <p>
                  No published event has an open registration window at the current festival
                  time. Check the full catalog for upcoming deadlines.
                </p>
                <Link to="/events" className="btn btn-primary">
                  Browse Events
                </Link>
              </div>
            ) : (
              <div className="event-grid">
                {data.openEvents.map((event) => (
                  <EventCard key={event.code} event={event} titleTag="h3" />
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
