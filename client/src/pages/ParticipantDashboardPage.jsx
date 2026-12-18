import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { EventCard } from '../components/EventCard.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import {
  entryStatusLabel,
  noticeActionLabel,
  statusPillClass,
} from '../lib/registrationLabels.js';

export function ParticipantDashboardPage() {
  useDocumentTitle('Participant Dashboard');
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/participant/dashboard');

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  const pendingInvitations = data?.invitations?.counts?.pendingReceived ?? 0;
  const latestEntries = (data?.entries ?? []).slice(0, 3);
  const latestNotices = data?.notices?.latest ?? [];

  return (
    <div className="page-container">
      <div className="page-heading">
        <p className="eyebrow">Your festival hub</p>
        <h1 className="page-title">Participant Dashboard</h1>
        <p className="page-lead">
          Keep track of your details, remaining entry allowance, teams, invitations and notices,
          and discover events whose registration is open right now.
        </p>
      </div>

      {loading ? (
        <PageLoader label="Loading your dashboard..." />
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

          <section
            className="stat-grid task2-stat-grid"
            aria-label="Your registration summary"
          >
            <article className="stat-card">
              <p className="stat-label">Remaining Allowance</p>
              <p className="stat-value">
                {data.allowance.remaining} / {data.allowance.max}
              </p>
              <p className="stat-hint">
                {data.allowance.confirmed} confirmed {data.allowance.confirmed === 1 ? 'entry' : 'entries'} count toward your limit.
              </p>
              <Link to="/entries" className="text-link stat-card-link">
                View My Entries
              </Link>
            </article>

            <article className="stat-card">
              <p className="stat-label">Entry History</p>
              <p className="stat-value">{data.entries.length}</p>
              <p className="stat-hint">
                Confirmed, waiting, withdrawn and expired entries.
              </p>
              <Link to="/entries" className="text-link stat-card-link">
                Open Entry History
              </Link>
            </article>

            <article className="stat-card">
              <p className="stat-label">My Teams</p>
              <p className="stat-value">{data.teams.length}</p>
              <p className="stat-hint">
                {pendingInvitations} pending {pendingInvitations === 1 ? 'invitation' : 'invitations'} received.
              </p>
              <Link to="/teams" className="text-link stat-card-link">
                View My Teams
              </Link>
            </article>

            <article className="stat-card">
              <p className="stat-label">Unread Notices</p>
              <p className="stat-value">{data.notices.unreadCount}</p>
              <p className="stat-hint">
                {data.notices.totalItems} dated {(data.notices.totalItems === 1 ? 'notice' : 'notices')} in total.
              </p>
              <Link to="/notices" className="text-link stat-card-link">
                Open Notices
              </Link>
            </article>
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

          <section className="section-tight" aria-labelledby="recent-activity-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Current outcomes</p>
                <h2 id="recent-activity-heading" className="section-title">
                  Registration Snapshot
                </h2>
              </div>
            </div>

            <div className="dashboard-grid">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <p className="eyebrow">Most recent submissions</p>
                    <h3 className="panel-title">My Entries</h3>
                  </div>
                  <Link to="/entries" className="btn btn-outline btn-small">
                    View All
                  </Link>
                </div>
                {latestEntries.length === 0 ? (
                  <p className="panel-copy">
                    You have not submitted an entry yet. Open an event to register for a workshop
                    or submit a competition team entry.
                  </p>
                ) : (
                  <ul className="plain-list">
                    {latestEntries.map((entry) => (
                      <li key={entry.id}>
                        <Link to={`/events/${entry.eventCode}`} className="text-link">
                          {entry.eventCode} &middot; {entry.eventTitle}
                        </Link>{' '}
                        <span className={statusPillClass(entry.status)}>
                          {entryStatusLabel(entry.status)}
                        </span>
                        {entry.status === 'waiting' && entry.queuePosition ? (
                          <span className="field-hint"> &middot; Queue #{entry.queuePosition}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="panel">
                <div className="panel-head">
                  <div>
                    <p className="eyebrow">Latest updates</p>
                    <h3 className="panel-title">Recent Notices</h3>
                  </div>
                  <Link to="/notices" className="btn btn-outline btn-small">
                    View All
                  </Link>
                </div>
                {latestNotices.length === 0 ? (
                  <p className="panel-copy">
                    Notices about entry decisions, waiting-list changes, withdrawals and
                    invitations will appear here.
                  </p>
                ) : (
                  <ul className="plain-list">
                    {latestNotices.map((notice) => (
                      <li key={notice.id}>
                        <span className={statusPillClass(notice.action)}>
                          {noticeActionLabel(notice.action)}
                        </span>{' '}
                        <span className="notice-inline-message">{notice.message}</span>{' '}
                        <span className="field-hint">({notice.createdAtLabel})</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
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
