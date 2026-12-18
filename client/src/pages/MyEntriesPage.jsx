import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { entryStatusLabel, statusPillClass } from '../lib/registrationLabels.js';

function statusClass(status) {
  return statusPillClass(status);
}

function rosterLabel(entry) {
  return (entry.roster ?? []).map((member) => `${member.name} (${member.division})`).join(', ');
}

export function MyEntriesPage() {
  useDocumentTitle('My Entries');
  const { user, refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/participant/entries');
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
    setPendingId(entry.id);
    try {
      const result = await apiFetch(`/participant/entries/${encodeURIComponent(entry.id)}/withdraw`, {
        method: 'POST',
        body: { reason: reasons[entry.id] || '' },
      });
      const promotedNote =
        result.promoted?.length > 0
          ? ` A waiting claim (${result.promoted[0].teamName || result.promoted[0].captain?.name}) was promoted.`
          : '';
      setActionSuccess(`${result.message}${promotedNote}`);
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

  return (
    <div className="page-container">
      <Link to="/participant" className="back-link">
        <span aria-hidden="true">&larr;</span> Back to Participant Dashboard
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Registration history</p>
        <h1 className="page-title">My Entries</h1>
        <p className="page-lead">
          Every workshop and team entry you have submitted, including waiting-list positions,
          withdrawal records and confirmation times. Waiting consumes no allowance.
        </p>
      </div>

      {loading && !data ? (
        <PageLoader label="Loading your entries..." />
      ) : error ? (
        <ErrorPanel title="Could not load your entries" message={error.message} onRetry={reload} />
      ) : data ? (
        <>
          <section className="clock-strip" aria-label="Allowance summary">
            <div className="clock-strip-main">
              <span className="clock-strip-label">Remaining Allowance</span>
              <strong className="clock-strip-value">{data.allowance.remaining} of {data.allowance.max}</strong>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">Confirmed Entries</span>
              <span className="clock-strip-text">{data.allowance.confirmed} confirmed</span>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">All Entries</span>
              <span className="clock-strip-text">{data.totalItems} total records</span>
            </div>
          </section>

          <section className="panel details-panel" aria-labelledby="confirmed-entries-heading">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Counts toward your limit of {data.allowance.max}</p>
                <h2 id="confirmed-entries-heading" className="panel-title">
                  Confirmed Entries
                </h2>
              </div>
              <span className="count-pill">{data.allowance.confirmed} confirmed</span>
            </div>
            {data.allowance.entries?.length ? (
              <ul className="plain-list">
                {data.allowance.entries.map((entry) => (
                  <li key={entry.id}>
                    <Link to={`/events/${entry.eventCode}`} className="text-link">
                      {entry.eventCode} &middot; {entry.eventTitle}
                    </Link>{' '}
                    <span className={statusClass(entry.status)}>{entryStatusLabel(entry.status)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-copy">No confirmed entries yet. Waiting-list entries do not use allowance.</p>
            )}
          </section>

          {actionSuccess ? (
            <div className="form-success" role="status">{actionSuccess}</div>
          ) : null}
          {actionError ? (
            <div className="form-error form-error-spaced" role="alert">{actionError}</div>
          ) : null}

          <section className="section" aria-labelledby="all-entries-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Full history</p>
                <h2 id="all-entries-heading" className="section-title">Entry History</h2>
              </div>
              <span className="count-pill">{data.totalItems} {data.totalItems === 1 ? 'entry' : 'entries'}</span>
            </div>

            {data.entries.length === 0 ? (
              <div className="state-panel">
                <h3>No entries yet</h3>
                <p>Open a workshop or competition whose registration is open to submit your first entry.</p>
                <Link to="/events" className="btn btn-primary">Browse Events</Link>
              </div>
            ) : (
              <ul className="managed-list">
                {data.entries.map((entry) => {
                  const isActive = entry.active && ['confirmed', 'waiting'].includes(entry.status);
                  const isResponsible = entry.captain?.id === user?.id;
                  return (
                    <li className="managed-card" key={entry.id}>
                      <div className="managed-card-main">
                        <div className="managed-card-top">
                          <span className="event-code">{entry.eventCode}</span>
                          <span className={statusClass(entry.status)}>{entryStatusLabel(entry.status)}</span>
                          <span className="count-pill">{entry.format}</span>
                          {entry.type === 'team' ? <span className="count-pill">Team</span> : <span className="count-pill">Individual</span>}
                        </div>
                        <h3 className="managed-card-title">
                          <Link to={`/events/${entry.eventCode}`}>{entry.eventTitle}</Link>
                        </h3>
                        <dl className="managed-meta">
                          {entry.teamName ? (
                            <div><dt>Team</dt><dd>{entry.teamName}</dd></div>
                          ) : null}
                          <div><dt>Captain</dt><dd>{entry.captain?.name}</dd></div>
                          <div><dt>Division at Submission</dt><dd>{entry.division}</dd></div>
                          <div><dt>Submitted</dt><dd>{entry.submittedAtLabel}</dd></div>
                          <div><dt>Confirmed</dt><dd>{entry.confirmedAtLabel || 'Not yet'}</dd></div>
                          {entry.status === 'waiting' && entry.queuePosition ? (
                            <div><dt>Queue Position</dt><dd>#{entry.queuePosition}</dd></div>
                          ) : null}
                          {entry.withdrawnAtLabel ? (
                            <div><dt>Withdrawn</dt><dd>{entry.withdrawnAtLabel}</dd></div>
                          ) : null}
                          {entry.expiredAtLabel ? (
                            <div><dt>Expired</dt><dd>{entry.expiredAtLabel}</dd></div>
                          ) : null}
                          {entry.withdrawalReason ? (
                            <div><dt>Withdrawal Reason</dt><dd>{entry.withdrawalReason}</dd></div>
                          ) : null}
                        </dl>
                        <p className="field-hint">
                          <strong>Roster:</strong> {rosterLabel(entry)}
                        </p>
                        {isActive && !isResponsible ? (
                          <p className="field-hint">
                            Only the {entry.type === 'team' ? 'team captain recorded on this entry' : 'workshop entrant'} can withdraw this entry.
                          </p>
                        ) : null}
                        {isActive && isResponsible ? (
                          <div className="withdraw-row">
                            <div className="field">
                              <label htmlFor={`reason-${entry.id}`}>Withdrawal reason (optional)</label>
                              <input
                                id={`reason-${entry.id}`}
                                type="text"
                                value={reasons[entry.id] || ''}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setReasons((current) => ({ ...current, [entry.id]: value }));
                                }}
                                placeholder="Optional note for your records"
                                maxLength={500}
                              />
                            </div>
                            <button
                              type="button"
                              className="btn btn-outline btn-small"
                              onClick={() => handleWithdraw(entry)}
                              disabled={Boolean(pendingId)}
                            >
                              {pendingId === entry.id ? 'Withdrawing...' : entry.status === 'confirmed' ? 'Withdraw Entry' : 'Withdraw Waiting Entry'}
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
