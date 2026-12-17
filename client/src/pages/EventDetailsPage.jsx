import { Link, useParams } from 'react-router-dom';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import { StateBadge } from '../components/StateBadge.jsx';
import { entriesLabel, formatFee } from '../lib/format.js';

export function EventDetailsPage() {
  const { code = '' } = useParams();
  const { data, loading, error, reload } = useApiResource(`/events/${encodeURIComponent(code)}`);
  const event = data?.event;
  useDocumentTitle(event ? `Event Details: ${event.title}` : 'Event Details');

  return (
    <div className="page-container details-page">
      <Link to="/events" className="back-link">
        <span aria-hidden="true">←</span> Back to Events
      </Link>

      <div className="page-heading details-heading">
        <p className="eyebrow">Event information</p>
        <h1 className="page-title">Event Details</h1>
      </div>

      {loading ? (
        <PageLoader label="Loading event details…" />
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
