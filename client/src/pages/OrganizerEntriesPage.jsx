import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { entryStatusLabel, statusPillClass } from '../lib/registrationLabels.js';

function rosterText(roster) {
  return (roster ?? [])
    .map((member) => `${member.name} (${member.email || 'no email'}, Division ${member.division ?? '—'})`)
    .join(', ');
}

export function OrganizerEntriesPage() {
  useDocumentTitle('Event Entries');
  const { code = '' } = useParams();
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource(
    `/organizer/events/${encodeURIComponent(code)}/entries`,
  );

  const [reasons, setReasons] = useState({});
  const [pendingId, setPendingId] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  async function handleWithdraw(entry) {
    setActionError('');
    setActionSuccess('');
    const reason = (reasons[entry.id] || '').trim();
    if (!reason) {
      setActionError('A withdrawal reason is required for an event owner withdrawal.');
      return;
    }
    setPendingId(entry.id);
    try {
      const result = await apiFetch(
        `/organizer/events/${encodeURIComponent(code)}/entries/${encodeURIComponent(entry.id)}/withdraw`,
        { method: 'POST', body: { reason } },
      );
      const promotedText =
        result.promoted?.length > 0
          ? ` Promoted: ${result.promoted
              .map((promoted) => `${promoted.teamName || promoted.captain?.name} (${promoted.eventCode})`)
              .join(', ')}.`
          : '';
      setActionSuccess(`${result.message}${promotedText}`);
      setReasons((current) => ({ ...current, [entry.id]: '' }));
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      setActionError(failure?.message || 'Unable to withdraw this entry.');
    } finally {
      setPendingId('');
    }
  }

  const eventState = data?.event?.state;
  const isOpen = eventState === 'Open';

  return (
    <div className="page-container">
      <Link to="/organizer/events" className="back-link">
        <span aria-hidden="true">&larr;</span> Back to Manage Events
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Owner-only registration overview</p>
        <h1 className="page-title">
          Event Entries{data?.event ? `: ${data.event.code}` : ''}
        </h1>
        <p className="page-lead">
          Inspect capacity, occupancy, vacancies and queue size, review every ordered waiting
          claim with each blocking member, and withdraw an active entry with a mandatory reason.
        </p>
      </div>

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

      {loading && !data ? (
        <PageLoader label="Loading event entries..." />
      ) : error ? (
        <ErrorPanel
          title="Could not load event entries"
          message={error.message}
          onRetry={reload}
        />
      ) : data ? (
        <>
          <section className="clock-strip" aria-label="Event and festival clock">
            <div className="clock-strip-main">
              <span className="clock-strip-label">Festival Clock</span>
              <strong className="clock-strip-value">{data.festival.clockLabel}</strong>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">Event</span>
              <span className="clock-strip-text">
                {data.event.title} ({data.event.code})
              </span>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">Format &amp; State</span>
              <span className="clock-strip-text">
                {data.event.format} &middot; {data.event.state}
              </span>
            </div>
          </section>

          <section className="stat-grid stat-grid-four" aria-label="Registration counts">
            <article className="stat-card">
              <p className="stat-label">Capacity</p>
              <p className="stat-value">{data.capacity}</p>
              <p className="stat-hint">Places available in total</p>
            </article>
            <article className="stat-card">
              <p className="stat-label">Occupancy</p>
              <p className="stat-value">{data.occupancy}</p>
              <p className="stat-hint">Confirmed entries occupying places</p>
            </article>
            <article className="stat-card">
              <p className="stat-label">Vacancies</p>
              <p className="stat-value">{data.vacancies}</p>
              <p className="stat-hint">Unfilled places right now</p>
            </article>
            <article className="stat-card">
              <p className="stat-label">Queue Size</p>
              <p className="stat-value">{data.queueSize}</p>
              <p className="stat-hint">Active waiting-list claims</p>
            </article>
          </section>

          <section className="section" aria-labelledby="claims-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Priority order: C, B, A then earlier submission</p>
                <h2 id="claims-heading" className="section-title">
                  Ordered Waiting Claims
                </h2>
              </div>
              <span className="count-pill">
                {data.claims.length} {data.claims.length === 1 ? 'claim' : 'claims'}
              </span>
            </div>

            {data.claims.length === 0 ? (
              <div className="state-panel">
                <h3>No waiting-list claims</h3>
                <p>No participant or team is currently waiting for a place in this event.</p>
              </div>
            ) : (
              <ol className="claims-list">
                {data.claims.map((claim) => (
                  <li className="panel claim-card" key={claim.entryId}>
                    <div className="claim-card-head">
                      <div className="managed-card-top">
                        <span className="event-code">#{claim.position}</span>
                        <span className={claim.eligible ? 'status-pill status-eligible' : 'status-pill status-blocked'}>
                          {claim.eligible ? 'Eligible' : 'Blocked'}
                        </span>
                        <span className="count-pill">Division {claim.division}</span>
                        <span className="count-pill">
                          {claim.type === 'team' ? 'Team entry' : 'Workshop entry'}
                        </span>
                      </div>
                      <h3 className="managed-card-title claim-title">
                        {claim.teamName || claim.captain?.name}
                      </h3>
                    </div>

                    <dl className="managed-meta claim-meta">
                      <div>
                        <dt>Entry ID</dt>
                        <dd>{claim.entryId}</dd>
                      </div>
                      <div>
                        <dt>Captain / Entrant</dt>
                        <dd>
                          {claim.captain?.name} &middot; {claim.captain?.email}
                        </dd>
                      </div>
                      <div>
                        <dt>Submitted</dt>
                        <dd>
                          {claim.submittedAtLabel} (seq {claim.queueSeq})
                        </dd>
                      </div>
                      <div>
                        <dt>Snapshot Division</dt>
                        <dd>{claim.division}</dd>
                      </div>
                    </dl>

                    <p className="field-hint">
                      <strong>Roster:</strong> {rosterText(claim.roster)}
                    </p>

                    <div className="blockers-box">
                      <h4 className="team-subheading">Members Blocking This Claim</h4>
                      {claim.blockers.length === 0 ? (
                        <p className="field-hint">
                          No blockers. This claim is eligible for the next available place.
                        </p>
                      ) : (
                        <ul className="blockers-list">
                          {claim.blockers.map((blocker) => (
                            <li key={`${blocker.userId}-${blocker.reason}`}>
                              <strong>{blocker.name}</strong> ({blocker.email}) &middot;{' '}
                              {blocker.reason === 'allowance'
                                ? `${blocker.confirmedCount} confirmed entries (limit 5)`
                                : 'another active entry in this event'}{' '}
                              &mdash; {blocker.message}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="section" aria-labelledby="all-entries-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Current and historical records</p>
                <h2 id="all-entries-heading" className="section-title">
                  All Entries
                </h2>
              </div>
              <span className="count-pill">{data.entries.length} total</span>
            </div>

            {!isOpen ? (
              <p className="form-notice owner-withdraw-note">
                This event is {eventState}. New withdrawals are only allowed while registration is
                open; confirmations and history remain visible.
              </p>
            ) : null}

            {data.entries.length === 0 ? (
              <div className="state-panel">
                <h3>No entries yet</h3>
                <p>No participant has registered for this event so far.</p>
              </div>
            ) : (
              <ul className="managed-list">
                {data.entries.map((entry) => {
                  const canWithdraw = entry.active && ['confirmed', 'waiting'].includes(entry.status);
                  return (
                    <li className="managed-card" key={entry.id}>
                      <div className="managed-card-main">
                        <div className="managed-card-top">
                          <span className="event-code">{entry.eventCode}</span>
                          <span className={statusPillClass(entry.status)}>
                            {entryStatusLabel(entry.status)}
                          </span>
                          <span className="count-pill">
                            {entry.type === 'team' ? `Team · ${entry.teamName}` : 'Workshop individual'}
                          </span>
                          {entry.queuePosition ? (
                            <span className="count-pill">Queue #{entry.queuePosition}</span>
                          ) : null}
                        </div>
                        <h3 className="managed-card-title">
                          <Link to={`/events/${entry.eventCode}`}>{entry.eventTitle}</Link>
                        </h3>
                        <dl className="managed-meta owner-entry-meta">
                          <div>
                            <dt>Entry ID</dt>
                            <dd>{entry.id}</dd>
                          </div>
                          <div>
                            <dt>Captain / Entrant</dt>
                            <dd>
                              {entry.captain?.name} &middot; {entry.captain?.email}
                            </dd>
                          </div>
                          <div>
                            <dt>Snapshot Division</dt>
                            <dd>{entry.division}</dd>
                          </div>
                          <div>
                            <dt>Submitted</dt>
                            <dd>{entry.submittedAtLabel}</dd>
                          </div>
                          <div>
                            <dt>Confirmed</dt>
                            <dd>{entry.confirmedAtLabel || 'Not yet'}</dd>
                          </div>
                          <div>
                            <dt>Withdrawn</dt>
                            <dd>{entry.withdrawnAtLabel || '—'}</dd>
                          </div>
                          <div>
                            <dt>Expired</dt>
                            <dd>{entry.expiredAtLabel || '—'}</dd>
                          </div>
                          {entry.withdrawalReason ? (
                            <div>
                              <dt>Withdrawal Reason</dt>
                              <dd>{entry.withdrawalReason}</dd>
                            </div>
                          ) : null}
                        </dl>
                        <p className="field-hint">
                          <strong>Roster:</strong> {rosterText(entry.roster)}
                        </p>

                        {canWithdraw && isOpen ? (
                          <div className="withdraw-row owner-withdraw-row">
                            <div className="field">
                              <label htmlFor={`owner-reason-${entry.id}`}>
                                Owner withdrawal reason (required)
                              </label>
                              <input
                                id={`owner-reason-${entry.id}`}
                                type="text"
                                value={reasons[entry.id] || ''}
                                onChange={(changeEvent) => {
                                  const value = changeEvent.target.value;
                                  setReasons((current) => ({ ...current, [entry.id]: value }));
                                }}
                                placeholder="Explain why this entry is being withdrawn"
                                maxLength={500}
                              />
                            </div>
                            <button
                              type="button"
                              className="btn btn-outline btn-small"
                              onClick={() => handleWithdraw(entry)}
                              disabled={Boolean(pendingId)}
                            >
                              {pendingId === entry.id ? 'Withdrawing...' : 'Withdraw Entry'}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
