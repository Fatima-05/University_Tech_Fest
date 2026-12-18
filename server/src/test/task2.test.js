import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { createApp } from '../app.js';
import { Event } from '../models/Event.js';
import { Entry } from '../models/Entry.js';
import { Team } from '../models/Team.js';
import { Invitation } from '../models/Invitation.js';
import { Notice } from '../models/Notice.js';
import { User } from '../models/User.js';
import { FestivalConfig, FESTIVAL_CONFIG_ID } from '../models/FestivalConfig.js';
import { seedDatabase } from '../seed/seed.js';
import { addMinutes } from '../lib/time.js';
import { compareEventPrecedence } from '../lib/registrationRules.js';

const seedOptions = {
  title: 'University Technology Festival',
  clockInput: '2026-12-20T10:00',
  firstDateInput: '2027-01-03',
  participant: {
    name: 'Demo Participant',
    email: 'participant@example.com',
    password: 'ParticipantPass1!',
    university: 'Example University',
    academicDivision: 'A',
  },
  admin: {
    name: 'Festival Admin',
    email: 'admin@festival.local',
    password: 'AdminPass1!',
  },
  judge: {
    name: 'Festival Judge',
    email: 'judge@festival.local',
    password: 'JudgePass1!',
  },
  organizers: [
    { name: 'Ayesha Khan', email: 'organizer1@festival.local', password: 'OrganizerPass1!' },
    { name: 'Bilal Ahmed', email: 'organizer2@festival.local', password: 'OrganizerPass2!' },
  ],
};

let mongod;
let config;
let app;
let clock;

before(async () => {
  mongod = await MongoMemoryServer.create();
  config = loadConfig({
    nodeEnv: 'test',
    port: 0,
    mongoUri: mongod.getUri('ut_tfestival_task2_test'),
    sessionSecret: 'task2-session-secret-long-enough-for-tests',
    profileId: 'P12',
  });
  await connectDb(config.mongoUri);
  app = createApp(config, { serveClient: false });
});

after(async () => {
  try {
    if (app?.locals?.sessionStore) await app.locals.sessionStore.close();
  } finally {
    await disconnectDb();
    if (mongod) await mongod.stop();
  }
});

beforeEach(async () => {
  await seedDatabase(config, { reset: true, seedOptions });
  clock = new Date(parseTime('2026-12-20T10:00'));
});

function parseTime(local) {
  // Tests use fixed PKT local strings; convert through the model helper.
  const [date, time] = local.split('T');
  const [h, m] = time.split(':').map(Number);
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, m) - 5 * 60 * 60 * 1000);
}

function minusMinutes(base, minutes) {
  return new Date(base.getTime() - minutes * 60 * 1000);
}

function plusMinutes(base, minutes) {
  return new Date(base.getTime() + minutes * 60 * 1000);
}

async function loginAgent(email, password) {
  const agent = request.agent(app);
  const response = await agent.post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200, response.text);
  return { agent, response };
}

async function makeParticipant(name, email, division) {
  const reg = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'ParticipantPass1!',
    university: 'Test University',
    academicDivision: division,
  });
  assert.equal(reg.status, 201, reg.text);
  const login = await loginAgent(email, 'ParticipantPass1!');
  return { ...login, user: reg.body.user };
}

async function ownerId(email = 'organizer1@festival.local') {
  const user = await User.findOne({ email }).lean();
  return user._id;
}

async function makeEvent({
  code,
  format = 'Workshop',
  capacity = 10,
  fee = 0,
  openingAt = minusMinutes(clock, 60),
  closingAt = plusMinutes(clock, 60 * 24 * 5),
  ownerEmail = 'organizer1@festival.local',
}) {
  return Event.create({
    code,
    title: `Test Event ${code}`,
    description: `Description for ${code}`,
    format,
    capacity,
    fee,
    openingAt,
    closingAt,
    owner: await ownerId(ownerEmail),
    published: true,
  });
}

function register(agent, code) {
  return agent.post(`/api/participant/events/${code}/entries`).send({});
}

function formTeam(agent, eventCode, name) {
  return agent.post('/api/participant/teams').send({ eventCode, name });
}

function invite(agent, eventCode, email) {
  return agent.post(`/api/participant/teams/${eventCode}/invitations`).send({ email });
}

function accept(agent, invitationId) {
  return agent.post(`/api/participant/invitations/${invitationId}/accept`).send({});
}

function decline(agent, invitationId) {
  return agent.post(`/api/participant/invitations/${invitationId}/decline`).send({});
}

function revoke(agent, invitationId) {
  return agent.post(`/api/participant/invitations/${invitationId}/revoke`).send({});
}

test('workshop registration, waiting, promotion, repeated withdrawal and current outcomes', async () => {
  await makeEvent({ code: 'WS1', capacity: 1 });
  const p1 = await makeParticipant('P One', 'p1@example.com', 'A');
  const p2 = await makeParticipant('P Two', 'p2@example.com', 'B');

  const first = await register(p1.agent, 'WS1').expect(201);
  assert.equal(first.body.entry.status, 'confirmed');
  assert.equal(first.body.registration.vacancies, 0);
  assert.equal(first.body.registration.allowance.confirmed, 1);
  assert.equal(first.body.registration.allowance.remaining, 4);

  const waiting = await register(p2.agent, 'WS1').expect(201);
  assert.equal(waiting.body.entry.status, 'waiting');
  assert.equal(waiting.body.registration.queueSize, 1);
  assert.equal(waiting.body.registration.myEntryStatus, 'waiting');
  assert.equal(waiting.body.registration.myQueuePosition, 1);
  assert.equal(waiting.body.registration.allowance.confirmed, 0);
  assert.equal(waiting.body.registration.allowance.remaining, 5);

  // Waiting withdrawal does not release a place.
  const waitingWithdraw = await p2.agent
    .post(`/api/participant/entries/${waiting.body.entry.id}/withdraw`)
    .send({ reason: 'changed plans' })
    .expect(200);
  assert.equal(waitingWithdraw.body.releasedPlace, false);
  assert.equal(waitingWithdraw.body.promoted.length, 0);
  let detail = await request(app).get('/api/events/WS1').expect(200);
  assert.equal(detail.body.event.registration.queueSize, 0);
  assert.equal(detail.body.event.registration.vacancies, 0);

  // Re-register while full so the participant may wait even at the allowance.
  const waitingAgain = await register(p2.agent, 'WS1').expect(201);
  assert.equal(waitingAgain.body.entry.status, 'waiting');
  const promotedId = waitingAgain.body.entry.id;
  const originalSubmittedAt = waitingAgain.body.entry.submittedAt;

  // Confirmed withdrawal releases a place and allowance, then settles queue.
  const withdraw = await p1.agent
    .post(`/api/participant/entries/${first.body.entry.id}/withdraw`)
    .send({})
    .expect(200);
  assert.equal(withdraw.body.releasedPlace, true);
  assert.equal(withdraw.body.promoted.length, 1);
  assert.equal(withdraw.body.promoted[0].id, promotedId);
  assert.equal(withdraw.body.promoted[0].submittedAt, originalSubmittedAt);
  assert.equal(withdraw.body.entry.status, 'withdrawn');

  const promotedEntry = await Entry.findById(promotedId).lean();
  assert.equal(promotedEntry.status, 'confirmed');
  assert.equal(promotedEntry.active, true);
  assert.ok(promotedEntry.confirmedAt);
  assert.equal(new Date(promotedEntry.submittedAt).toISOString(), originalSubmittedAt);

  const p1Entries = await p1.agent.get('/api/participant/entries').expect(200);
  assert.equal(p1Entries.body.allowance.confirmed, 0);
  assert.equal(p1Entries.body.allowance.remaining, 5);
  assert.equal(p1Entries.body.entries[0].status, 'withdrawn');
  assert.equal(p1Entries.body.entries[0].captain.id, p1.user.id);
  assert.equal(p1Entries.body.entries[0].roster.length, 1);
  assert.equal(p1Entries.body.entries[0].withdrawalReason, null);

  const p2Entries = await p2.agent.get('/api/participant/entries').expect(200);
  assert.equal(p2Entries.body.allowance.confirmed, 1);
  assert.equal(p2Entries.body.allowance.remaining, 4);
  assert.equal(p2Entries.body.entries.length, 2);

  const p2Notices = await p2.agent.get('/api/participant/notices').expect(200);
  const actions = p2Notices.body.notices.map((notice) => notice.action);
  assert.ok(actions.includes('entry_promoted'));
  assert.ok(actions.includes('entry_waitlisted'));
  assert.equal(actions.filter((action) => action === 'entry_promoted').length, 1);

  // Repeated withdrawal is rejected without generating another notice.
  const noticesBefore = await Notice.countDocuments({});
  await p1.agent
    .post(`/api/participant/entries/${first.body.entry.id}/withdraw`)
    .send({})
    .expect(409);
  assert.equal(await Notice.countDocuments({}), noticesBefore);

  detail = await request(app).get('/api/events/WS1').expect(200);
  assert.equal(detail.body.event.registration.occupancy, 1);
  assert.equal(detail.body.event.registration.vacancies, 0);
  assert.equal(detail.body.event.registration.queueSize, 0);
});

test('five-entry allowance rejects available places, allows waiting, and blocked claims retain position', async () => {
  for (let i = 1; i <= 5; i += 1) {
    await makeEvent({ code: `FIVE${i}`, capacity: 5, closingAt: plusMinutes(clock, 60 * 24 * 10) });
  }
  await makeEvent({ code: 'FULLW', capacity: 1 });
  await makeEvent({ code: 'OPENW', capacity: 2 });

  const p = await makeParticipant('Limit P', 'limit@example.com', 'A');
  const q = await makeParticipant('Filler Q', 'filler@example.com', 'B');
  const r = await makeParticipant('Other R', 'other@example.com', 'B');

  for (let i = 1; i <= 5; i += 1) {
    await register(p.agent, `FIVE${i}`).expect(201);
  }
  let allowance = await p.agent.get('/api/participant/entries').expect(200);
  assert.equal(allowance.body.allowance.confirmed, 5);
  assert.equal(allowance.body.allowance.remaining, 0);

  // A vacancy exists: request must be rejected, not waitlisted.
  const rejected = await register(p.agent, 'OPENW').expect(409);
  assert.match(rejected.body.message, /5 confirmed entries/i);
  assert.equal(await Entry.countDocuments({ eventCode: 'OPENW', 'roster.user': p.user.id }), 0);

  // Full event: waiting is allowed even at the limit.
  await register(q.agent, 'FULLW').expect(201);
  const waiting = await register(p.agent, 'FULLW').expect(201);
  assert.equal(waiting.body.entry.status, 'waiting');
  const waitingId = waiting.body.entry.id;

  // Organizer sees the ordered claim and every member blocking it.
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  let overview = await organizer.agent.get('/api/organizer/events/FULLW/entries').expect(200);
  assert.equal(overview.body.capacity, 1);
  assert.equal(overview.body.occupancy, 1);
  assert.equal(overview.body.vacancies, 0);
  assert.equal(overview.body.queueSize, 1);
  assert.equal(overview.body.claims.length, 1);
  assert.equal(overview.body.claims[0].entryId, waitingId);
  assert.equal(overview.body.claims[0].eligible, false);
  assert.equal(overview.body.claims[0].blockers[0].reason, 'allowance');
  assert.equal(overview.body.claims[0].blockers[0].confirmedCount, 5);
  assert.equal(overview.body.claims[0].blockers[0].name, 'Limit P');

  // A blocked waiter retains position and is skipped when a place opens.
  await q.agent
    .post(`/api/participant/entries/${(await Entry.findOne({ eventCode: 'FULLW', status: 'confirmed' }).lean())._id}/withdraw`)
    .send({})
    .expect(200);
  overview = await organizer.agent.get('/api/organizer/events/FULLW/entries').expect(200);
  assert.equal(overview.body.occupancy, 0);
  assert.equal(overview.body.vacancies, 1);
  assert.equal(overview.body.queueSize, 1);
  assert.equal(overview.body.claims[0].entryId, waitingId);
  assert.equal(overview.body.claims[0].position, 1);
  assert.equal(overview.body.claims[0].eligible, false);

  // Another applicant takes the open place because the claim is blocked.
  const direct = await register(r.agent, 'FULLW').expect(201);
  assert.equal(direct.body.entry.status, 'confirmed');

  // Freeing one of the blocked member's confirmed entries makes the claim
  // eligible, but there is still no vacancy so no promotion happens yet.
  const fiveOne = await Entry.findOne({ eventCode: 'FIVE1', status: 'confirmed' }).lean();
  await p.agent.post(`/api/participant/entries/${fiveOne._id}/withdraw`).send({}).expect(200);
  let pEntry = await Entry.findById(waitingId).lean();
  assert.equal(pEntry.status, 'waiting');

  // Once a place opens again the waiting claim is promoted and consumes the
  // newly freed allowance.
  await r.agent
    .post(`/api/participant/entries/${direct.body.entry.id}/withdraw`)
    .send({})
    .expect(200);
  pEntry = await Entry.findById(waitingId).lean();
  assert.equal(pEntry.status, 'confirmed');
  allowance = await p.agent.get('/api/participant/entries').expect(200);
  assert.equal(allowance.body.allowance.confirmed, 5);
  assert.equal(allowance.body.allowance.remaining, 0);
});

test('waiting-list priority is division C then B then A, earlier submission and same-minute sequence', async () => {
  await makeEvent({ code: 'PRIO', capacity: 1 });
  const filler = await makeParticipant('Filler', 'filler@example.com', 'A');
  await register(filler.agent, 'PRIO').expect(201);

  const a1 = await makeParticipant('A One', 'a1@example.com', 'A');
  const a2 = await makeParticipant('A Two', 'a2@example.com', 'A');
  const b1 = await makeParticipant('B One', 'b1@example.com', 'B');
  const c1 = await makeParticipant('C One', 'c1@example.com', 'C');
  const c2 = await makeParticipant('C Two', 'c2@example.com', 'C');

  await register(a1.agent, 'PRIO').expect(201);
  await register(b1.agent, 'PRIO').expect(201);
  await register(c1.agent, 'PRIO').expect(201);
  await register(c2.agent, 'PRIO').expect(201);

  // A later minute for the second division-A participant so earlier submission
  // is also exercised inside one division.
  await FestivalConfig.updateOne(
    { _id: FESTIVAL_CONFIG_ID },
    { $set: { clockAt: addMinutes(clock, 1) } },
  );
  await register(a2.agent, 'PRIO').expect(201);

  // Restore stored clock to the baseline for subsequent requests.
  await FestivalConfig.updateOne(
    { _id: FESTIVAL_CONFIG_ID },
    { $set: { clockAt: clock } },
  );

  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const overview = await organizer.agent.get('/api/organizer/events/PRIO/entries').expect(200);
  assert.deepEqual(
    overview.body.claims.map((claim) => `${claim.captain.name}:${claim.division}`),
    ['C One:C', 'C Two:C', 'B One:B', 'A One:A', 'A Two:A'],
  );
  assert.deepEqual(
    overview.body.claims.map((claim) => claim.position),
    [1, 2, 3, 4, 5],
  );

  // Promoting in order: C One, then C Two when C One leaves.
  const fillerEntry = await Entry.findOne({ eventCode: 'PRIO', status: 'confirmed' }).lean();
  let result = await filler.agent
    .post(`/api/participant/entries/${fillerEntry._id}/withdraw`)
    .send({})
    .expect(200);
  assert.equal(result.body.promoted.length, 1);
  assert.equal(result.body.promoted[0].captain.name, 'C One');

  result = await c1.agent
    .post(`/api/participant/entries/${result.body.promoted[0].id}/withdraw`)
    .send({})
    .expect(200);
  assert.equal(result.body.promoted[0].captain.name, 'C Two');
});

test('team formation, invitations, expiry on joining, captaincy controls and locked roster', async () => {
  await makeEvent({ code: 'TEAMX', format: 'Competition', capacity: 1 });
  const p1 = await makeParticipant('Cap One', 'p1@example.com', 'A');
  const p2 = await makeParticipant('Mem Two', 'p2@example.com', 'B');
  const p3 = await makeParticipant('Cap Three', 'p3@example.com', 'C');
  const p4 = await makeParticipant('Mem Four', 'p4@example.com', 'A');

  // p2 forms Beta and invites p1; p1 forming Alpha expires that invitation.
  let res = await formTeam(p2.agent, 'TEAMX', 'Beta').expect(201);
  assert.equal(res.body.team.captainId, p2.user.id);
  const betaInvite = await invite(p2.agent, 'TEAMX', 'p1@example.com').expect(201);
  assert.equal(betaInvite.body.invitation.status, 'pending');

  res = await formTeam(p1.agent, 'TEAMX', 'Alpha').expect(201);
  assert.equal(res.body.team.name, 'Alpha');
  const expiredBetaInvite = await Invitation.findById(betaInvite.body.invitation.id).lean();
  assert.equal(expiredBetaInvite.status, 'expired');
  assert.ok(expiredBetaInvite.outcomeAt);
  const p1NoticesAfterForm = await p1.agent.get('/api/participant/notices').expect(200);
  assert.ok(
    p1NoticesAfterForm.body.notices.some(
      (notice) =>
        notice.action === 'invitation_expired' && notice.teamName === 'Beta',
    ),
  );

  // Solo captain may disband Beta, freeing p2 to be invited elsewhere.
  await p2.agent.post('/api/participant/teams/TEAMX/leave').send({}).expect(200);
  assert.equal(await Team.findOne({ name: 'Beta' }), null);

  // Duplicate outstanding invitations and unknown/organizer emails are rejected.
  await invite(p1.agent, 'TEAMX', 'p2@example.com').expect(201);
  await invite(p1.agent, 'TEAMX', 'p2@example.com').expect(409);
  await invite(p1.agent, 'TEAMX', 'nobody@example.com').expect(404);
  await invite(p1.agent, 'TEAMX', 'organizer1@festival.local').expect(404);
  await invite(p1.agent, 'TEAMX', 'p1@example.com').expect(409);

  // p3 forms Gamma and invites p2; p2 now has invitations from Alpha and Gamma.
  res = await formTeam(p3.agent, 'TEAMX', 'Gamma').expect(201);
  const gammaInvite = await invite(p3.agent, 'TEAMX', 'p2@example.com').expect(201);

  // Revoke and re-invite flow for p4, then decline and re-invite, then accept.
  res = await invite(p1.agent, 'TEAMX', 'p4@example.com').expect(201);
  const p4FirstInvite = res.body.invitation.id;
  await revoke(p1.agent, p4FirstInvite).expect(200);
  await revoke(p1.agent, p4FirstInvite).expect(409);
  const p4Notices = await p4.agent.get('/api/participant/notices').expect(200);
  assert.equal(
    p4Notices.body.notices.filter((notice) => notice.action === 'invitation_revoked').length,
    1,
  );
  res = await invite(p1.agent, 'TEAMX', 'p4@example.com').expect(201);
  const p4SecondInvite = res.body.invitation.id;
  await decline(p4.agent, p4SecondInvite).expect(200);
  await decline(p4.agent, p4SecondInvite).expect(409);

  // Non-recipient cannot accept p4's declined invitation (or Gamma's to p2).
  await p1.agent.post(`/api/participant/invitations/${gammaInvite.body.invitation.id}/accept`).send({}).expect(403);

  // Re-invite p4 and have p3 also invite p4 while p4 is not in a team yet.
  res = await invite(p1.agent, 'TEAMX', 'p4@example.com').expect(201);
  const p4ThirdInvite = res.body.invitation.id;
  const gammaP4 = await invite(p3.agent, 'TEAMX', 'p4@example.com').expect(201);

  // p2 accepts Alpha: accepted membership expires p2's other pending Gamma invite.
  const p2Invites = await p2.agent.get('/api/participant/invitations').expect(200);
  const alphaInvite = p2Invites.body.received.find(
    (item) => item.teamName === 'Alpha' && item.status === 'pending',
  );
  assert.ok(alphaInvite);
  assert.equal(alphaInvite.sender.name, 'Cap One');
  assert.equal(alphaInvite.recipient.email, 'p2@example.com');
  res = await accept(p2.agent, alphaInvite.id).expect(200);
  assert.deepEqual(
    res.body.team.members.map((member) => member.name).sort(),
    ['Cap One', 'Mem Two'],
  );
  const expiredGamma = await Invitation.findById(gammaInvite.body.invitation.id).lean();
  assert.equal(expiredGamma.status, 'expired');
  assert.ok(expiredGamma.outcomeAt);
  const capOneNotices = await p1.agent.get('/api/participant/notices').expect(200);
  assert.ok(capOneNotices.body.notices.some((notice) => notice.action === 'invitation_accepted'));
  const p2Notices = await p2.agent.get('/api/participant/notices').expect(200);
  assert.ok(p2Notices.body.notices.some((notice) => notice.action === 'invitation_expired' && notice.teamName === 'Gamma'));

  // Non-captain cannot invite, submit, transfer or withdraw the entry.
  await invite(p2.agent, 'TEAMX', 'p4@example.com').expect(403);
  await p2.agent.post('/api/participant/events/TEAMX/entries').send({}).expect(403);

  // p4 accepts Alpha, which also expires Gamma's invitation to p4.
  await accept(p4.agent, p4ThirdInvite).expect(200);
  const gammaP4After = await Invitation.findById(gammaP4.body.invitation.id).lean();
  assert.equal(gammaP4After.status, 'expired');

  // Captain has not yet submitted; transfer/leave rules while unlocked.
  await p1.agent
    .post('/api/participant/teams/TEAMX/captain')
    .send({ email: 'p2@example.com' })
    .expect(200);
  await p1.agent
    .post('/api/participant/teams/TEAMX/captain')
    .send({ email: 'p1@example.com' })
    .expect(403); // p1 is no longer captain
  await p2.agent
    .post('/api/participant/teams/TEAMX/captain')
    .send({ email: 'p1@example.com' })
    .expect(200);
  await p1.agent.post('/api/participant/teams/TEAMX/leave').send({}).expect(409);
  await p2.agent.post('/api/participant/teams/TEAMX/leave').send({}).expect(200);
  // p2 left, so the roster is p1 and p4 only -> submission must fail.
  await p1.agent.post('/api/participant/events/TEAMX/entries').send({}).expect(400);

  // Re-add p2 and submit the whole roster.
  res = await invite(p1.agent, 'TEAMX', 'p2@example.com').expect(201);
  const finalInviteId = res.body.invitation.id;
  await accept(p2.agent, finalInviteId).expect(200);

  // Leave an extra pending invitation to prove submission expiry closes it.
  // (p3 is captain of Gamma, so use an invitation from Alpha to a new member.)
  const p5 = await makeParticipant('Mem Five', 'p5@example.com', 'A');
  const pendingBeforeSubmit = await invite(p1.agent, 'TEAMX', 'p5@example.com').expect(201);

  const submitted = await p1.agent.post('/api/participant/events/TEAMX/entries').send({}).expect(201);
  assert.equal(submitted.body.entry.status, 'confirmed');
  assert.equal(submitted.body.entry.type, 'team');
  assert.equal(submitted.body.entry.teamName, 'Alpha');
  assert.equal(submitted.body.entry.captain.name, 'Cap One');
  assert.equal(submitted.body.entry.division, 'A');
  assert.equal(submitted.body.entry.roster.length, 3);

  // Waiting or confirmed placement locks roster/captaincy and expires pending invites.
  assert.equal(submitted.body.team.locked, true);
  const pendingAfter = await Invitation.findById(pendingBeforeSubmit.body.invitation.id).lean();
  assert.equal(pendingAfter.status, 'expired');
  const p5Notices = await p5.agent.get('/api/participant/notices').expect(200);
  assert.ok(p5Notices.body.notices.some((notice) => notice.action === 'invitation_expired'));

  await invite(p1.agent, 'TEAMX', 'p5@example.com').expect(409);
  await p1.agent.post('/api/participant/teams/TEAMX/captain').send({ email: 'p4@example.com' }).expect(409);
  await p1.agent.post('/api/participant/teams/TEAMX/leave').send({}).expect(409);
  await p2.agent.post('/api/participant/teams/TEAMX/leave').send({}).expect(409);
  await p1.agent.post('/api/participant/events/TEAMX/entries').send({}).expect(409);

  // Only the recorded captain may withdraw; ordinary members are refused.
  await p4.agent
    .post(`/api/participant/entries/${submitted.body.entry.id}/withdraw`)
    .send({})
    .expect(403);

  // Invitation lists distinguish received/sent and keep outcomes.
  const p1Invites = await p1.agent.get('/api/participant/invitations').expect(200);
  const sentStatuses = p1Invites.body.sent.map((item) => item.status);
  assert.ok(sentStatuses.includes('revoked'));
  assert.ok(sentStatuses.includes('declined'));
  assert.ok(sentStatuses.includes('accepted'));
  assert.ok(sentStatuses.includes('expired'));
  const p4Invites = await p4.agent.get('/api/participant/invitations').expect(200);
  assert.equal(p4Invites.body.received.length, 4);
  assert.equal(p4Invites.body.counts.pendingReceived, 0);
});

test('team entry settlement, waiting team unlock, captain transfer, owner withdrawal and access control', async () => {
  await makeEvent({ code: 'SETTLE', format: 'Competition', capacity: 1 });
  const a1 = await makeParticipant('A1', 'a1@example.com', 'A');
  const a2 = await makeParticipant('A2', 'a2@example.com', 'B');
  const a3 = await makeParticipant('A3', 'a3@example.com', 'C');
  const b1 = await makeParticipant('B1', 'b1@example.com', 'A');
  const b2 = await makeParticipant('B2', 'b2@example.com', 'B');
  const b3 = await makeParticipant('B3', 'b3@example.com', 'C');

  async function buildRoster(captain, members, name) {
    await formTeam(captain.agent, 'SETTLE', name).expect(201);
    for (const member of members) {
      const inv = await invite(captain.agent, 'SETTLE', member.user.email).expect(201);
      await accept(member.agent, inv.body.invitation.id).expect(200);
    }
  }

  await buildRoster(a1, [a2, a3], 'Team One');
  await buildRoster(b1, [b2, b3], 'Team Two');

  const one = await a1.agent.post('/api/participant/events/SETTLE/entries').send({}).expect(201);
  assert.equal(one.body.entry.status, 'confirmed');

  // Second team enters while the event is full: it waits, locks and is grouped.
  const two = await b1.agent.post('/api/participant/events/SETTLE/entries').send({}).expect(201);
  assert.equal(two.body.entry.status, 'waiting');
  assert.equal(two.body.team.locked, true);
  const twoSubmittedAt = two.body.entry.submittedAt;

  // Owner-only overview: other organizer and participant roles are refused.
  const org1 = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const org2 = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  await org2.agent.get('/api/organizer/events/SETTLE/entries').expect(403);
  await a1.agent.get('/api/organizer/events/SETTLE/entries').expect(403);
  const overview = await org1.agent.get('/api/organizer/events/SETTLE/entries').expect(200);
  assert.equal(overview.body.claims.length, 1);
  assert.equal(overview.body.claims[0].teamName, 'Team Two');
  assert.equal(overview.body.claims[0].roster.length, 3);
  assert.equal(overview.body.entries.length, 2);

  // Captain withdraws confirmed entry: releases place, unlocks team, promotes next.
  const withdrawn = await a1.agent
    .post(`/api/participant/entries/${one.body.entry.id}/withdraw`)
    .send({})
    .expect(200);
  assert.equal(withdrawn.body.promoted.length, 1);
  assert.equal(withdrawn.body.promoted[0].teamName, 'Team Two');
  assert.equal(withdrawn.body.promoted[0].id, two.body.entry.id);
  assert.equal(withdrawn.body.promoted[0].submittedAt, twoSubmittedAt);
  assert.equal((await Team.findOne({ name: 'Team One' }).lean()).locked, false);
  assert.equal((await Team.findOne({ name: 'Team Two' }).lean()).locked, true);

  // Owner withdrawal requires a reason and is limited to the event owner.
  await org2.agent
    .post(`/api/organizer/events/SETTLE/entries/${two.body.entry.id}/withdraw`)
    .send({ reason: 'Nope' })
    .expect(403);
  await org1.agent
    .post(`/api/organizer/events/SETTLE/entries/${two.body.entry.id}/withdraw`)
    .send({})
    .expect(400);
  await org1.agent
    .post(`/api/organizer/events/SETTLE/entries/${two.body.entry.id}/withdraw`)
    .send({ reason: '  ' })
    .expect(400);
  const ownerWithdraw = await org1.agent
    .post(`/api/organizer/events/SETTLE/entries/${two.body.entry.id}/withdraw`)
    .send({ reason: 'Schedule conflict' })
    .expect(200);
  assert.equal(ownerWithdraw.body.entry.status, 'withdrawn');
  assert.equal(ownerWithdraw.body.entry.withdrawalReason, 'Schedule conflict');
  assert.equal((await Team.findOne({ name: 'Team Two' }).lean()).locked, false);

  const b1Notices = await b1.agent.get('/api/participant/notices').expect(200);
  const withdrawalNotice = b1Notices.body.notices.find(
    (notice) => notice.action === 'entry_withdrawn',
  );
  assert.ok(withdrawalNotice);
  assert.equal(withdrawalNotice.reason, 'Schedule conflict');
  assert.ok(withdrawalNotice.message.includes('Schedule conflict'));

  // Original roster/captain and confirmation time remain in history.
  const history = await a1.agent.get('/api/participant/entries').expect(200);
  const withdrawnHistory = history.body.entries.find((entry) => entry.id === one.body.entry.id);
  assert.equal(withdrawnHistory.status, 'withdrawn');
  assert.equal(withdrawnHistory.captain.name, 'A1');
  assert.equal(withdrawnHistory.roster.length, 3);
  assert.ok(withdrawnHistory.submittedAt);
  assert.ok(withdrawnHistory.confirmedAt);

  // Captain transfer and leave on a separate open competition.
  await makeEvent({ code: 'LEAVE1', format: 'Competition', capacity: 5 });
  const c1 = await makeParticipant('C1', 'c1@example.com', 'A');
  const c2 = await makeParticipant('C2', 'c2@example.com', 'B');
  await formTeam(c1.agent, 'LEAVE1', 'Delta').expect(201);
  let inv = await invite(c1.agent, 'LEAVE1', 'c2@example.com').expect(201);
  await accept(c2.agent, inv.body.invitation.id).expect(200);
  await c1.agent.post('/api/participant/teams/LEAVE1/leave').send({}).expect(409);
  await c1.agent
    .post('/api/participant/teams/LEAVE1/captain')
    .send({ email: 'c2@example.com' })
    .expect(200);
  await c1.agent.post('/api/participant/teams/LEAVE1/leave').send({}).expect(200);
  const delta = await Team.findOne({ name: 'Delta' }).populate('members').lean();
  assert.equal(delta.members.length, 1);
  assert.equal(String(delta.captain), c2.user.id);
  // Solo captain leaves by disbanding.
  await c2.agent.post('/api/participant/teams/LEAVE1/leave').send({}).expect(200);
  assert.equal(await Team.findOne({ name: 'Delta' }), null);
});

test('settlement across open events uses earliest closing and released allowance in order', async () => {
  // Unit-check the text code tiebreaker as well.
  const sameClosing = new Date('2026-12-25T00:00:00Z');
  const ordered = [
    { code: 'Z9', closingAt: sameClosing },
    { code: 'Z10', closingAt: sameClosing },
    { code: 'A1', closingAt: sameClosing },
  ].sort(compareEventPrecedence);
  assert.deepEqual(ordered.map((event) => event.code), ['A1', 'Z10', 'Z9']);

  for (let i = 1; i <= 5; i += 1) {
    await makeEvent({ code: `HOLD${i}`, capacity: 5, closingAt: plusMinutes(clock, 60 * 24 * 10) });
  }
  await makeEvent({ code: 'EARLY', capacity: 1, closingAt: plusMinutes(clock, 60 * 24 * 2) });
  await makeEvent({ code: 'LATE', capacity: 1, closingAt: plusMinutes(clock, 60 * 24 * 3) });

  const p = await makeParticipant('Settler', 'settler@example.com', 'A');
  const q1 = await makeParticipant('Q1', 'q1@example.com', 'B');
  const q2 = await makeParticipant('Q2', 'q2@example.com', 'B');

  for (let i = 1; i <= 5; i += 1) {
    await register(p.agent, `HOLD${i}`).expect(201);
  }
  const q1Entry = await register(q1.agent, 'EARLY').expect(201);
  const q2Entry = await register(q2.agent, 'LATE').expect(201);
  const earlyWait = await register(p.agent, 'EARLY').expect(201);
  const lateWait = await register(p.agent, 'LATE').expect(201);
  assert.equal(earlyWait.body.entry.status, 'waiting');
  assert.equal(lateWait.body.entry.status, 'waiting');
  assert.equal(lateWait.body.entry.division, 'A');

  // Both places open while the member is still at the limit: both claims block.
  await q1.agent.post(`/api/participant/entries/${q1Entry.body.entry.id}/withdraw`).send({}).expect(200);
  await q2.agent.post(`/api/participant/entries/${q2Entry.body.entry.id}/withdraw`).send({}).expect(200);
  assert.equal((await Entry.findById(earlyWait.body.entry.id).lean()).status, 'waiting');
  assert.equal((await Entry.findById(lateWait.body.entry.id).lean()).status, 'waiting');

  // Withdrawing one confirmed hold frees one allowance slot. The earlier
  // closing event must consume it; the later event stays blocked.
  const hold1 = await Entry.findOne({ eventCode: 'HOLD1', status: 'confirmed' }).lean();
  await p.agent.post(`/api/participant/entries/${hold1._id}/withdraw`).send({}).expect(200);

  assert.equal((await Entry.findById(earlyWait.body.entry.id).lean()).status, 'confirmed');
  assert.equal((await Entry.findById(lateWait.body.entry.id).lean()).status, 'waiting');

  const pEntries = await p.agent.get('/api/participant/entries').expect(200);
  assert.equal(pEntries.body.allowance.confirmed, 5);
  const laterClaim = (await p.agent.get('/api/participant/entries').expect(200)).body.entries.find(
    (entry) => entry.id === lateWait.body.entry.id,
  );
  assert.equal(laterClaim.status, 'waiting');
  assert.equal(laterClaim.queuePosition, 1);
});

test('clock advance expires waiting entries and invitations, unlocks waiting teams, keeps confirmations', async () => {
  await makeEvent({
    code: 'WEND',
    capacity: 1,
    closingAt: plusMinutes(clock, 60 * 24),
  });
  await makeEvent({
    code: 'CEND',
    format: 'Competition',
    capacity: 1,
    closingAt: plusMinutes(clock, 60 * 24),
  });

  const w1 = await makeParticipant('W1', 'w1@example.com', 'A');
  const w2 = await makeParticipant('W2', 'w2@example.com', 'B');
  const w1Entry = await register(w1.agent, 'WEND').expect(201);
  const w2Entry = await register(w2.agent, 'WEND').expect(201);
  assert.equal(w1Entry.body.entry.status, 'confirmed');
  assert.equal(w2Entry.body.entry.status, 'waiting');

  const t1 = [
    await makeParticipant('T1A', 't1a@example.com', 'A'),
    await makeParticipant('T1B', 't1b@example.com', 'A'),
    await makeParticipant('T1C', 't1c@example.com', 'A'),
  ];
  const t2 = [
    await makeParticipant('T2A', 't2a@example.com', 'B'),
    await makeParticipant('T2B', 't2b@example.com', 'B'),
    await makeParticipant('T2C', 't2c@example.com', 'B'),
  ];
  const invitee = await makeParticipant('Invitee', 'invitee@example.com', 'C');

  async function teamUp(group, name) {
    await formTeam(group[0].agent, 'CEND', name).expect(201);
    for (const member of group.slice(1)) {
      const inv = await invite(group[0].agent, 'CEND', member.user.email).expect(201);
      await accept(member.agent, inv.body.invitation.id).expect(200);
    }
  }
  await teamUp(t1, 'Champions');
  await teamUp(t2, 'Waiters');

  const confirmedTeam = await t1[0].agent.post('/api/participant/events/CEND/entries').send({}).expect(201);
  assert.equal(confirmedTeam.body.entry.status, 'confirmed');
  const waitingTeam = await t2[0].agent.post('/api/participant/events/CEND/entries').send({}).expect(201);
  assert.equal(waitingTeam.body.entry.status, 'waiting');
  assert.equal((await Team.findOne({ name: 'Waiters' }).lean()).locked, true);

  // A locked team cannot create new invitations.
  await invite(t1[0].agent, 'CEND', invitee.user.email).expect(409);
  const openComp = await makeEvent({
    code: 'OINV',
    format: 'Competition',
    capacity: 5,
    closingAt: plusMinutes(clock, 60 * 24),
  });
  const other = await makeParticipant('Other Cap', 'othercap@example.com', 'A');
  await formTeam(other.agent, 'OINV', 'Open Team').expect(201);
  const pending = await invite(other.agent, 'OINV', invitee.user.email).expect(201);
  assert.ok(openComp._id);

  // Advance the festival clock across both closing times.
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const nextClockLocal = '2026-12-22T10:00';
  await admin.agent.post('/api/admin/clock').send({ clockAt: nextClockLocal }).expect(200);

  const w2After = await Entry.findById(w2Entry.body.entry.id).lean();
  assert.equal(w2After.status, 'expired');
  assert.equal(w2After.active, false);
  assert.ok(w2After.expiredAt);
  const w1After = await Entry.findById(w1Entry.body.entry.id).lean();
  assert.equal(w1After.status, 'confirmed');
  assert.equal(w1After.active, true);

  const waitingTeamEntry = await Entry.findById(waitingTeam.body.entry.id).lean();
  assert.equal(waitingTeamEntry.status, 'expired');
  assert.equal(waitingTeamEntry.active, false);
  assert.equal((await Team.findOne({ name: 'Waiters' }).lean()).locked, false);
  const confirmedTeamEntry = await Entry.findById(confirmedTeam.body.entry.id).lean();
  assert.equal(confirmedTeamEntry.status, 'confirmed');
  assert.equal(confirmedTeamEntry.active, true);

  const invitationAfter = await Invitation.findById(pending.body.invitation.id).lean();
  assert.equal(invitationAfter.status, 'expired');
  assert.ok(invitationAfter.outcomeAt);

  const inviteeNotices = await invitee.agent.get('/api/participant/notices').expect(200);
  assert.equal(
    inviteeNotices.body.notices.filter((notice) => notice.action === 'invitation_expired').length,
    1,
  );
  const w2Notices = await w2.agent.get('/api/participant/notices').expect(200);
  assert.equal(
    w2Notices.body.notices.filter((notice) => notice.action === 'entry_waitlist_expired').length,
    1,
  );
  const t2Notices = await t2[0].agent.get('/api/participant/notices').expect(200);
  assert.equal(
    t2Notices.body.notices.filter((notice) => notice.action === 'entry_waitlist_expired').length,
    1,
  );
  const t1Notices = await t1[0].agent.get('/api/participant/notices').expect(200);
  assert.equal(
    t1Notices.body.notices.filter((notice) => notice.action === 'entry_waitlist_expired').length,
    0,
  );

  // Confirmations still consume allowance after closing.
  const t1Entries = await t1[0].agent.get('/api/participant/entries').expect(200);
  assert.equal(t1Entries.body.allowance.confirmed, 1);
  assert.equal(t1Entries.body.allowance.remaining, 4);

  // Further advances never duplicate expiry notices.
  await admin.agent.post('/api/admin/clock').send({ clockAt: '2026-12-23T10:00' }).expect(200);
  const w2NoticesAgain = await w2.agent.get('/api/participant/notices').expect(200);
  assert.equal(
    w2NoticesAgain.body.notices.filter((notice) => notice.action === 'entry_waitlist_expired').length,
    1,
  );
  const inviteeAgain = await invitee.agent.get('/api/participant/notices').expect(200);
  assert.equal(
    inviteeAgain.body.notices.filter((notice) => notice.action === 'invitation_expired').length,
    1,
  );
});

test('notices mark read persist across sessions, and unread counts are isolated per recipient', async () => {
  await makeEvent({ code: 'NOTICE1', capacity: 5 });
  const p = await makeParticipant('Notice P', 'notice@example.com', 'A');
  const q = await makeParticipant('Notice Q', 'noticeq@example.com', 'B');
  await register(p.agent, 'NOTICE1').expect(201);
  await register(q.agent, 'NOTICE1').expect(201);

  let list = await p.agent.get('/api/participant/notices').expect(200);
  assert.equal(list.body.unreadCount, 1);
  assert.equal(list.body.notices[0].action, 'entry_confirmed');
  const noticeId = list.body.notices[0].id;
  assert.equal(list.body.notices[0].read, false);

  // Another participant cannot mark this notice read.
  await q.agent.post(`/api/participant/notices/${noticeId}/read`).send({}).expect(404);

  const read = await p.agent.post(`/api/participant/notices/${noticeId}/read`).send({}).expect(200);
  assert.equal(read.body.notice.read, true);
  assert.ok(read.body.notice.readAt);
  const readAt = read.body.notice.readAt;

  // Repeated read is idempotent and does not change the read timestamp.
  const readAgain = await p.agent.post(`/api/participant/notices/${noticeId}/read`).send({}).expect(200);
  assert.equal(readAgain.body.notice.readAt, readAt);

  // Persisted across a fresh sign-in session.
  const fresh = await loginAgent(p.user.email, 'ParticipantPass1!');
  list = await fresh.agent.get('/api/participant/notices').expect(200);
  assert.equal(list.body.unreadCount, 0);
  assert.equal(list.body.notices[0].read, true);

  const dash = await fresh.agent.get('/api/participant/dashboard').expect(200);
  assert.equal(dash.body.notices.unreadCount, 0);

  // q still has its own unread notice; mark-all applies only to p.
  const qList = await q.agent.get('/api/participant/notices').expect(200);
  assert.equal(qList.body.unreadCount, 1);
  await fresh.agent.post('/api/participant/notices/read-all').send({}).expect(200);
  const qAfter = await q.agent.get('/api/participant/notices').expect(200);
  assert.equal(qAfter.body.unreadCount, 1);
});

test('role guards protect every participant and organizer registration endpoint', async () => {
  await makeEvent({ code: 'GUARD1', capacity: 5 });
  const participant = await loginAgent('participant@example.com', 'ParticipantPass1!');
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const judge = await loginAgent('judge@festival.local', 'JudgePass1!');

  const participantPaths = [
    ['get', '/api/participant/entries'],
    ['get', '/api/participant/teams'],
    ['get', '/api/participant/invitations'],
    ['get', '/api/participant/notices'],
  ];
  for (const [method, path] of participantPaths) {
    await request(app)[method](path).expect(401);
    await organizer.agent[method](path).expect(403);
    await admin.agent[method](path).expect(403);
    await judge.agent[method](path).expect(403);
  }
  await request(app).post('/api/participant/events/GUARD1/entries').send({}).expect(401);
  await organizer.agent.post('/api/participant/events/GUARD1/entries').send({}).expect(403);
  await request(app).post('/api/participant/teams').send({ eventCode: 'GUARD1', name: 'X' }).expect(401);
  await admin.agent.post('/api/participant/teams').send({ eventCode: 'GUARD1', name: 'X' }).expect(403);

  await request(app).get('/api/organizer/events/GUARD1/entries').expect(401);
  await admin.agent.get('/api/organizer/events/GUARD1/entries').expect(403);
  await judge.agent.get('/api/organizer/events/GUARD1/entries').expect(403);
  await participant.agent.get('/api/organizer/events/GUARD1/entries').expect(403);

  // Signed-in participant sees the extended Event Details registration state.
  const details = await participant.agent.get('/api/events/OPN301').expect(200);
  assert.equal(details.body.event.registration.vacancies, 25);
  assert.equal(details.body.event.registration.queueSize, 0);
  assert.equal(details.body.event.registration.allowance.max, 5);
  assert.equal(details.body.event.registration.allowance.remaining, 5);

  // Drafts remain hidden from participants, including registration endpoints.
  await participant.agent.post('/api/participant/events/DRF801/entries').send({}).expect(404);
});

test('team entries respect member allowance: wait when full, reject a vacancy, skip blocked claim, then promote', async () => {
  for (let i = 1; i <= 5; i += 1) {
    await makeEvent({ code: `TFILL${i}`, capacity: 5, closingAt: plusMinutes(clock, 60 * 24 * 10) });
  }
  await makeEvent({ code: 'TALLOW', format: 'Competition', capacity: 1, closingAt: plusMinutes(clock, 60 * 24 * 5) });
  await makeEvent({ code: 'TALLOW2', format: 'Competition', capacity: 5, closingAt: plusMinutes(clock, 60 * 24 * 5) });

  const m1 = await makeParticipant('Limit M1', 'm1@example.com', 'A');
  const m2 = await makeParticipant('Mem M2', 'm2@example.com', 'B');
  const m3 = await makeParticipant('Mem M3', 'm3@example.com', 'C');
  const a = [
    await makeParticipant('A Cap', 'acap@example.com', 'A'),
    await makeParticipant('A Two', 'atwo@example.com', 'B'),
    await makeParticipant('A Three', 'athree@example.com', 'C'),
  ];
  const c = [
    await makeParticipant('C Cap', 'ccap@example.com', 'A'),
    await makeParticipant('C Two', 'ctwo@example.com', 'B'),
    await makeParticipant('C Three', 'cthree@example.com', 'C'),
  ];

  async function teamFor(captain, members, eventCode, teamName) {
    await formTeam(captain.agent, eventCode, teamName).expect(201);
    for (const member of members) {
      const inv = await invite(captain.agent, eventCode, member.user.email).expect(201);
      await accept(member.agent, inv.body.invitation.id).expect(200);
    }
    return captain.agent.post(`/api/participant/events/${eventCode}/entries`).send({});
  }

  for (let i = 1; i <= 5; i += 1) {
    await register(m1.agent, `TFILL${i}`).expect(201);
  }

  const teamA = await teamFor(a[0], [a[1], a[2]], 'TALLOW', 'Team A');
  assert.equal(teamA.status, 201);
  assert.equal(teamA.body.entry.status, 'confirmed');

  // Full competition: the member at 5 confirmed entries may still wait.
  const waiters = await teamFor(m1, [m2, m3], 'TALLOW', 'Waiters');
  assert.equal(waiters.status, 201);
  assert.equal(waiters.body.entry.status, 'waiting');
  assert.equal(waiters.body.team.locked, true);

  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  let overview = await organizer.agent.get('/api/organizer/events/TALLOW/entries').expect(200);
  assert.equal(overview.body.claims.length, 1);
  assert.equal(overview.body.claims[0].teamName, 'Waiters');
  assert.equal(overview.body.claims[0].eligible, false);
  assert.equal(overview.body.claims[0].blockers.length, 1);
  assert.equal(overview.body.claims[0].blockers[0].name, 'Limit M1');
  assert.equal(overview.body.claims[0].blockers[0].reason, 'allowance');
  const blockedUserId = overview.body.claims[0].blockers[0].userId;

  // Another competition with vacancy rejects a member at the limit and leaves
  // the team unlocked with no entry created.
  await formTeam(m1.agent, 'TALLOW2', 'Waiters Two').expect(201);
  for (const member of [m2, m3]) {
    const inv = await invite(m1.agent, 'TALLOW2', member.user.email).expect(201);
    await accept(member.agent, inv.body.invitation.id).expect(200);
  }
  const rejectedTeam = await m1.agent.post('/api/participant/events/TALLOW2/entries').send({}).expect(409);
  assert.match(rejectedTeam.body.message, /limit of 5 confirmed entries/i);
  assert.equal(await Entry.countDocuments({ eventCode: 'TALLOW2' }), 0);
  assert.equal((await Team.findOne({ eventCode: 'TALLOW2', name: 'Waiters Two' }).lean()).locked, false);

  // Confirmed team withdrawal opens a place, but the blocked team keeps position.
  await a[0].agent
    .post(`/api/participant/entries/${teamA.body.entry.id}/withdraw`)
    .send({})
    .expect(200);
  let waitersEntry = await Entry.findById(waiters.body.entry.id).lean();
  assert.equal(waitersEntry.status, 'waiting');

  // A new eligible team may take the place because the waiting claim is blocked.
  const teamC = await teamFor(c[0], [c[1], c[2]], 'TALLOW', 'Team C');
  assert.equal(teamC.status, 201);
  assert.equal(teamC.body.entry.status, 'confirmed');
  waitersEntry = await Entry.findById(waiters.body.entry.id).lean();
  assert.equal(waitersEntry.status, 'waiting');

  // Freeing one of the blocked member's confirmations is not enough while full.
  const fillOne = await Entry.findOne({ eventCode: 'TFILL1', status: 'confirmed' }).lean();
  await m1.agent.post(`/api/participant/entries/${fillOne._id}/withdraw`).send({}).expect(200);
  waitersEntry = await Entry.findById(waiters.body.entry.id).lean();
  assert.equal(waitersEntry.status, 'waiting');

  // When Team C releases its place, Waiters is promoted and consumes the slot.
  await c[0].agent
    .post(`/api/participant/entries/${teamC.body.entry.id}/withdraw`)
    .send({})
    .expect(200);
  waitersEntry = await Entry.findById(waiters.body.entry.id).lean();
  assert.equal(waitersEntry.status, 'confirmed');

  const m1Entries = await m1.agent.get('/api/participant/entries').expect(200);
  assert.equal(m1Entries.body.allowance.confirmed, 5);
  assert.equal(m1Entries.body.allowance.remaining, 0);

  overview = await organizer.agent.get('/api/organizer/events/TALLOW/entries').expect(200);
  assert.equal(overview.body.queueSize, 0);
  assert.equal(overview.body.occupancy, 1);
  assert.ok(overview.body.entries.some((entry) => entry.teamName === 'Waiters' && entry.status === 'confirmed'));
  assert.equal(typeof blockedUserId, 'string');
});

test('simultaneous registrations and team submissions are serialized by the shared lock', async () => {
  await makeEvent({ code: 'CONCW', capacity: 1 });
  await makeEvent({ code: 'CONCT', format: 'Competition', capacity: 5 });

  const p1 = await makeParticipant('Race One', 'race1@example.com', 'A');
  const p2 = await makeParticipant('Race Two', 'race2@example.com', 'B');

  const [r1, r2] = await Promise.all([register(p1.agent, 'CONCW'), register(p2.agent, 'CONCW')]);
  assert.deepEqual([r1.status, r2.status], [201, 201]);
  assert.deepEqual(
    [r1.body.entry.status, r2.body.entry.status].sort(),
    ['confirmed', 'waiting'],
  );
  assert.equal(await Entry.countDocuments({ eventCode: 'CONCW', status: 'confirmed' }), 1);
  assert.equal(await Entry.countDocuments({ eventCode: 'CONCW', status: 'waiting' }), 1);

  // Same participant double-clicking registration creates only one entry.
  await makeEvent({ code: 'CONCD', capacity: 2 });
  const p3 = await makeParticipant('Race Three', 'race3@example.com', 'C');
  const dup = await Promise.all([register(p3.agent, 'CONCD'), register(p3.agent, 'CONCD')]);
  assert.deepEqual(dup.map((response) => response.status).sort(), [201, 409]);
  assert.equal(await Entry.countDocuments({ eventCode: 'CONCD', 'roster.user': p3.user.id }), 1);

  const members = [
    await makeParticipant('Race Cap', 'racecap@example.com', 'C'),
    await makeParticipant('Race M2', 'racem2@example.com', 'A'),
    await makeParticipant('Race M3', 'racem3@example.com', 'B'),
  ];
  await formTeam(members[0].agent, 'CONCT', 'Sprint').expect(201);
  for (const member of members.slice(1)) {
    const inv = await invite(members[0].agent, 'CONCT', member.user.email).expect(201);
    await accept(member.agent, inv.body.invitation.id).expect(200);
  }

  const [submitA, submitB] = await Promise.all([
    members[0].agent.post('/api/participant/events/CONCT/entries').send({}),
    members[0].agent.post('/api/participant/events/CONCT/entries').send({}),
  ]);
  assert.deepEqual([submitA.status, submitB.status].sort(), [201, 409]);
  assert.equal(await Entry.countDocuments({ eventCode: 'CONCT' }), 1);
});

test('invitations to a participant on another team reserve no place and acceptance requires leaving first', async () => {
  await makeEvent({ code: 'INVOTHER', format: 'Competition', capacity: 5 });
  const capA = await makeParticipant('Cap Inviter', 'capinviter@example.com', 'A');
  const target = await makeParticipant('Target Member', 'targetmember@example.com', 'B');

  await formTeam(capA.agent, 'INVOTHER', 'Inviter Team').expect(201);
  await formTeam(target.agent, 'INVOTHER', 'Solo Team').expect(201);

  // An invitation may be sent while the recipient is on another team; it
  // reserves no place and does not change membership.
  const invitation = await invite(capA.agent, 'INVOTHER', target.user.email).expect(201);
  assert.equal(invitation.body.invitation.status, 'pending');
  const inviterTeam = await Team.findOne({ name: 'Inviter Team' }).lean();
  assert.equal(inviterTeam.members.length, 1);

  // Acceptance is refused until the recipient leaves their other team.
  await accept(target.agent, invitation.body.invitation.id).expect(409);
  assert.equal((await Invitation.findById(invitation.body.invitation.id).lean()).status, 'pending');

  await target.agent.post('/api/participant/teams/INVOTHER/leave').send({}).expect(200);
  const accepted = await accept(target.agent, invitation.body.invitation.id).expect(200);
  assert.equal(accepted.body.invitation.status, 'accepted');
  assert.deepEqual(
    accepted.body.team.members.map((member) => member.email).sort(),
    ['capinviter@example.com', 'targetmember@example.com'],
  );

  // Competition Event Details shows the viewer's team, roster, invitations
  // and registration status, and the waiting claim/allowance data is current.
  const details = await capA.agent.get('/api/events/INVOTHER').expect(200);
  const info = details.body.event.registration;
  assert.equal(info.capacity, 5);
  assert.equal(info.occupancy, 0);
  assert.equal(info.vacancies, 5);
  assert.equal(info.queueSize, 0);
  assert.equal(info.myEntry, null);
  assert.equal(info.myTeam.name, 'Inviter Team');
  assert.equal(info.myTeam.captainName, 'Cap Inviter');
  assert.equal(info.myTeam.memberCount, 2);
  assert.equal(info.myTeam.locked, false);
  assert.equal(info.myTeam.entryStatus, null);
  assert.equal(info.allowance.confirmed, 0);
  assert.equal(info.allowance.remaining, 5);
});

test('clock advance to the exact closing instant expires waiting entries and invitations, not confirmations', async () => {
  await makeEvent({
    code: 'BOUNDW',
    capacity: 1,
    closingAt: plusMinutes(clock, 1),
  });
  await makeEvent({
    code: 'BOUNDC',
    format: 'Competition',
    capacity: 5,
    closingAt: plusMinutes(clock, 1),
  });

  const first = await makeParticipant('Bound First', 'boundfirst@example.com', 'A');
  const waiter = await makeParticipant('Bound Waiter', 'boundwaiter@example.com', 'A');
  const cap = await makeParticipant('Bound Cap', 'boundcap@example.com', 'B');
  const invitee = await makeParticipant('Bound Invitee', 'boundinvitee@example.com', 'C');

  const confirmed = await register(first.agent, 'BOUNDW').expect(201);
  assert.equal(confirmed.body.entry.status, 'confirmed');
  const waiting = await register(waiter.agent, 'BOUNDW').expect(201);
  assert.equal(waiting.body.entry.status, 'waiting');

  await formTeam(cap.agent, 'BOUNDC', 'Boundary Team').expect(201);
  const pending = await invite(cap.agent, 'BOUNDC', invitee.user.email).expect(201);
  assert.equal(pending.body.invitation.status, 'pending');

  // The clock lands exactly on closingAt; closing is exclusive, so both the
  // waiting claim and the invitation expire at once.
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  await admin.agent.post('/api/admin/clock').send({ clockAt: '2026-12-20T10:01' }).expect(200);

  const waitingAfter = await Entry.findById(waiting.body.entry.id).lean();
  assert.equal(waitingAfter.status, 'expired');
  assert.equal(waitingAfter.active, false);
  const confirmedAfter = await Entry.findById(confirmed.body.entry.id).lean();
  assert.equal(confirmedAfter.status, 'confirmed');
  assert.equal(confirmedAfter.active, true);
  const invitationAfter = await Invitation.findById(pending.body.invitation.id).lean();
  assert.equal(invitationAfter.status, 'expired');
  assert.equal((await Team.findOne({ name: 'Boundary Team' }).lean()).locked, false);

  // Closed event cannot accept a new registration or a withdrawal.
  await register(invitee.agent, 'BOUNDW').expect(409);
  await first.agent
    .post(`/api/participant/entries/${confirmed.body.entry.id}/withdraw`)
    .send({})
    .expect(409);
});

test('team lifecycle edge cases: disband expiry notices, silent transfer/leave, waiting locks and owner no-ops', async () => {
  await makeEvent({ code: 'DSBND1', format: 'Competition', capacity: 5 });
  await makeEvent({ code: 'WAITLC', format: 'Competition', capacity: 1 });

  const cap1 = await makeParticipant('Edge Cap', 'edgecap@example.com', 'A');
  const join1 = await makeParticipant('Edge Join One', 'join1@example.com', 'B');
  const join2 = await makeParticipant('Edge Join Two', 'join2@example.com', 'C');
  const inv1 = await makeParticipant('Edge Inv One', 'inv1@example.com', 'A');
  const inv2 = await makeParticipant('Edge Inv Two', 'inv2@example.com', 'B');

  // A solo captain leaving disbands the team and expires pending invitations
  // with one dated expiry notice per invitee, but no notice to the captain.
  await formTeam(cap1.agent, 'DSBND1', 'Solo Notice').expect(201);
  const soloInv1 = await invite(cap1.agent, 'DSBND1', inv1.user.email).expect(201);
  const soloInv2 = await invite(cap1.agent, 'DSBND1', inv2.user.email).expect(201);
  let cap1Notices = await cap1.agent.get('/api/participant/notices').expect(200);
  assert.equal(cap1Notices.body.notices.length, 0);

  await cap1.agent.post('/api/participant/teams/DSBND1/leave').send({}).expect(200);
  assert.equal(await Team.findOne({ eventCode: 'DSBND1' }), null);
  for (const soloInvite of [soloInv1, soloInv2]) {
    const expired = await Invitation.findById(soloInvite.body.invitation.id).lean();
    assert.equal(expired.status, 'expired');
    assert.ok(expired.outcomeAt);
  }
  for (const invitee of [inv1, inv2]) {
    const notices = await invitee.agent.get('/api/participant/notices').expect(200);
    const expiredNotices = notices.body.notices.filter(
      (notice) => notice.action === 'invitation_expired',
    );
    assert.equal(expiredNotices.length, 1);
    assert.equal(expiredNotices[0].teamName, 'Solo Notice');
    assert.match(expiredNotices[0].message, /disbanded/i);
  }
  cap1Notices = await cap1.agent.get('/api/participant/notices').expect(200);
  assert.equal(cap1Notices.body.notices.length, 0);

  // The disbanded candidate can form again. Captaincy transfer and ordinary
  // leave generate no notices; non-captains cannot revoke; acceptance and
  // decline notify the current captain, not a previous captain.
  await formTeam(cap1.agent, 'DSBND1', 'Silent Team').expect(201);
  let inv = await invite(cap1.agent, 'DSBND1', join1.user.email).expect(201);
  await accept(join1.agent, inv.body.invitation.id).expect(200);
  const pendingToJoin2 = await invite(cap1.agent, 'DSBND1', join2.user.email).expect(201);

  const noticeCounts = async () => {
    const [cap1List, join1List, join2List] = await Promise.all([
      cap1.agent.get('/api/participant/notices').expect(200),
      join1.agent.get('/api/participant/notices').expect(200),
      join2.agent.get('/api/participant/notices').expect(200),
    ]);
    return {
      cap1: cap1List.body.notices.map((notice) => notice.action),
      join1: join1List.body.notices.map((notice) => notice.action),
      join2: join2List.body.notices.map((notice) => notice.action),
    };
  };
  let beforeTransfer = await noticeCounts();
  await cap1.agent
    .post('/api/participant/teams/DSBND1/captain')
    .send({ email: join1.user.email })
    .expect(200);
  let afterTransfer = await noticeCounts();
  assert.deepEqual(afterTransfer, beforeTransfer);

  // Former captain cannot revoke; the pending invitation stays untouched.
  await revoke(cap1.agent, pendingToJoin2.body.invitation.id).expect(403);
  assert.equal(
    (await Invitation.findById(pendingToJoin2.body.invitation.id).lean()).status,
    'pending',
  );
  let afterRejectedRevoke = await noticeCounts();
  assert.deepEqual(afterRejectedRevoke, beforeTransfer);

  // New captain revokes, re-invites, and sees the decline notification.
  await revoke(join1.agent, pendingToJoin2.body.invitation.id).expect(200);
  const revokedStatus = await Invitation.findById(pendingToJoin2.body.invitation.id).lean();
  assert.equal(revokedStatus.status, 'revoked');
  assert.ok(revokedStatus.outcomeAt);
  inv = await invite(join1.agent, 'DSBND1', join2.user.email).expect(201);
  await decline(join2.agent, inv.body.invitation.id).expect(200);
  const afterDecline = await noticeCounts();
  assert.equal(
    afterDecline.join1.filter((action) => action === 'invitation_declined').length,
    1,
  );
  assert.equal(
    afterDecline.cap1.filter((action) => action === 'invitation_declined').length,
    0,
  );

  // Ordinary member leave generates no notice.
  const beforeLeave = await noticeCounts();
  await cap1.agent.post('/api/participant/teams/DSBND1/leave').send({}).expect(200);
  assert.deepEqual(await noticeCounts(), beforeLeave);

  // Build a confirmed filler team and a waiting team with a pending invite in
  // WAITLC. Waiting placement locks the team and expires pending invitations.
  const fillA = await makeParticipant('Fill A', 'filla@example.com', 'A');
  const fillB = await makeParticipant('Fill B', 'fillb@example.com', 'B');
  const fillC = await makeParticipant('Fill C', 'fillc@example.com', 'C');
  const waitA = await makeParticipant('Wait A', 'waita@example.com', 'A');
  const waitB = await makeParticipant('Wait B', 'waitb@example.com', 'B');
  const waitC = await makeParticipant('Wait C', 'waitc@example.com', 'C');

  async function buildFullTeam(captain, members, name) {
    await formTeam(captain.agent, 'WAITLC', name).expect(201);
    for (const member of members) {
      const sent = await invite(captain.agent, 'WAITLC', member.user.email).expect(201);
      await accept(member.agent, sent.body.invitation.id).expect(200);
    }
  }
  await buildFullTeam(fillA, [fillB, fillC], 'Fillers');
  await fillA.agent.post('/api/participant/events/WAITLC/entries').send({}).expect(201);

  await buildFullTeam(waitA, [waitB, waitC], 'Waiters');
  const waitingPending = await invite(waitA.agent, 'WAITLC', cap1.user.email).expect(201);
  const waitingSubmit = await waitA.agent
    .post('/api/participant/events/WAITLC/entries')
    .send({})
    .expect(201);
  assert.equal(waitingSubmit.body.entry.status, 'waiting');
  assert.equal(waitingSubmit.body.team.locked, true);

  const waitingPendingAfter = await Invitation.findById(
    waitingPending.body.invitation.id,
  ).lean();
  assert.equal(waitingPendingAfter.status, 'expired');
  assert.ok(waitingPendingAfter.outcomeAt);
  const cap1AfterWaiting = await cap1.agent.get('/api/participant/notices').expect(200);
  assert.equal(
    cap1AfterWaiting.body.notices.filter(
      (notice) => notice.action === 'invitation_expired' && notice.teamName === 'Waiters',
    ).length,
    1,
  );

  // Every waiting roster member gets one waitlist notice.
  for (const member of [waitA, waitB, waitC]) {
    const notices = await member.agent.get('/api/participant/notices').expect(200);
    assert.equal(
      notices.body.notices.filter(
        (notice) =>
          notice.action === 'entry_waitlisted' &&
          notice.entryId === waitingSubmit.body.entry.id,
      ).length,
      1,
    );
  }

  // Owner withdrawal of a waiting entry requires a reason, releases no place,
  // unlocks the team, and a repeated withdrawal returns conflict with no notice.
  const owner = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  await owner.agent
    .post(`/api/organizer/events/WAITLC/entries/${waitingSubmit.body.entry.id}/withdraw`)
    .send({})
    .expect(400);
  const ownerWithdraw = await owner.agent
    .post(`/api/organizer/events/WAITLC/entries/${waitingSubmit.body.entry.id}/withdraw`)
    .send({ reason: 'Roster issue' })
    .expect(200);
  assert.equal(ownerWithdraw.body.releasedPlace, false);
  assert.equal(ownerWithdraw.body.promoted.length, 0);
  assert.equal(ownerWithdraw.body.entry.withdrawalReason, 'Roster issue');
  assert.equal((await Team.findOne({ name: 'Waiters' }).lean()).locked, false);
  const noticesBeforeRepeat = await Notice.countDocuments({});
  await owner.agent
    .post(`/api/organizer/events/WAITLC/entries/${waitingSubmit.body.entry.id}/withdraw`)
    .send({ reason: 'Again' })
    .expect(409);
  assert.equal(await Notice.countDocuments({}), noticesBeforeRepeat);
  const waitANotices = await waitA.agent.get('/api/participant/notices').expect(200);
  const withdrawnNotice = waitANotices.body.notices.find(
    (notice) => notice.action === 'entry_withdrawn',
  );
  assert.ok(withdrawnNotice);
  assert.equal(withdrawnNotice.reason, 'Roster issue');
  assert.equal(withdrawnNotice.teamName, 'Waiters');
});

test('confirmed entries in closed events still count toward allowance and block available places', async () => {
  await makeEvent({
    code: 'CLOSED5',
    capacity: 5,
    closingAt: plusMinutes(clock, 1),
  });
  for (let i = 1; i <= 4; i += 1) {
    await makeEvent({ code: `HOLDOPEN${i}`, capacity: 5 });
  }
  await makeEvent({ code: 'VACANT5', capacity: 2 });

  const p = await makeParticipant('Closed Holder', 'closedholder@example.com', 'A');
  const codes = ['CLOSED5', 'HOLDOPEN1', 'HOLDOPEN2', 'HOLDOPEN3', 'HOLDOPEN4'];
  for (const code of codes) {
    await register(p.agent, code).expect(201);
  }
  let entries = await p.agent.get('/api/participant/entries').expect(200);
  assert.equal(entries.body.allowance.confirmed, 5);
  assert.equal(entries.body.allowance.remaining, 0);

  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  await admin.agent.post('/api/admin/clock').send({ clockAt: '2026-12-20T10:01' }).expect(200);

  entries = await p.agent.get('/api/participant/entries').expect(200);
  const closedEntry = entries.body.entries.find((entry) => entry.eventCode === 'CLOSED5');
  assert.equal(closedEntry.status, 'confirmed');
  assert.equal(closedEntry.active, true);
  assert.equal(entries.body.allowance.confirmed, 5);
  assert.equal(entries.body.allowance.remaining, 0);

  const noticesBefore = await Notice.countDocuments({});
  const rejected = await register(p.agent, 'VACANT5').expect(409);
  assert.match(rejected.body.message, /5 confirmed entries/i);
  assert.equal(await Entry.countDocuments({ eventCode: 'VACANT5' }), 0);
  assert.equal(await Notice.countDocuments({}), noticesBefore);
});
