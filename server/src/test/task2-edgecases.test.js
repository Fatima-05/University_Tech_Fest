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
    mongoUri: mongod.getUri('ut_tfestival_probe_test'),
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


function withdraw(agent, entryId, body = {}) {
  return agent.post(`/api/participant/entries/${entryId}/withdraw`).send(body);
}

async function advance(local, status = 200) {
  const { agent } = await loginAgent('admin@festival.local', 'AdminPass1!');
  const r = await agent.post('/api/admin/clock').send({ clockAt: local });
  assert.equal(r.status, status, r.text);
  return r;
}

async function snapshotCounts() {
  return {
    entries: await Entry.countDocuments({}),
    teams: await Team.countDocuments({}),
    invitations: await Invitation.countDocuments({}),
    notices: await Notice.countDocuments({}),
    pending: await Invitation.countDocuments({ status: 'pending' }),
    confirmed: await Entry.countDocuments({ status: 'confirmed' }),
    waiting: await Entry.countDocuments({ status: 'waiting' }),
  };
}

async function buildTeam(eventCode, name, members) {
  await formTeam(members[0].agent, eventCode, name).expect(201);
  for (const m of members.slice(1)) {
    const inv = await invite(members[0].agent, eventCode, m.user.email).expect(201);
    await accept(m.agent, inv.body.invitation.id).expect(200);
  }
}

test('P15 settlement tie on closing time uses text order (Z10 before Z9); vacancy still taken by new applicant when only claim is blocked', async () => {
  const far = plusMinutes(clock, 60 * 24 * 8);
  for (let i = 0; i < 5; i += 1) await makeEvent({ code: `BASE${i}`, capacity: 5 });
  await makeEvent({ code: 'Z10', capacity: 1, closingAt: far });
  await makeEvent({ code: 'Z9', capacity: 1, closingAt: far });
  const u = await makeParticipant('U', 'u@example.com', 'A');
  const x1 = await makeParticipant('X1', 'x1@example.com', 'A');
  const x2 = await makeParticipant('X2', 'x2@example.com', 'A');
  const v = await makeParticipant('V', 'v@example.com', 'A');
  const base = [];
  for (let i = 0; i < 5; i += 1) base.push((await register(u.agent, `BASE${i}`).expect(201)).body.entry);
  const e1 = (await register(x1.agent, 'Z10').expect(201)).body.entry;
  const e2 = (await register(x2.agent, 'Z9').expect(201)).body.entry;
  const uw1 = (await register(u.agent, 'Z10').expect(201)).body.entry;
  const uw2 = (await register(u.agent, 'Z9').expect(201)).body.entry;
  assert.equal(uw1.status, 'waiting');
  assert.equal(uw2.status, 'waiting');
  await withdraw(x1.agent, e1.id).expect(200);
  await withdraw(x2.agent, e2.id).expect(200);
  assert.equal((await Entry.findById(uw1.id)).status, 'waiting');
  // organizer sees U as blocker
  const { agent: org } = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const ov = await org.get('/api/organizer/events/Z9/entries').expect(200);
  assert.equal(ov.body.vacancies, 1);
  assert.equal(ov.body.claims[0].eligible, false);
  assert.equal(ov.body.claims[0].blockers[0].email, 'u@example.com');
  // U releases allowance; tie -> Z10 first as text
  await withdraw(u.agent, base[0].id).expect(200);
  assert.equal((await Entry.findById(uw1.id)).status, 'confirmed');
  assert.equal((await Entry.findById(uw2.id)).status, 'waiting');
  // New applicant takes Z9's vacancy since U is blocked; U keeps position
  const vr = await register(v.agent, 'Z9').expect(201);
  assert.equal(vr.body.entry.status, 'confirmed');
  const ov2 = await org.get('/api/organizer/events/Z9/entries').expect(200);
  assert.equal(ov2.body.claims.length, 1);
  assert.equal(ov2.body.claims[0].position, 1);
});

test('P3 rejected request at limit with vacancy changes nothing and sends no notice', async () => {
  for (let i = 0; i < 6; i += 1) await makeEvent({ code: `L${i}`, capacity: 3 });
  const u = await makeParticipant('U', 'u@example.com', 'C');
  for (let i = 0; i < 5; i += 1) await register(u.agent, `L${i}`).expect(201);
  const before = await snapshotCounts();
  const seqBefore = (await Event.findOne({ code: 'L5' }).lean()).queueSeq;
  const r = await register(u.agent, 'L5');
  assert.equal(r.status, 409);
  assert.ok(r.body.error || r.body.message);
  assert.deepEqual(await snapshotCounts(), before);
  assert.equal((await Event.findOne({ code: 'L5' }).lean()).queueSeq, seqBefore);
  // duplicate registration in same event
  await register(u.agent, 'L0').expect(409);
  assert.deepEqual(await snapshotCounts(), before);
});

test('P6 owner withdrawal rules: reason required, other organizer forbidden, closed rejected, reason delivered', async () => {
  await makeEvent({ code: 'OW1', capacity: 2, closingAt: plusMinutes(clock, 60 * 24) });
  const p = await makeParticipant('P', 'p@example.com', 'A');
  const e = (await register(p.agent, 'OW1').expect(201)).body.entry;
  const { agent: o1 } = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const { agent: o2 } = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  const before = await snapshotCounts();
  await o1.post(`/api/organizer/events/OW1/entries/${e.id}/withdraw`).send({}).expect(400);
  await o1.post(`/api/organizer/events/OW1/entries/${e.id}/withdraw`).send({ reason: '   ' }).expect(400);
  await o2.post(`/api/organizer/events/OW1/entries/${e.id}/withdraw`).send({ reason: 'x' }).expect(403);
  await o2.get('/api/organizer/events/OW1/entries').expect(403);
  await p.agent.post(`/api/organizer/events/OW1/entries/${e.id}/withdraw`).send({ reason: 'x' }).expect(403);
  assert.deepEqual(await snapshotCounts(), before);
  const ok = await o1.post(`/api/organizer/events/OW1/entries/${e.id}/withdraw`).send({ reason: ' Venue change ' }).expect(200);
  assert.equal(ok.body.entry.withdrawalReason, 'Venue change');
  const n = await p.agent.get('/api/participant/notices').expect(200);
  const wn = n.body.notices.filter((x) => x.action === 'entry_withdrawn');
  assert.equal(wn.length, 1);
  assert.match(JSON.stringify(wn[0]), /Venue change/);
  // repeated -> no effect
  const mid = await snapshotCounts();
  await o1.post(`/api/organizer/events/OW1/entries/${e.id}/withdraw`).send({ reason: 'again' }).expect(409);
  assert.deepEqual(await snapshotCounts(), mid);
  // after closing cannot withdraw
  const e2 = (await register(p.agent, 'OW1').expect(201)).body.entry;
  await advance('2026-12-21T10:00', 200);
  await o1.post(`/api/organizer/events/OW1/entries/${e2.id}/withdraw`).send({ reason: 'late' }).expect(409);
  await withdraw(p.agent, e2.id).expect(409);
  assert.equal((await Entry.findById(e2.id)).status, 'confirmed');
});

test('P10/P28/P29 invitation edge cases', async () => {
  await makeEvent({ code: 'C1', format: 'Competition', capacity: 3 });
  await makeEvent({ code: 'C2', format: 'Competition', capacity: 3 });
  const ps = [];
  for (let i = 0; i < 7; i += 1) ps.push(await makeParticipant(`M${i}`, `m${i}@example.com`, 'B'));
  await formTeam(ps[0].agent, 'C1', 'Alpha').expect(201);
  // case/space-insensitive email
  const inv1 = await invite(ps[0].agent, 'C1', '  M1@Example.COM ').expect(201);
  await invite(ps[0].agent, 'C1', 'm1@example.com').expect(409); // duplicate pending
  await invite(ps[0].agent, 'C1', 'm0@example.com').expect(409); // self
  await invite(ps[0].agent, 'C1', 'organizer1@festival.local').expect(404);
  await invite(ps[0].agent, 'C1', 'nobody@example.com').expect(404);
  await invite(ps[0].agent, 'c1', 'm2@example.com').expect(201); // lower-case code
  // only recipient may accept/decline; only captain may revoke
  await accept(ps[2].agent, inv1.body.invitation.id).expect(403);
  await decline(ps[0].agent, inv1.body.invitation.id).expect(403);
  await revoke(ps[1].agent, inv1.body.invitation.id).expect(403);
  // non-member invites
  await invite(ps[3].agent, 'C1', 'm4@example.com').expect(404);
  // invitation on C2 should survive joining a team on C1
  await formTeam(ps[5].agent, 'C2', 'Beta').expect(201);
  const c2inv = await invite(ps[5].agent, 'C2', 'm1@example.com').expect(201);
  await accept(ps[1].agent, inv1.body.invitation.id).expect(200);
  assert.equal((await Invitation.findById(c2inv.body.invitation.id)).status, 'pending');
  // non-captain member cannot invite
  await invite(ps[1].agent, 'C1', 'm3@example.com').expect(403);
  // revoke then re-invite allowed; revoked notice to invitee
  const inv3 = await invite(ps[0].agent, 'C1', 'm3@example.com').expect(201);
  await revoke(ps[0].agent, inv3.body.invitation.id).expect(200);
  await revoke(ps[0].agent, inv3.body.invitation.id).expect(409);
  await accept(ps[3].agent, inv3.body.invitation.id).expect(409);
  const n3 = await Notice.find({ recipient: ps[3].user.id }).lean();
  assert.deepEqual(n3.map((n) => n.action).sort(), ['invitation_received', 'invitation_revoked']);
  await invite(ps[0].agent, 'C1', 'm3@example.com').expect(201);
  // fill to 5 with pending invites beyond capacity
  await invite(ps[0].agent, 'C1', 'm4@example.com').expect(201);
  await invite(ps[0].agent, 'C1', 'm6@example.com').expect(201);
  const list = await ps[3].agent.get('/api/participant/invitations').expect(200);
  const inv3b = list.body.received.find((x) => x.status === 'pending');
  await accept(ps[3].agent, inv3b.id).expect(200);
  // M2 accepts -> 4 members
  const l2 = await ps[2].agent.get('/api/participant/invitations').expect(200);
  await accept(ps[2].agent, l2.body.received.find((x) => x.status === 'pending').id).expect(200);
  const l4 = await ps[4].agent.get('/api/participant/invitations').expect(200);
  await accept(ps[4].agent, l4.body.received.find((x) => x.status === 'pending').id).expect(200);
  // 5 members; m6 accept must fail and inviting more fails
  const l6 = await ps[6].agent.get('/api/participant/invitations').expect(200);
  const before = await snapshotCounts();
  await accept(ps[6].agent, l6.body.received.find((x) => x.status === 'pending').id).expect(409);
  await invite(ps[0].agent, 'C1', 'm5@example.com').expect(409);
  assert.deepEqual(await snapshotCounts(), before);
  // sent vs received separation & fields
  const cap = await ps[0].agent.get('/api/participant/invitations').expect(200);
  assert.ok(cap.body.sent.length >= 6);
  assert.equal(cap.body.received.length, 0);
  const s = cap.body.sent[0];
  for (const k of ['eventCode', 'teamName', 'status']) assert.ok(k in s, k);
  // team view by code
  const tv = await ps[1].agent.get('/api/participant/teams/C1').expect(200);
  assert.equal(tv.body.team.members.length, 5);
  assert.equal(tv.body.team.captainName, 'M0');
});

test('P30/P11 captaincy transfer, leave rules, lock on waiting, unlock on expiry/withdraw', async () => {
  await makeEvent({ code: 'CT', format: 'Competition', capacity: 1, closingAt: plusMinutes(clock, 60 * 24) });
  const a = [];
  for (let i = 0; i < 6; i += 1) a.push(await makeParticipant(`A${i}`, `a${i}@example.com`, 'A'));
  await buildTeam('CT', 'First', a.slice(0, 3));
  await buildTeam('CT', 'Second', a.slice(3, 6));
  // captain cannot leave before transfer
  await a[0].agent.post('/api/participant/teams/CT/leave').send({}).expect(409);
  await a[0].agent.post('/api/participant/teams/CT/captain').send({ email: 'a3@example.com' }).expect(400);
  await a[1].agent.post('/api/participant/teams/CT/captain').send({ email: 'a2@example.com' }).expect(403);
  // 2-member team cannot enter
  await a[2].agent.post('/api/participant/teams/CT/leave').send({}).expect(200);
  const before = await snapshotCounts();
  await a[0].agent.post('/api/participant/events/CT/entries').send({}).expect(400);
  assert.deepEqual(await snapshotCounts(), before);
  // non-captain cannot submit
  const inv = await invite(a[0].agent, 'CT', 'a2@example.com').expect(201);
  await accept(a[2].agent, inv.body.invitation.id).expect(200);
  await a[1].agent.post('/api/participant/events/CT/entries').send({}).expect(403);
  const first = await a[0].agent.post('/api/participant/events/CT/entries').send({}).expect(201);
  assert.equal(first.body.entry.status, 'confirmed');
  await a[0].agent.post('/api/participant/events/CT/entries').send({}).expect(409);
  const second = await a[3].agent.post('/api/participant/events/CT/entries').send({}).expect(201);
  assert.equal(second.body.entry.status, 'waiting');
  // locked: leave, transfer, invite rejected
  await a[4].agent.post('/api/participant/teams/CT/leave').send({}).expect(409);
  await a[3].agent.post('/api/participant/teams/CT/captain').send({ email: 'a4@example.com' }).expect(409);
  // non-captain cannot withdraw team entry
  await withdraw(a[1].agent, first.body.entry.id).expect(403);
  // captain withdraws confirmed -> waiting team promoted; first unlocked
  const w = await withdraw(a[0].agent, first.body.entry.id).expect(200);
  assert.equal(w.body.promoted.length, 1);
  await a[0].agent.post('/api/participant/teams/CT/captain').send({ email: 'a1@example.com' }).expect(200);
  await a[0].agent.post('/api/participant/teams/CT/leave').send({}).expect(200);
  // re-entry by new captain -> new ID, waiting
  const again = await a[1].agent.post('/api/participant/events/CT/entries').send({}).expect(400); // only 2 members now
  // notice counts: each member of Second got waitlisted + promoted exactly once
  for (const m of a.slice(3, 6)) {
    const ns = await Notice.find({ recipient: m.user.id }).lean();
    const acts = ns.map((n) => n.action).filter((x) => x.startsWith('entry_'));
    assert.deepEqual(acts.sort(), ['entry_promoted', 'entry_waitlisted']);
  }
  // history for a0 keeps original roster and captain
  const h = await a[0].agent.get('/api/participant/entries').expect(200);
  assert.equal(h.body.entries[0].captain.email, 'a0@example.com');
  assert.equal(h.body.entries[0].roster.length, 3);
  assert.equal(h.body.entries[0].status, 'withdrawn');
});

test('P14 one clock advance crossing several closings expires all, dated, one notice each; confirmations stand', async () => {
  await makeEvent({ code: 'K1', capacity: 1, closingAt: plusMinutes(clock, 60) });
  await makeEvent({ code: 'K2', capacity: 1, closingAt: plusMinutes(clock, 120) });
  await makeEvent({ code: 'K3', format: 'Competition', capacity: 3, closingAt: plusMinutes(clock, 180) });
  const p = await makeParticipant('P', 'p@example.com', 'A');
  const q = await makeParticipant('Q', 'q@example.com', 'A');
  const r = await makeParticipant('R', 'r@example.com', 'A');
  await register(p.agent, 'K1').expect(201);
  await register(p.agent, 'K2').expect(201);
  const qw1 = (await register(q.agent, 'K1').expect(201)).body.entry;
  const qw2 = (await register(q.agent, 'K2').expect(201)).body.entry;
  await formTeam(q.agent, 'K3', 'QT').expect(201);
  const inv = await invite(q.agent, 'K3', 'r@example.com').expect(201);
  await advance('2026-12-20T13:30', 200);
  for (const id of [qw1.id, qw2.id]) {
    const e = await Entry.findById(id).lean();
    assert.equal(e.status, 'expired');
    assert.equal(e.active, false);
  }
  const expInv = await Invitation.findById(inv.body.invitation.id).lean();
  assert.equal(expInv.status, 'expired');
  assert.equal(expInv.outcomeAt.toISOString(), plusMinutes(clock, 180).toISOString());
  assert.equal((await Entry.findById(qw1.id).lean()).expiredAt.toISOString(), plusMinutes(clock, 60).toISOString());
  assert.equal((await Entry.findById(qw2.id).lean()).expiredAt.toISOString(), plusMinutes(clock, 120).toISOString());
  assert.equal(await Entry.countDocuments({ status: 'confirmed' }), 2);
  const qn = await Notice.find({ recipient: q.user.id, action: 'entry_waitlist_expired' }).lean();
  assert.equal(qn.length, 2);
  const rn = await Notice.find({ recipient: r.user.id }).lean();
  assert.deepEqual(rn.map((n) => n.action).sort(), ['invitation_expired', 'invitation_received']);
  // advancing again generates nothing more
  const before = await snapshotCounts();
  await advance('2026-12-20T14:00', 200);
  assert.deepEqual(await snapshotCounts(), before);
  // allowance still counts closed confirmations
  const h = await p.agent.get('/api/participant/entries').expect(200);
  assert.equal(h.body.allowance.confirmed, 2);
  // backwards / same clock rejected
  await advance('2026-12-20T14:00', 409);
});

test('P33 fresh entry after withdrawal gets new ID and no former priority', async () => {
  await makeEvent({ code: 'FR', capacity: 1 });
  const a = await makeParticipant('A', 'a@example.com', 'A');
  const b = await makeParticipant('B', 'b@example.com', 'B');
  const c = await makeParticipant('C', 'c@example.com', 'B');
  await register(a.agent, 'FR').expect(201);
  const bw = (await register(b.agent, 'FR').expect(201)).body.entry;
  const cw = (await register(c.agent, 'FR').expect(201)).body.entry;
  await withdraw(b.agent, bw.id).expect(200);
  const bw2 = (await register(b.agent, 'FR').expect(201)).body.entry;
  assert.notEqual(bw2.id, bw.id);
  const l = await b.agent.get('/api/participant/entries').expect(200);
  const cur = l.body.entries.find((x) => x.id === bw2.id);
  assert.equal(cur.queuePosition, 2);
  // C-division beats earlier B entrants
  const d = await makeParticipant('D', 'd@example.com', 'C');
  const dw = (await register(d.agent, 'FR').expect(201)).body.entry;
  const dl = await d.agent.get('/api/participant/entries').expect(200);
  assert.equal(dl.body.entries.find((x) => x.id === dw.id).queuePosition, 1);
  // public details shows vacancies/queue
  const det = await request(app).get('/api/events/FR').expect(200);
  assert.equal(det.body.event.registration.queueSize, 3);
  assert.equal(det.body.event.registration.vacancies, 0);
});

test('P12 notices: cannot mark others read; read state persists across logins', async () => {
  await makeEvent({ code: 'NT', capacity: 2 });
  const a = await makeParticipant('A', 'a@example.com', 'A');
  const b = await makeParticipant('B', 'b@example.com', 'A');
  await register(a.agent, 'NT').expect(201);
  const an = await a.agent.get('/api/participant/notices').expect(200);
  assert.equal(an.body.unreadCount, 1);
  const id = an.body.notices[0].id;
  await b.agent.post(`/api/participant/notices/${id}/read`).send({}).expect(404);
  await a.agent.post(`/api/participant/notices/${id}/read`).send({}).expect(200);
  await a.agent.post('/api/auth/logout').send({});
  const { agent } = await loginAgent('a@example.com', 'ParticipantPass1!');
  const again = await agent.get('/api/participant/notices').expect(200);
  assert.equal(again.body.unreadCount, 0);
});

test('P35 entry before opening and in drafts rejected; workshop cannot form team; competition needs team', async () => {
  await makeEvent({ code: 'UP1', openingAt: plusMinutes(clock, 60), closingAt: plusMinutes(clock, 600) });
  await makeEvent({ code: 'WSX' });
  await makeEvent({ code: 'CPX', format: 'Competition' });
  await Event.create({ code: 'DRFX', title: 't', description: 'd', format: 'Workshop', capacity: 3, fee: 0, openingAt: minusMinutes(clock, 60), closingAt: plusMinutes(clock, 600), owner: await ownerId(), published: false });
  const a = await makeParticipant('A', 'a@example.com', 'A');
  const before = await snapshotCounts();
  await register(a.agent, 'UP1').expect(409);
  await register(a.agent, 'DRFX').expect(404);
  await register(a.agent, 'NOPE').expect(404);
  await formTeam(a.agent, 'WSX', 'T').expect(400);
  await formTeam(a.agent, 'UP1', 'T').expect(400);
  await register(a.agent, 'CPX').expect(404);
  await formTeam(a.agent, 'CPX', '   ').expect(400);
  await withdraw(a.agent, 'garbage').expect(404);
  assert.deepEqual(await snapshotCounts(), before);
});
