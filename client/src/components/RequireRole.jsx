import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { roleHome, roleHomeLabel } from '../lib/format.js';
import { PageLoader } from './PageLoader.jsx';

function AccessDenied({ user }) {
  const destination = roleHome(user?.role);
  return (
    <div className="page-container narrow-page">
      <div className="state-panel access-panel" role="alert">
        <span className="state-icon" aria-hidden="true">
          🔒
        </span>
        <p className="eyebrow">Restricted view</p>
        <h1>Access Denied</h1>
        <p>Your account does not have permission to view this page.</p>
        <div className="button-row">
          <Link to={destination} className="btn btn-primary">
            {destination === '/' ? 'Back to Home' : `Go to ${roleHomeLabel(user?.role)}`}
          </Link>
          <Link to="/events" className="btn btn-outline">
            Browse Events
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Client-side route guard. It prevents restricted pages from rendering while
 * the session is checked; the API enforces the same role rules independently.
 */
export function RequireRole({ roles, children }) {
  const { user, initializing } = useAuth();
  const location = useLocation();

  if (initializing) {
    return (
      <div className="page-container narrow-page">
        <PageLoader label="Checking your session…" />
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/signin"
        replace
        state={{
          from: `${location.pathname}${location.search}`,
          message: 'Please sign in to continue.',
        }}
      />
    );
  }

  if (!roles.includes(user.role)) {
    return <AccessDenied user={user} />;
  }

  return children;
}
