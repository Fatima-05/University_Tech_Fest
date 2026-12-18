import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';
import {
  entryStatusLabel,
  invitationStatusLabel,
  statusPillClass,
} from '../lib/registrationLabels.js';

function formatMembersLabel(count) {
  return `${count} accepted ${count === 1 ? 'member' : 'members'}`;
}

export function MyTeamsPage() {
  useDocumentTitle('My Teams');
  const { user, refresh } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedCode = (searchParams.get('event') || '').trim().toUpperCase();

  const teamsResource = useApiResource('/participant/teams');
  const invitationsResource = useApiResource('/participant/invitations');
  const dashboardResource = useApiResource('/participant/dashboard');

  const { reload: reloadTeams } = teamsResource;
  const { reload: reloadInvitations } = invitationsResource;
  const { reload: reloadDashboard } = dashboardResource;

  const [teamName, setTeamName] = useState('');
  const [eventCode, setEventCode] = useState(requestedCode);
  const [inviteEmails, setInviteEmails] = useState({});
  const [transferEmails, setTransferEmails] = useState({});
  const [pendingKey, setPendingKey] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const openCompetitions = useMemo(
    () =>
      (dashboardResource.data?.openEvents ?? []).filter(
        (event) => event.format === 'Competition',
      ),
    [dashboardResource.data],
  );
  const eventCodeIsOpen = openCompetitions.some(
    (competition) => competition.code === eventCode.trim().toUpperCase(),
  );

  useEffect(() => {
    if (requestedCode) setEventCode(requestedCode);
  }, [requestedCode]);

  useEffect(() => {
    const firstError =
      teamsResource.error || invitationsResource.error || dashboardResource.error;
    if (firstError?.status === 401) refresh();
  }, [
    teamsResource.error,
    invitationsResource.error,
    dashboardResource.error,
    refresh,
  ]);

  async function runAction(key, action, successMessage) {
    setActionError('');
    setActionSuccess('');
    setPendingKey(key);
    try {
      const result = await action();
      setActionSuccess(result?.message || successMessage);
      await Promise.all([reloadTeams(), reloadInvitations(), reloadDashboard()]);
      return result;
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return null;
      }
      setActionError(failure?.message || 'The action could not be completed.');
      return null;
    } finally {
      setPendingKey('');
    }
  }

  async function handleFormTeam(event) {
    event.preventDefault();
    const code = eventCode.trim().toUpperCase();
    if (!openCompetitions.some((competition) => competition.code === code)) {
      setActionError('Select a competition that is currently open for team formation.');
      return;
    }
    const result = await runAction(
      'form-team',
      () =>
        apiFetch('/participant/teams', {
          method: 'POST',
          body: { eventCode: code, name: teamName.trim() },
        }),
      'Team formed.',
    );
    if (result) setTeamName('');
  }

  async function handleInvite(event, team) {
    event.preventDefault();
    const email = (inviteEmails[team.id] || '').trim();
    const result = await runAction(
      `invite-${team.id}`,
      () =>
        apiFetch(`/participant/teams/${encodeURIComponent(team.eventCode)}/invitations`, {
          method: 'POST',
          body: { email },
        }),
      'Invitation sent.',
    );
    if (result) {
      setInviteEmails((current) => ({ ...current, [team.id]: '' }));
    }
  }

  async function handleTransfer(event, team) {
    event.preventDefault();
    const email = transferEmails[team.id] || '';
    if (!email) {
      setActionError('Select an accepted member to become the new captain.');
      return;
    }
    await runAction(
      `transfer-${team.id}`,
      () =>
        apiFetch(`/participant/teams/${encodeURIComponent(team.eventCode)}/captain`, {
          method: 'POST',
          body: { email },
        }),
      'Captaincy transferred.',
    );
  }

  async function handleSubmitEntry(team) {
    await runAction(
      `submit-${team.id}`,
      () =>
        apiFetch(`/participant/events/${encodeURIComponent(team.eventCode)}/entries`, {
          method: 'POST',
          body: {},
        }),
      'Team entry submitted.',
    );
  }

  async function handleLeave(team) {
    await runAction(
      `leave-${team.id}`,
      () =>
        apiFetch(`/participant/teams/${encodeURIComponent(team.eventCode)}/leave`, {
          method: 'POST',
          body: {},
        }),
      'You left the team.',
    );
  }

  async function handleInvitation(invitation, action) {
    const key = `${action}-${invitation.id}`;
    await runAction(
      key,
      () =>
        apiFetch(`/participant/invitations/${encodeURIComponent(invitation.id)}/${action}`, {
          method: 'POST',
          body: {},
        }),
      action === 'accept'
        ? 'Invitation accepted.'
        : action === 'decline'
          ? 'Invitation declined.'
          : 'Invitation revoked.',
    );
  }

  const loading =
    teamsResource.loading || invitationsResource.loading || dashboardResource.loading;
  const error = teamsResource.error || invitationsResource.error || dashboardResource.error;
  const reloadAll = () => {
    reloadTeams();
    reloadInvitations();
    reloadDashboard();
  };

  return (
    <div className="page-container">
      <Link to="/participant" className="back-link">
        <span aria-hidden="true">&larr;</span> Back to Participant Dashboard
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Competitions and invitations</p>
        <h1 className="page-title">My Teams</h1>
        <p className="page-lead">
          Form a named team for an open competition, invite registered participants by email, and
          let each invitee accept or decline. Accepted teams of 3&ndash;5 members can submit their
          team entry through the team captain.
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

      {loading && !teamsResource.data ? (
        <PageLoader label="Loading your teams and invitations..." />
      ) : error ? (
        <ErrorPanel
          title="Could not load your teams"
          message={error.message}
          onRetry={reloadAll}
        />
      ) : (
        <>
          <section className="panel details-panel team-form-panel" aria-labelledby="form-team-heading">
            <div className="panel-head">
              <div>
                <p className="eyebrow">New team</p>
                <h2 id="form-team-heading" className="panel-title">
                  Form a Team
                </h2>
              </div>
              <span className="count-pill">
                {openCompetitions.length} open {openCompetitions.length === 1 ? 'competition' : 'competitions'}
              </span>
            </div>

            {openCompetitions.length === 0 ? (
              <p className="panel-copy">
                No published competition has registration open at the current festival time. Team
                formation is available only while a competition is open.
              </p>
            ) : (
              <form className="team-inline-form" onSubmit={handleFormTeam}>
                <div className="field">
                  <label htmlFor="team-event-code">Open competition code</label>
                  <select
                    id="team-event-code"
                    value={eventCode}
                    onChange={(event) => setEventCode(event.target.value)}
                    required
                  >
                    <option value="">Select a competition</option>
                    {openCompetitions.map((competition) => (
                      <option key={competition.code} value={competition.code}>
                        {competition.code} &middot; {competition.title}
                      </option>
                    ))}
                  </select>
                  {eventCode && !eventCodeIsOpen ? (
                    <p className="field-hint">
                      {eventCode} is not open for team formation right now.
                    </p>
                  ) : null}
                </div>
                <div className="field">
                  <label htmlFor="team-name">Team name</label>
                  <input
                    id="team-name"
                    type="text"
                    value={teamName}
                    onChange={(event) => setTeamName(event.target.value)}
                    placeholder="Choose a team name"
                    maxLength={80}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={Boolean(pendingKey) || !eventCodeIsOpen}
                >
                  {pendingKey === 'form-team' ? 'Forming team...' : 'Form Team'}
                </button>
              </form>
            )}
          </section>

          <section className="section" aria-labelledby="my-teams-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">By competition code</p>
                <h2 id="my-teams-heading" className="section-title">
                  My Teams
                </h2>
              </div>
              <span className="count-pill">
                {teamsResource.data?.totalItems ?? 0}{' '}
                {(teamsResource.data?.totalItems ?? 0) === 1 ? 'team' : 'teams'}
              </span>
            </div>

            {(teamsResource.data?.teams ?? []).length === 0 ? (
              <div className="state-panel">
                <h3>You are not on a team yet</h3>
                <p>
                  Choose an open competition above to form a named team. The captain can then
                  invite registered participants by email.
                </p>
              </div>
            ) : (
              <ul className="managed-list">
                {teamsResource.data.teams.map((team) => {
                  const isCaptain = team.captainId === user?.id;
                  const otherMembers = team.members.filter((member) => member.id !== team.captainId);
                  const canManage = isCaptain && team.registrationOpen && !team.locked;
                  const canSubmit =
                    canManage &&
                    team.memberCount >= 3 &&
                    team.memberCount <= 5 &&
                    !team.entryActive;
                  const captainBlockedFromLeaving = isCaptain && team.memberCount > 1;
                  const rosterSizeOk = team.memberCount >= 3 && team.memberCount <= 5;

                  return (
                    <li className="managed-card team-card" key={team.id}>
                      <div className="managed-card-main">
                        <div className="managed-card-top">
                          <span className="event-code">{team.eventCode}</span>
                          <span className={statusPillClass(team.entryActive ? team.entryStatus : team.entryStatus || 'open')}>
                            {team.entryStatus
                              ? entryStatusLabel(team.entryStatus)
                              : 'Not submitted'}
                          </span>
                          <span className="count-pill">{formatMembersLabel(team.memberCount)}</span>
                          {team.locked ? (
                            <span className="status-pill status-locked">Roster locked</span>
                          ) : (
                            <span className="status-pill status-open">Roster open</span>
                          )}
                        </div>
                        <h3 className="managed-card-title">
                          {team.name}{' '}
                          <Link to={`/events/${team.eventCode}`} className="text-link">
                            {team.eventTitle}
                          </Link>
                        </h3>
                        <dl className="managed-meta team-meta">
                          <div>
                            <dt>Competition Code</dt>
                            <dd>{team.eventCode}</dd>
                          </div>
                          <div>
                            <dt>Captain</dt>
                            <dd>{team.captainName}</dd>
                          </div>
                          <div>
                            <dt>Roster Size</dt>
                            <dd>{team.memberCount} of 5</dd>
                          </div>
                          <div>
                            <dt>Registration Status</dt>
                            <dd>
                              {team.entryStatus
                                ? entryStatusLabel(team.entryStatus)
                                : team.registrationOpen
                                  ? 'Not submitted'
                                  : 'Registration closed'}
                            </dd>
                          </div>
                        </dl>

                        <div className="team-section">
                          <h4 className="team-subheading">Accepted Roster</h4>
                          <ul className="team-roster">
                            {team.members.map((member) => (
                              <li key={member.id}>
                                <span className={member.id === team.captainId ? 'role-badge' : 'count-pill'}>
                                  {member.id === team.captainId ? 'Captain' : 'Member'}
                                </span>
                                <span>
                                  <strong>{member.name}</strong> &middot; {member.email}
                                  {member.division ? ` · Division ${member.division}` : ''}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="team-section">
                          <h4 className="team-subheading">Outstanding Invitations</h4>
                          {team.invitations.length === 0 ? (
                            <p className="field-hint">No outstanding invitations for this team.</p>
                          ) : (
                            <ul className="team-invitations">
                              {team.invitations.map((invitation) => (
                                <li key={invitation.id}>
                                  <span>
                                    <strong>{invitation.recipient.name || invitation.recipient.email}</strong>{' '}
                                    ({invitation.recipient.email}) &middot; sent {invitation.createdAtLabel}
                                  </span>
                                  {isCaptain && team.registrationOpen && !team.locked ? (
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-small"
                                      onClick={() => handleInvitation(invitation, 'revoke')}
                                      disabled={Boolean(pendingKey)}
                                    >
                                      {pendingKey === `revoke-${invitation.id}`
                                        ? 'Revoking...'
                                        : 'Revoke'}
                                    </button>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        {!team.registrationOpen ? (
                          <p className="field-hint team-note">
                            Registration for this competition is closed. Team membership and
                            invitations can no longer change.
                          </p>
                        ) : null}

                        {team.locked ? (
                          <p className="field-hint team-note">
                            The roster and captaincy are locked while this team has an active entry.
                            Withdraw the entry from{' '}
                            <Link to="/entries" className="text-link">
                              My Entries
                            </Link>{' '}
                            to unlock the team.
                          </p>
                        ) : null}

                        {canManage ? (
                          <div className="team-controls">
                            <form className="team-inline-form" onSubmit={(event) => handleInvite(event, team)}>
                              <div className="field">
                                <label htmlFor={`invite-${team.id}`}>Invite a registered participant by email</label>
                                <input
                                  id={`invite-${team.id}`}
                                  type="email"
                                  value={inviteEmails[team.id] || ''}
                                  onChange={(event) =>
                                    setInviteEmails((current) => ({
                                      ...current,
                                      [team.id]: event.target.value,
                                    }))
                                  }
                                  placeholder="participant@example.com"
                                  required
                                />
                              </div>
                              <button
                                type="submit"
                                className="btn btn-outline"
                                disabled={Boolean(pendingKey) || team.memberCount >= 5}
                              >
                                {pendingKey === `invite-${team.id}` ? 'Sending...' : 'Send Invitation'}
                              </button>
                            </form>
                            {team.memberCount >= 5 ? (
                              <p className="field-hint">
                                The team already has the maximum of 5 accepted members.
                              </p>
                            ) : null}

                            {otherMembers.length > 0 ? (
                              <form className="team-inline-form" onSubmit={(event) => handleTransfer(event, team)}>
                                <div className="field">
                                  <label htmlFor={`transfer-${team.id}`}>Transfer captaincy to an accepted member</label>
                                  <select
                                    id={`transfer-${team.id}`}
                                    value={transferEmails[team.id] || ''}
                                    onChange={(event) =>
                                      setTransferEmails((current) => ({
                                        ...current,
                                        [team.id]: event.target.value,
                                      }))
                                    }
                                  >
                                    <option value="">Select a member</option>
                                    {otherMembers.map((member) => (
                                      <option key={member.id} value={member.email}>
                                        {member.name} ({member.email})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <button
                                  type="submit"
                                  className="btn btn-outline"
                                  disabled={Boolean(pendingKey) || !transferEmails[team.id]}
                                >
                                  {pendingKey === `transfer-${team.id}` ? 'Transferring...' : 'Transfer Captaincy'}
                                </button>
                              </form>
                            ) : null}

                            <div className="button-row team-submit-row">
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => handleSubmitEntry(team)}
                                disabled={Boolean(pendingKey) || !canSubmit}
                              >
                                {pendingKey === `submit-${team.id}`
                                  ? 'Submitting...'
                                  : 'Submit Team Entry'}
                              </button>
                              {!rosterSizeOk ? (
                                <span className="field-hint">
                                  A team entry needs between 3 and 5 accepted members including the
                                  captain (currently {team.memberCount}).
                                </span>
                              ) : (
                                <span className="field-hint">
                                  Submits all {team.memberCount} accepted members together. If the
                                  competition is full, the team joins the waiting list and the
                                  roster locks.
                                </span>
                              )}
                            </div>
                          </div>
                        ) : null}

                        {team.registrationOpen && !team.locked ? (
                          <div className="team-leave-row">
                            <button
                              type="button"
                              className="btn btn-outline btn-small"
                              onClick={() => handleLeave(team)}
                              disabled={Boolean(pendingKey) || captainBlockedFromLeaving}
                            >
                              {pendingKey === `leave-${team.id}`
                                ? 'Leaving...'
                                : isCaptain && team.memberCount === 1
                                  ? 'Disband Team'
                                  : 'Leave Team'}
                            </button>
                            {captainBlockedFromLeaving ? (
                              <span className="field-hint">
                                Transfer captaincy to another accepted member before leaving.
                              </span>
                            ) : isCaptain && team.memberCount === 1 ? (
                              <span className="field-hint">
                                As the only accepted member, leaving disbands the team and expires
                                its outstanding invitations.
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="section" aria-labelledby="received-invitations-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Invitations sent to you</p>
                <h2 id="received-invitations-heading" className="section-title">
                  Received Invitations
                </h2>
              </div>
              <span className="count-pill">
                {invitationsResource.data?.counts?.pendingReceived ?? 0} pending
              </span>
            </div>

            {(invitationsResource.data?.received ?? []).length === 0 ? (
              <div className="state-panel">
                <h3>No invitations received</h3>
                <p>When a team captain invites your email, the invitation appears here.</p>
              </div>
            ) : (
              <ul className="managed-list">
                {invitationsResource.data.received.map((invitation) => (
                  <li className="managed-card invitation-card" key={invitation.id}>
                    <div className="managed-card-main">
                      <div className="managed-card-top">
                        <span className="event-code">{invitation.eventCode}</span>
                        <span className={statusPillClass(invitation.status)}>
                          {invitationStatusLabel(invitation.status)}
                        </span>
                      </div>
                      <h3 className="managed-card-title">
                        {invitation.teamName}{' '}
                        <span className="invitation-event">for {invitation.eventTitle}</span>
                      </h3>
                      <dl className="managed-meta invitation-meta">
                        <div>
                          <dt>From (Captain)</dt>
                          <dd>{invitation.sender.name}{invitation.sender.email ? ` · ${invitation.sender.email}` : ''}</dd>
                        </div>
                        <div>
                          <dt>Sent</dt>
                          <dd>{invitation.createdAtLabel}</dd>
                        </div>
                        <div>
                          <dt>Outcome Time</dt>
                          <dd>{invitation.outcomeAtLabel || 'Pending'}</dd>
                        </div>
                      </dl>
                      {invitation.status === 'pending' ? (
                        <div className="button-row invitation-actions">
                          <button
                            type="button"
                            className="btn btn-primary btn-small"
                            onClick={() => handleInvitation(invitation, 'accept')}
                            disabled={Boolean(pendingKey)}
                          >
                            {pendingKey === `accept-${invitation.id}` ? 'Accepting...' : 'Accept Invitation'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-small"
                            onClick={() => handleInvitation(invitation, 'decline')}
                            disabled={Boolean(pendingKey)}
                          >
                            {pendingKey === `decline-${invitation.id}` ? 'Declining...' : 'Decline Invitation'}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="section" aria-labelledby="sent-invitations-heading">
            <div className="section-head">
              <div>
                <p className="eyebrow">Invitations you sent as captain</p>
                <h2 id="sent-invitations-heading" className="section-title">
                  Sent Invitations
                </h2>
              </div>
              <span className="count-pill">
                {invitationsResource.data?.counts?.sent ?? 0} sent
              </span>
            </div>

            {(invitationsResource.data?.sent ?? []).length === 0 ? (
              <div className="state-panel">
                <h3>No invitations sent</h3>
                <p>Form or join a team as captain to invite registered participants by email.</p>
              </div>
            ) : (
              <ul className="managed-list">
                {invitationsResource.data.sent.map((invitation) => (
                  <li className="managed-card invitation-card" key={invitation.id}>
                    <div className="managed-card-main">
                      <div className="managed-card-top">
                        <span className="event-code">{invitation.eventCode}</span>
                        <span className={statusPillClass(invitation.status)}>
                          {invitationStatusLabel(invitation.status)}
                        </span>
                      </div>
                      <h3 className="managed-card-title">
                        {invitation.teamName}{' '}
                        <span className="invitation-event">for {invitation.eventTitle}</span>
                      </h3>
                      <dl className="managed-meta invitation-meta">
                        <div>
                          <dt>Recipient</dt>
                          <dd>{invitation.recipient.name || invitation.recipient.email} · {invitation.recipient.email}</dd>
                        </div>
                        <div>
                          <dt>Sent</dt>
                          <dd>{invitation.createdAtLabel}</dd>
                        </div>
                        <div>
                          <dt>Outcome</dt>
                          <dd>{invitationStatusLabel(invitation.status)}</dd>
                        </div>
                        <div>
                          <dt>Outcome Time</dt>
                          <dd>{invitation.outcomeAtLabel || 'Pending'}</dd>
                        </div>
                      </dl>
                      {invitation.status === 'pending' ? (
                        <div className="button-row invitation-actions">
                          <button
                            type="button"
                            className="btn btn-outline btn-small"
                            onClick={() => handleInvitation(invitation, 'revoke')}
                            disabled={Boolean(pendingKey)}
                          >
                            {pendingKey === `revoke-${invitation.id}` ? 'Revoking...' : 'Revoke Invitation'}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
