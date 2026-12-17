import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { formatFee } from '../lib/format.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { StateBadge } from '../components/StateBadge.jsx';

const ACCOUNT_ROLES = [
  { key: 'participant', label: 'Participants' },
  { key: 'organizer', label: 'Organizers' },
  { key: 'judge', label: 'Judges' },
  { key: 'admin', label: 'Administrators' },
  { key: 'total', label: 'Total Accounts' },
];

const EVENT_STATES = [
  { key: 'total', label: 'Total Events' },
  { key: 'Draft', label: 'Draft' },
  { key: 'Upcoming', label: 'Upcoming' },
  { key: 'Open', label: 'Open' },
  { key: 'Closed', label: 'Closed' },
];

export function AdminDashboardPage() {
  useDocumentTitle('Admin Dashboard');
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/admin/dashboard');

  const [festivalTitle, setFestivalTitle] = useState('');
  const [firstDate, setFirstDate] = useState('');
  const [festivalError, setFestivalError] = useState('');
  const [festivalSuccess, setFestivalSuccess] = useState('');
  const [savingFestival, setSavingFestival] = useState(false);

  const [clockInput, setClockInput] = useState('');
  const [clockError, setClockError] = useState('');
  const [clockSuccess, setClockSuccess] = useState('');
  const [advancingClock, setAdvancingClock] = useState(false);

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  useEffect(() => {
    if (!data?.festival) return;
    setFestivalTitle(data.festival.title);
    setFirstDate(data.festival.firstDate);
    setClockInput(data.festival.clockLocal);
  }, [data?.festival?.title, data?.festival?.firstDate, data?.festival?.clockLocal]);

  async function handleSaveFestival(event) {
    event.preventDefault();
    setFestivalError('');
    setFestivalSuccess('');
    setClockSuccess('');
    setClockError('');
    if (!festivalTitle.trim()) {
      setFestivalError('Festival title is required.');
      return;
    }

    const locked = Boolean(data.festival.datesLocked);
    const body = locked
      ? { title: festivalTitle }
      : { title: festivalTitle, firstDate };
    setSavingFestival(true);
    try {
      const result = await apiFetch('/admin/festival', { method: 'PATCH', body });
      setFestivalSuccess(result.message || 'Festival settings updated.');
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      setFestivalError(failure?.message || 'Unable to update festival settings.');
    } finally {
      setSavingFestival(false);
    }
  }

  async function handleAdvanceClock(event) {
    event.preventDefault();
    setClockError('');
    setClockSuccess('');
    setFestivalSuccess('');
    setFestivalError('');
    if (!clockInput) {
      setClockError('Choose a new festival clock date and time.');
      return;
    }

    setAdvancingClock(true);
    try {
      const result = await apiFetch('/admin/clock', { method: 'POST', body: { clockAt: clockInput } });
      setClockSuccess(
        `Festival clock advanced to ${result.festival?.clockLabel || clockInput}.`,
      );
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      // Rejected clock changes keep the stored clock and all derived states.
      setClockError(failure?.message || 'Unable to advance the festival clock.');
    } finally {
      setAdvancingClock(false);
    }
  }

  return (
    <div className="page-container">
      <div className="page-heading">
        <p className="eyebrow">Festival administration</p>
        <h1 className="page-title">Admin Dashboard</h1>
        <p className="page-lead">
          Configure the festival, advance the stored festival clock, monitor account and event
          totals, and create organizer or judge accounts.
        </p>
      </div>

      {loading ? (
        <PageLoader label="Loading the admin dashboard…" />
      ) : error ? (
        <ErrorPanel
          title="Could not load the admin dashboard"
          message={error.message}
          onRetry={reload}
        />
      ) : data ? (
        <>
          <section className="clock-strip" aria-label="Stored festival clock and dates">
            <div className="clock-strip-main">
              <span className="clock-strip-label">Stored Festival Clock</span>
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
            <div className="clock-strip-item">
              <span className="clock-strip-label">Dates Lock</span>
              <span className="clock-strip-text">
                {data.festival.datesLocked ? 'Locked' : 'Unlocked'}
              </span>
            </div>
          </section>

          <div className="dashboard-grid">
            <section className="panel" aria-labelledby="festival-settings-heading">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Configuration</p>
                  <h2 id="festival-settings-heading" className="panel-title">
                    Festival Settings
                  </h2>
                </div>
              </div>

              {festivalSuccess ? (
                <div className="form-success" role="status">
                  {festivalSuccess}
                </div>
              ) : null}
              {festivalError ? (
                <div className="form-error form-error-spaced" role="alert">
                  {festivalError}
                </div>
              ) : null}

              <form className="form-stack" onSubmit={handleSaveFestival} noValidate>
                <div className="field">
                  <label htmlFor="admin-festival-title">Festival Title</label>
                  <input
                    id="admin-festival-title"
                    name="title"
                    type="text"
                    value={festivalTitle}
                    onChange={(event) => {
                      setFestivalTitle(event.target.value);
                      setFestivalError('');
                      setFestivalSuccess('');
                    }}
                    maxLength={120}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="admin-first-date">First Festival Date</label>
                  <input
                    id="admin-first-date"
                    name="firstDate"
                    type="date"
                    value={firstDate}
                    onChange={(event) => {
                      setFirstDate(event.target.value);
                      setFestivalError('');
                      setFestivalSuccess('');
                    }}
                    disabled={data.festival.datesLocked}
                    required
                  />
                  <p className="field-hint">
                    {data.festival.datesLocked
                      ? 'Dates are permanently locked after the first event publication. Only the festival title can change.'
                      : 'The festival spans this date and the next two Pakistan calendar days. A date change is rejected if it would invalidate an existing event closing time.'}
                  </p>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingFestival}
                  >
                    {savingFestival ? 'Saving…' : 'Save Festival Settings'}
                  </button>
                </div>
              </form>
            </section>

            <section className="panel" aria-labelledby="advance-clock-heading">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Stored time</p>
                  <h2 id="advance-clock-heading" className="panel-title">
                    Advance Clock
                  </h2>
                </div>
              </div>

              {clockSuccess ? (
                <div className="form-success" role="status">
                  {clockSuccess}
                </div>
              ) : null}
              {clockError ? (
                <div className="form-error form-error-spaced" role="alert">
                  {clockError}
                </div>
              ) : null}

              <form className="form-stack" onSubmit={handleAdvanceClock} noValidate>
                <div className="field">
                  <label htmlFor="admin-clock">New Festival Clock (Pakistan time)</label>
                  <input
                    id="admin-clock"
                    name="clockAt"
                    type="datetime-local"
                    value={clockInput}
                    onChange={(event) => {
                      setClockInput(event.target.value);
                      setClockError('');
                      setClockSuccess('');
                    }}
                    required
                  />
                  <p className="field-hint">
                    Current stored clock: <strong>{data.festival.clockLabel}</strong>. Enter a
                    later minute; a single advance can cross any number of opening and closing
                    boundaries. Backward, unchanged or sub-minute values are rejected.
                  </p>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={advancingClock}
                  >
                    {advancingClock ? 'Advancing…' : 'Advance Clock'}
                  </button>
                </div>
              </form>
            </section>
          </div>

          <section className="section-tight" aria-labelledby="account-totals-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Accounts</p>
                <h2 id="account-totals-heading" className="section-title">
                  Account totals by role
                </h2>
              </div>
              <Link to="/admin/users" className="btn btn-primary btn-small">
                Create User
              </Link>
            </div>

            <div className="stat-grid stat-grid-five">
              {ACCOUNT_ROLES.map((role) => (
                <article className="stat-card" key={role.key}>
                  <p className="stat-label">{role.label}</p>
                  <p className="stat-value">{data.accountTotals[role.key]}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="section-tight" aria-labelledby="event-totals-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Festival-wide</p>
                <h2 id="event-totals-heading" className="section-title">
                  Event totals by state
                </h2>
              </div>
              <Link to="/events" className="text-link">
                View public catalog <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div className="stat-grid stat-grid-five">
              {EVENT_STATES.map((state) => (
                <article className="stat-card" key={state.key}>
                  <p className="stat-label">{state.label}</p>
                  <p className="stat-value">{data.eventTotals[state.key]}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="section-tight" aria-labelledby="drafts-heading">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">Unpublished events</p>
                  <h2 id="drafts-heading" className="panel-title">
                    Drafts
                  </h2>
                </div>
                <span className="count-pill">{data.eventTotals.Draft} drafts</span>
              </div>

              {data.drafts.length === 0 ? (
                <p className="panel-copy">There are no draft events right now.</p>
              ) : (
                <ul className="draft-list">
                  {data.drafts.map((event) => (
                    <li className="draft-row" key={event.code}>
                      <div className="draft-row-main">
                        <div className="managed-card-top">
                          <span className="event-code">{event.code}</span>
                          <StateBadge state={event.state} />
                        </div>
                        <p className="draft-title">
                          <Link to={event.detailsPath}>{event.title}</Link>
                        </p>
                        <p className="field-hint">
                          {event.format} · {formatFee(event.fee)} · Owner: {event.organizerName} ·
                          Closing {event.closingLabel}
                        </p>
                      </div>
                      <Link to={event.detailsPath} className="btn btn-outline btn-small">
                        View Details
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
