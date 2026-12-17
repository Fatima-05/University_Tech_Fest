import { Link } from 'react-router-dom';
import { StateBadge } from './StateBadge.jsx';
import { formatFee } from '../lib/format.js';

export function EventCard({ event, titleTag: TitleTag = 'h2' }) {
  return (
    <article className="event-card">
      <div className="event-card-top">
        <span className="event-code">{event.code}</span>
        <StateBadge state={event.state} />
      </div>
      <TitleTag className="event-card-title">
        <Link to={event.detailsPath}>{event.title}</Link>
      </TitleTag>
      <dl className="event-meta">
        <div>
          <dt>Format</dt>
          <dd>{event.format}</dd>
        </div>
        <div>
          <dt>Entry Fee</dt>
          <dd>{formatFee(event.fee)}</dd>
        </div>
        <div className="event-meta-wide">
          <dt>Closing</dt>
          <dd>{event.closingLabel}</dd>
        </div>
      </dl>
      <div className="event-card-footer">
        <Link
          className="text-link"
          to={event.detailsPath}
          aria-label={`View details for ${event.title}`}
        >
          View details <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  );
}
