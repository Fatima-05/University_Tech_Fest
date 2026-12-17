import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';

const EMPTY_VALUES = {
  code: '',
  title: '',
  description: '',
  format: 'Workshop',
  capacity: '',
  fee: '',
  openingAt: '',
  closingAt: '',
};

export function OrganizerEventFormPage() {
  useDocumentTitle('Manage Events');
  const { code } = useParams();
  const isEdit = Boolean(code);
  const navigate = useNavigate();
  const { refresh } = useAuth();

  const { data, loading, error, reload } = useApiResource(
    isEdit ? `/organizer/events/${encodeURIComponent(code)}` : '/organizer/dashboard',
  );

  const [values, setValues] = useState(EMPTY_VALUES);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!data?.event) return;
    const event = data.event;
    setValues({
      code: event.code,
      title: event.title,
      description: event.description,
      format: event.format,
      capacity: String(event.capacity),
      fee: String(event.fee),
      openingAt: event.openingLocal,
      closingAt: event.closingLocal,
    });
  }, [data]);

  const loadedEvent = data?.event;
  const lockedAfterOpening = Boolean(
    isEdit && loadedEvent?.published && loadedEvent?.openingPassed,
  );
  const festival = data?.festival;

  function updateField(field) {
    return (event) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [field]: value }));
      setFormError('');
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');

    if (!isEdit && !values.code.trim()) {
      setFormError('Event code is required.');
      return;
    }
    if (!values.title.trim()) {
      setFormError('Title is required.');
      return;
    }
    if (!values.description.trim()) {
      setFormError('Description is required.');
      return;
    }
    if (values.capacity === '' || !Number.isInteger(Number(values.capacity))) {
      setFormError('Capacity must be a whole number from 1 to 30.');
      return;
    }
    if (values.fee === '' || !Number.isInteger(Number(values.fee))) {
      setFormError('Entry fee must be a whole number from PKR 0 to PKR 4,500.');
      return;
    }
    if (!values.openingAt || !values.closingAt) {
      setFormError('Opening and closing times are required.');
      return;
    }

    const fullBody = {
      title: values.title,
      description: values.description,
      format: values.format,
      capacity: Number(values.capacity),
      fee: Number(values.fee),
      openingAt: values.openingAt,
      closingAt: values.closingAt,
    };
    // After a published event opens, the API accepts only title and
    // description. Avoid sending locked fields so an otherwise valid edit is
    // not rejected for including unchanged restricted fields.
    const body = isEdit
      ? lockedAfterOpening
        ? { title: values.title, description: values.description }
        : fullBody
      : { code: values.code.trim(), ...fullBody };

    setSubmitting(true);
    try {
      const result = await apiFetch(
        isEdit ? `/organizer/events/${encodeURIComponent(code)}` : '/organizer/events',
        { method: isEdit ? 'PATCH' : 'POST', body },
      );
      navigate('/organizer/events', {
        replace: true,
        state: { message: result.message || (isEdit ? 'Event updated.' : 'Event created.') },
      });
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      // Rejected edits leave the stored event unchanged and keep the user's
      // entered values in the form so they can correct the reason shown.
      setFormError(failure?.message || 'Unable to save the event. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-container">
      <Link to="/organizer/events" className="back-link">
        <span aria-hidden="true">←</span> Back to Manage Events
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Organizer tools</p>
        <h1 className="page-title">Manage Events</h1>
        <p className="page-lead">
          {isEdit
            ? 'Update this event. Its code is permanent, and after a published event opens only the title and description remain editable.'
            : 'Create a new event. It is saved as a private draft until you publish it from Manage Events.'}
        </p>
      </div>

      {isEdit && loading ? (
        <PageLoader label="Loading event…" />
      ) : isEdit && error ? (
        <ErrorPanel
          title="Could not open this event"
          message={error.message}
          onRetry={reload}
        />
      ) : (
        <section className="form-card" aria-labelledby="event-form-heading">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Event record</p>
              <h2 id="event-form-heading" className="panel-title">
                {isEdit ? 'Edit Event' : 'Create Event'}
              </h2>
            </div>
            {loadedEvent ? <span className="count-pill">Code {loadedEvent.code}</span> : null}
          </div>

          {festival ? (
            <p className="form-context">
              Festival clock: <strong>{festival.clockLabel}</strong>. All event times use
              Pakistan time (PKT), and closing must be strictly before 00:00 on the first
              festival date ({festival.firstDateLabel}).
            </p>
          ) : null}

          {lockedAfterOpening ? (
            <div className="form-notice" role="status">
              This published event has already opened. Only <strong>Title</strong> and{' '}
              <strong>Description</strong> can be changed; all other fields are locked.
            </div>
          ) : null}

          {formError ? (
            <div className="form-error form-error-spaced" role="alert">
              {formError}
            </div>
          ) : null}

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="event-code">Event Code</label>
                <input
                  id="event-code"
                  name="code"
                  type="text"
                  value={values.code}
                  onChange={updateField('code')}
                  readOnly={isEdit}
                  className={isEdit ? 'input-readonly' : undefined}
                  aria-readonly={isEdit ? 'true' : undefined}
                  placeholder="e.g. CMP901"
                  autoComplete="off"
                  required
                />
                <p className="field-hint">
                  {isEdit
                    ? 'Event codes are permanent and cannot be changed.'
                    : 'Use uppercase English letters and digits only. Codes are permanent once saved.'}
                </p>
              </div>

              <div className="field">
                <label htmlFor="event-format">Format</label>
                <select
                  id="event-format"
                  name="format"
                  value={values.format}
                  onChange={updateField('format')}
                  disabled={lockedAfterOpening}
                  required
                >
                  <option value="Workshop">Workshop</option>
                  <option value="Competition">Competition</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="event-title">Title</label>
              <input
                id="event-title"
                name="title"
                type="text"
                value={values.title}
                onChange={updateField('title')}
                placeholder="Event title"
                maxLength={200}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="event-description">Description</label>
              <textarea
                id="event-description"
                name="description"
                rows={5}
                value={values.description}
                onChange={updateField('description')}
                placeholder="Describe what participants will do, learn or build."
                maxLength={5000}
                required
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="event-capacity">Capacity (1–30 entries)</label>
                <input
                  id="event-capacity"
                  name="capacity"
                  type="number"
                  min={1}
                  max={30}
                  step={1}
                  value={values.capacity}
                  onChange={updateField('capacity')}
                  disabled={lockedAfterOpening}
                  placeholder="e.g. 20"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="event-fee">Entry Fee (PKR 0–4,500)</label>
                <input
                  id="event-fee"
                  name="fee"
                  type="number"
                  min={0}
                  max={4500}
                  step={1}
                  value={values.fee}
                  onChange={updateField('fee')}
                  disabled={lockedAfterOpening}
                  placeholder="e.g. 500"
                  required
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="event-opening">Opening Time (PKT)</label>
                <input
                  id="event-opening"
                  name="openingAt"
                  type="datetime-local"
                  value={values.openingAt}
                  onChange={updateField('openingAt')}
                  disabled={lockedAfterOpening}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="event-closing">Closing Time (PKT)</label>
                <input
                  id="event-closing"
                  name="closingAt"
                  type="datetime-local"
                  value={values.closingAt}
                  onChange={updateField('closingAt')}
                  disabled={lockedAfterOpening}
                  required
                />
              </div>
            </div>

            <p className="field-hint">
              Opening must be before closing. Competitions with the same entry fee can have at
              most two overlapping registration windows among published events.
            </p>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
                {submitting
                  ? isEdit
                    ? 'Saving…'
                    : 'Creating…'
                  : isEdit
                    ? 'Save'
                    : 'Create Event'}
              </button>
              <Link to="/organizer/events" className="btn btn-outline btn-lg">
                Cancel
              </Link>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
