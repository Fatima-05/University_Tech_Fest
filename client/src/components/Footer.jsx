import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div>
          <Link to="/" className="footer-brand">
            University Technology Festival
          </Link>
          <p className="footer-copy">Three days of workshops, competitions and ideas.</p>
        </div>
        <p className="footer-note">
          All festival clock and event times are shown in Pakistan time (PKT, UTC+5).
        </p>
      </div>
    </footer>
  );
}
