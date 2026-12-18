import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { StateBadge } from '../components/StateBadge.jsx';
import { entriesLabel, formatFee } from '../lib/format.js';
import { entryStatusLabel, statusPillClass } from '../lib/registrationLabels.js';

export function EventDetailsPage() {
  const { code = '' } = useParams();
  const { user, refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource(`/events/${encodeURIComponent(code)}`);
  const [registering, setRegistering] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const event = data?.event;
  useDocumentTitle(event ? `Event Details: ${event.title}` : 'Event Details');

  const isParticipant = user?.role === 'participant';
  const registration = event?.registration;
  const activeEntry = registration?.myEntry ?? null;
  const latestEntry = registration?.myEntries?.[0] ?? null;
  const myTeam = registration?.myTeam ?? null;

  async function handleWorkshopRegister() {
    if (!event) return;
    setActionError('');
    setActionSuccess('');
    setRegistering(true);
    try {
      const result = await apiFetch(
        `/participant/events/${encodeURIComponent(event.code)}/entries`,
        { method: 'POST', body: {} },
      );
      setActionSuccess(result?.message || 'Entry submitted.');
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      setActionError(failure?.message || 'Unable to submit your entry.');
    } finally {
      setRegistering(false);
    }
  }

  return (
    <div className="page-container details-page">
      <Link to="/events" className="back-link">
        <span aria-hidden="true">&larr;</span> Back to Events
      </Link>

      <div className="page-heading details-heading">
        <p className="eyebrow">Event information</p>
        <h1 className="page-title">Event Details</h1>
      </div>

      {loading && !data ? (
        <PageLoader label="Loading event details..." />
      ) : error ? (
        <ErrorPanel
          title={error.status === 404 ? 'Event not found' : 'Event could not be opened'}
          message={error.message}
          onRetry={reload}
        />
      ) : event ? (
        <article className="event-detail-card">
          <header className="event-detail-header">
            <div className="event-detail-title-group">
              <div className="detail-code-row">
                <span className="event-code">{event.code}</span>
                <StateBadge state={event.state} />
              </div>
              <h2 className="event-detail-title">{event.title}</h2>
            </div>
          </header>

          <dl className="detail-grid">
            <div className="detail-item">
              <dt>Event Code</dt>
              <dd>{event.code}</dd>
            </div>
            <div className="detail-item">
              <dt>Title</dt>
              <dd>{event.title}</dd>
            </div>

            <div className="detail-item detail-wide">
              <dt>Description</dt>
              <dd className="detail-description">{event.description}</dd>
            </div>

            <div className="detail-item">
              <dt>Format</dt>
              <dd>{event.format}</dd>
            </div>
            <div className="detail-item">
              <dt>Capacity</dt>
              <dd>{entriesLabel(event.capacity)}</dd>
            </div>

            <div className="detail-item">
              <dt>Entry Fee</dt>
              <dd>{formatFee(event.fee)}</dd>
            </div>
            <div className="detail-item">
              <dt>Organizer</dt>
              <dd>{event.organizerName}</dd>
            </div>

            <div className="detail-item">
              <dt>Opening</dt>
              <dd>{event.openingLabel}</dd>
            </div>
            <div className="detail-item">
              <dt>Closing</dt>
              <dd>{event.closingLabel}</dd>
            </div>

            <div className="detail-item detail-state">
              <dt>Registration State</dt>
              <dd>
                <StateBadge state={event.registrationState} />
              </dd>
            </div>
          </dl>

          {registration ? (
            <section className="registration-panel" aria-labelledby="registration-heading">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Places and waiting list</p>
                  <h3 id="registration-heading" className="panel-title">
                    Registration
                  </h3>
                </div>
                <span
                  className={
                    registration.registrationOpen
                      ? 'status-pill status-open'
                      : 'status-pill status-withdrawn'
                  }
                >
                  {registration.registrationOpen ? 'Registration open' : event.state}
                </span>
              </div>

              <dl className="registration-grid">
                <div>
                  <dt>Capacity</dt>
                  <dd>{registration.capacity}</dd>
                </div>
                <div>
                  <dt>Occupied</dt>
                  <dd>{registration.occupancy}</dd>
                </div>
                <div>
                  <dt>Vacancies</dt>
                  <dd>{registration.vacancies}</dd>
                </div>
                <div>
                  <dt>Waiting List</dt>
                  <dd>{registration.queueSize}</dd>
                </div>
                {isParticipant && registration.allowance ? (
                  <>
                    <div>
                      <dt>Confirmed Entries</dt>
                      <dd>{registration.allowance.confirmed}</dd>
                    </div>
                    <div>
                      <dt>Remaining Allowance</dt>
                      <dd>
                        {registration.allowance.remaining} of {registration.allowance.max}
                      </dd>
                    </div>
                  </>
                ) : null}
              </dl>

              {isParticipant ? (
                <div className="registration-status-box">
                  <h4 className="team-subheading">Your Entry Status</h4>
                  {activeEntry ? (
                    <>
                      <p className="registration-status-line">
                        <span className={statusPillClass(activeEntry.status)}>
                          {entryStatusLabel(activeEntry.status)}
                        </span>{' '}
                        {activeEntry.teamName ? (
                          <span>
                            Team <strong>{activeEntry.teamName}</strong> &middot;{' '}
                          </span>
                        ) : null}
                        <span>
                          Submitted {activeEntry.submittedAtLabel}
                          {activeEntry.status === 'waiting' && registration.myQueuePosition
                            ? ` · Queue position #${registration.myQueuePosition}`
                            : ''}
                          {activeEntry.status === 'confirmed' && activeEntry.confirmedAtLabel
                            ? ` · Confirmed ${activeEntry.confirmedAtLabel}`
                            : ''}
                        </span>
                      </p>
                      <p className="field-hint">
                        <strong>Roster:</strong>{' '}
                        {activeEntry.roster
                          .map((member) => `${member.name} (Division ${member.division ?? '—'})`)
                          .join(', ')}
                      </p>
                    </>
                  ) : latestEntry ? (
                    <p className="registration-status-line">
                      No active entry. Latest record:{' '}
                      <span className={statusPillClass(latestEntry.status)}>
                        {entryStatusLabel(latestEntry.status)}
                      </span>{' '}
                      (submitted {latestEntry.submittedAtLabel}
                      {latestEntry.withdrawalReason ? ` · Reason: ${latestEntry.withdrawalReason}` : ''})
                    </p>
                  ) : (
                    <p className="panel-copy">
                      You do not have an entry for this event yet.
                    </p>
                  )}

                  {event.format === 'Competition' ? (
                    <div className="registration-team-box">
                      <h4 className="team-subheading">Your Team for {event.code}</h4>
                      {myTeam ? (
                        <>
                          <p className="registration-status-line">
                            <strong>{myTeam.name}</strong> &middot; Captain {myTeam.captainName}{' '}
                            &middot; {myTeam.memberCount} accepted{' '}
                            {myTeam.memberCount === 1 ? 'member' : 'members'} &middot;{' '}
                            {myTeam.entryStatus
                              ? entryStatusLabel(myTeam.entryStatus)
                              : 'Not submitted'}{' '}
                            {myTeam.locked ? '(roster locked)' : '(roster open)'}
                          </p>
                          <p className="field-hint">
                            Accepted roster:{' '}
                            {myTeam.members
                              .map((member) => `${member.name}${member.id === myTeam.captainId ? ' (captain)' : ''}`)
                              .join(', ')}
                            {myTeam.invitations.length > 0
                              ? ` · ${myTeam.invitations.length} outstanding ${myTeam.invitations.length === 1 ? 'invitation' : 'invitations'}`
                              : ''}
                          </p>
                        </>
                      ) : (
                        <p className="field-hint">
                          You are not on a team for this competition yet. Only the team captain
                          can submit the team entry once the accepted roster has 3&ndash;5 members.
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}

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

              <div className="registration-actions">
                {isParticipant ? (
                  registration.registrationOpen ? (
                    event.format === 'Workshop' ? (
                      activeEntry ? (
                        <>
                          <Link to="/entries" className="btn btn-primary">
                            Manage Entry in My Entries
                          </Link>
                          <span className="field-hint">
                            Withdrawals are available from My Entries before registration closes.
                          </span>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={handleWorkshopRegister}
                            disabled={registering}
                          >
                            {registering ? 'Submitting...' : 'Register for Workshop'}
                          </button>
                          <span className="field-hint">
                            {registration.vacancies > 0
                              ? 'A vacancy is available now. If you already have 5 confirmed entries, this request will be rejected.'
                              : 'The workshop is full right now. Registering adds you to the waiting list; waiting does not reserve a place or consume allowance.'}
                          </span>
                        </>
                      )
                    ) : (
                      <>
                        <Link
                          to={`/teams?event=${encodeURIComponent(event.code)}`}
                          className="btn btn-primary"
                        >
                          {myTeam ? `Open My Team for ${event.code}` : `Form a Team for ${event.code}`}
                        </Link>
                        <Link to="/entries" className="btn btn-outline">
                          My Entries
                        </Link>
                        <span className="field-hint">
                          Team formation, invitations and captain submission are managed from My
                          Teams using competition code {event.code}.
                        </span>
                      </>
                    )
                  ) : (
                    <>
                      <p className="field-hint registration-closed-note">
                        {event.state === 'Upcoming'
                          ? 'Registration has not opened yet. Return when the festival clock reaches the opening time.'
                          : event.state === 'Draft'
                            ? 'This draft is not open for registration.'
                            : 'Registration for this event has closed. Existing confirmations stand.'}
                      </p>
                      <Link to="/entries" className="btn btn-outline btn-small">
                        View My Entries
                      </Link>
                    </>
                  )
                ) : !user ? (
                  <>
                    <Link
                      to="/signin"
                      state={{ from: `/events/${event.code}` }}
                      className="btn btn-primary"
                    >
                      Sign In as Participant to Register
                    </Link>
                    <Link to="/register" className="btn btn-outline">
                      Register
                    </Link>
                  </>
                ) : (
                  <p className="field-hint registration-closed-note">
                    Registration actions are available to participant accounts. You are signed in
                    as {user.role}.
                  </p>
                )}
              </div>
            </section>
          ) : null}

          {event.state === 'Draft' ? (
            <p className="detail-note">
              This event is an unpublished draft. Only its owner and the administrator can see it.
            </p>
          ) : null}
        </article>
      ) : null}
    </div>
  );
}
