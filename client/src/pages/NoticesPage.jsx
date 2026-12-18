import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { noticeActionLabel } from '../lib/registrationLabels.js';

export function NoticesPage() {
  useDocumentTitle('Notices');
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/participant/notices');
  const [pendingId, setPendingId] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  async function markRead(noticeId) {
    setActionError('');
    setActionSuccess('');
    setPendingId(noticeId);
    try {
      await apiFetch(`/participant/notices/${encodeURIComponent(noticeId)}/read`, {
        method: 'POST',
        body: {},
      });
      setActionSuccess('Notice marked as read.');
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      setActionError(failure?.message || 'Unable to mark this notice as read.');
    } finally {
      setPendingId('');
    }
  }

  async function markAllRead() {
    setActionError('');
    setActionSuccess('');
    setMarkingAll(true);
    try {
      const result = await apiFetch('/participant/notices/read-all', {
        method: 'POST',
        body: {},
      });
      setActionSuccess(result?.message || 'All notices marked as read.');
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      setActionError(failure?.message || 'Unable to mark all notices as read.');
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="page-container">
      <Link to="/participant" className="back-link">
        <span aria-hidden="true">&larr;</span> Back to Participant Dashboard
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Entry and invitation updates</p>
        <h1 className="page-title">Notices</h1>
        <p className="page-lead">
          Dated notices for each entry decision, waiting-list promotion or expiry, withdrawal and
          invitation outcome. Read status is saved to your account across sessions.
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
        <PageLoader label="Loading your notices..." />
      ) : error ? (
        <ErrorPanel
          title="Could not load your notices"
          message={error.message}
          onRetry={reload}
        />
      ) : data ? (
        <>
          <section className="clock-strip" aria-label="Notice summary">
            <div className="clock-strip-main">
              <span className="clock-strip-label">Unread Notices</span>
              <strong className="clock-strip-value">{data.unreadCount}</strong>
            </div>
            <div className="clock-strip-item">
              <span className="clock-strip-label">All Notices</span>
              <span className="clock-strip-text">{data.totalItems} total</span>
            </div>
            <div className="clock-strip-item notices-action-item">
              <button
                type="button"
                className="btn btn-light-outline btn-small"
                onClick={markAllRead}
                disabled={markingAll || data.unreadCount === 0}
              >
                {markingAll ? 'Marking...' : 'Mark All Read'}
              </button>
            </div>
          </section>

          {data.notices.length === 0 ? (
            <div className="state-panel">
              <h3>No notices yet</h3>
              <p>
                Entry confirmations, waiting-list decisions, withdrawals and invitation outcomes
                will appear here.
              </p>
              <Link to="/events" className="btn btn-primary">
                Browse Events
              </Link>
            </div>
          ) : (
            <ul className="managed-list">
              {data.notices.map((notice) => (
                <li
                  className={`managed-card notice-card${notice.read ? '' : ' is-unread'}`}
                  key={notice.id}
                >
                  <div className="managed-card-main">
                    <div className="managed-card-top">
                      <span className="event-code">{notice.eventCode}</span>
                      <span className="count-pill">{noticeActionLabel(notice.action)}</span>
                      <span className={notice.read ? 'status-pill status-read' : 'status-pill status-unread'}>
                        {notice.read ? 'Read' : 'Unread'}
                      </span>
                    </div>
                    <h2 className="managed-card-title">
                      <Link to={`/events/${notice.eventCode}`}>{notice.eventTitle}</Link>
                    </h2>
                    <p className="notice-message">{notice.message}</p>
                    <dl className="managed-meta notice-meta">
                      <div>
                        <dt>Date</dt>
                        <dd>{notice.createdAtLabel}</dd>
                      </div>
                      <div>
                        <dt>Action</dt>
                        <dd>{noticeActionLabel(notice.action)}</dd>
                      </div>
                      {notice.teamName ? (
                        <div>
                          <dt>Team</dt>
                          <dd>{notice.teamName}</dd>
                        </div>
                      ) : null}
                      {notice.entryId ? (
                        <div>
                          <dt>Entry</dt>
                          <dd>{notice.entryId}</dd>
                        </div>
                      ) : null}
                      {notice.reason ? (
                        <div>
                          <dt>Reason</dt>
                          <dd>{notice.reason}</dd>
                        </div>
                      ) : null}
                      <div>
                        <dt>Read At</dt>
                        <dd>{notice.readAtLabel || 'Not yet'}</dd>
                      </div>
                    </dl>
                    {notice.read ? null : (
                      <div className="button-row invitation-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-small"
                          onClick={() => markRead(notice.id)}
                          disabled={pendingId === notice.id}
                        >
                          {pendingId === notice.id ? 'Marking...' : 'Mark as Read'}
                        </button>
                      </div>
                    )}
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
