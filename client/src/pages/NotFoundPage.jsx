import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export function NotFoundPage() {
  useDocumentTitle('Page Not Found');
  return (
    <div className="page-container narrow-page">
      <div className="state-panel">
        <p className="eyebrow">404</p>
        <h1>Page Not Found</h1>
        <p>The page you are looking for does not exist or may have moved.</p>
        <div className="button-row">
          <Link to="/" className="btn btn-primary">
            Back to Home
          </Link>
          <Link to="/events" className="btn btn-outline">
            Browse Events
          </Link>
        </div>
      </div>
    </div>
  );
}
