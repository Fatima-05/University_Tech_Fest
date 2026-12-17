import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';

export function JudgePage() {
  useDocumentTitle('Judge');
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useApiResource('/judge/identity');

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  const profile = data?.user;

  return (
    <div className="page-container narrow-page">
      <div className="page-heading">
        <p className="eyebrow">Judge access</p>
        <h1 className="page-title">Judge</h1>
        <p className="page-lead">
          Your judge account can sign in and view its own identity. Judge accounts do not have
          organizer or administrator privileges.
        </p>
      </div>

      {loading ? (
        <PageLoader label="Loading your judge identity…" />
      ) : error ? (
        <ErrorPanel
          title="Could not load your judge identity"
          message={error.message}
          onRetry={reload}
        />
      ) : profile ? (
        <section className="panel" aria-labelledby="judge-identity-heading">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Account identity</p>
              <h2 id="judge-identity-heading" className="panel-title">
                {profile.name}
              </h2>
            </div>
            <span className="role-badge role-judge">Judge</span>
          </div>

          <dl className="profile-grid profile-grid-judge">
            <div>
              <dt>Name</dt>
              <dd>{profile.name}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{profile.email}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{profile.role}</dd>
            </div>
          </dl>

          <div className="judge-note">
            <p>
              You can browse the public festival pages, but the Organizer Dashboard, Admin
              Dashboard and participant tools are not available to judge accounts.
            </p>
            <div className="button-row judge-actions">
              <Link to="/" className="btn btn-outline">
                Home
              </Link>
              <Link to="/events" className="btn btn-primary">
                Browse Events
              </Link>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
