import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { createApp } from '../app.js';
import { Event } from '../models/Event.js';
import { ConstraintLock } from '../models/ConstraintLock.js';
import { User } from '../models/User.js';
import { FestivalConfig, FESTIVAL_CONFIG_ID } from '../models/FestivalConfig.js';
import { seedDatabase } from '../seed/seed.js';
import {
  compareCodeDesc,
  deriveState,
  exceedsSameFeeCompetitionLimit,
  paginate,
  sortByClosingAscWithCodeDesc,
  sortPublicEvents,
  windowsOverlap,
} from '../lib/eventRules.js';
import {
  dateStringToStartDate,
  formatFestivalDates,
  formatPakistanDate,
  formatPakistanDateTime,
  getFestivalLastDate,
  parseDateOnly,
  parsePakistanDateTime,
  toPakistanInputValue,
} from '../lib/time.js';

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
    {
      name: 'Ayesha Khan',
      email: 'organizer1@festival.local',
      password: 'OrganizerPass1!',
    },
    {
      name: 'Bilal Ahmed',
      email: 'organizer2@festival.local',
      password: 'OrganizerPass2!',
    },
  ],
};

let mongod;
let config;
let app;

before(async () => {
  mongod = await MongoMemoryServer.create();
  config = loadConfig({
    nodeEnv: 'test',
    port: 0,
    mongoUri: mongod.getUri('ut_edgecases_test'),
    sessionSecret: 'edge-case-session-secret-long-enough-for-tests',
    profileId: 'P12',
  });
  await connectDb(config.mongoUri);
  app = createApp(config, { serveClient: false });
});

beforeEach(async () => {
  await seedDatabase(config, { reset: true, seedOptions });
});

after(async () => {
  try {
    if (app?.locals?.sessionStore) await app.locals.sessionStore.close();
  } finally {
    await disconnectDb();
    if (mongod) await mongod.stop();
  }
});

async function loginAgent(email, password) {
  const agent = request.agent(app);
  const response = await agent.post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200, response.text);
  return agent;
}

function eventBody(overrides = {}) {
  return {
    code: 'EDGE01',
    title: 'Edge Case Workshop',
    description: 'A valid event description for edge case testing.',
    format: 'Workshop',
    capacity: 10,
    fee: 0,
    openingAt: '2026-12-28T10:00',
    closingAt: '2026-12-29T10:00',
    ...overrides,
  };
}

async function createDraft(agent, overrides = {}) {
  const response = await agent.post('/api/organizer/events').send(eventBody(overrides));
  assert.equal(response.status, 201, response.text);
  return response.body.event;
}

function publish(agent, code) {
  return agent.post(`/api/organizer/events/${code}/publish`);
}

async function stateCounts() {
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const dashboard = await admin.get('/api/admin/dashboard').expect(200);
  return dashboard.body.eventTotals;
}

// ---------------------------------------------------------------------------
// Pure rule/time edge cases
// ---------------------------------------------------------------------------

test('PKT time parsing accepts only whole minutes and formats midnight/date boundaries', () => {
  const parsed = parsePakistanDateTime('2026-12-20T00:00', 'Test time');
  assert.equal(parsed.toISOString(), '2026-12-19T19:00:00.000Z');
  assert.equal(formatPakistanDateTime(parsed), '20 Dec 2026, 00:00 PKT');
  assert.equal(toPakistanInputValue(parsed), '2026-12-20T00:00');

  assert.equal(
    parsePakistanDateTime('2026-12-20T10:00:00', 'Test time').toISOString(),
    '2026-12-20T05:00:00.000Z',
  );
  assert.equal(
    parsePakistanDateTime('2026-12-20T10:00:00.000Z', 'Test time').toISOString(),
    '2026-12-20T10:00:00.000Z',
  );
  assert.equal(
    parsePakistanDateTime('2026-12-20T10:00:00+05:00', 'Test time').toISOString(),
    '2026-12-20T05:00:00.000Z',
  );

  for (const bad of [
    '2026-12-20T10:00:30',
    '2026-12-20T10:00:00.001Z',
    '2026-12-20T10:00:00.123+05:00',
    '2026-02-30T10:00',
    '2026-13-01T10:00',
    '2026-12-20T24:00',
    '2026-12-20T10:60',
    '2026-12-20',
    '',
    '   ',
    null,
    123,
  ]) {
    assert.throws(() => parsePakistanDateTime(bad, 'Test time'), undefined, String(bad));
  }

  // Leap-day and month/year festival range formatting.
  assert.equal(parseDateOnly('2028-02-29'), '2028-02-29');
  assert.equal(getFestivalLastDate('2028-02-29'), '2028-03-02');
  assert.equal(formatFestivalDates('2026-12-31'), '31 Dec 2026 – 2 Jan 2027');
  assert.equal(formatFestivalDates('2027-01-31'), '31 Jan – 2 Feb 2027');
  assert.equal(formatPakistanDate('2027-01-03'), '3 Jan 2027');
  assert.equal(
    dateStringToStartDate('2027-01-03').toISOString(),
    '2027-01-02T19:00:00.000Z',
  );
});

test('state derivation is exact at opening and closing and drafts never have a public state', () => {
  const opening = new Date('2026-12-20T10:00:00.000Z');
  const closing = new Date('2026-12-20T11:00:00.000Z');
  const event = { published: true, openingAt: opening, closingAt: closing };

  assert.equal(deriveState(event, new Date(opening.getTime() - 60_000)), 'Upcoming');
  assert.equal(deriveState(event, opening), 'Open');
  assert.equal(deriveState(event, new Date(closing.getTime() - 60_000)), 'Open');
  assert.equal(deriveState(event, closing), 'Closed');
  assert.equal(deriveState({ ...event, published: false }, opening), 'Draft');
});

test('sorting uses plain-text code ties, explicit sorts replace state grouping, and pagination is bounded', () => {
  const clock = new Date('2026-12-20T10:00:00.000Z');
  const make = (code, overrides = {}) => ({
    code,
    title: code,
    format: 'Workshop',
    fee: 0,
    published: true,
    openingAt: new Date('2026-12-19T10:00:00.000Z'),
    closingAt: new Date('2026-12-21T10:00:00.000Z'),
    ...overrides,
  });

  const events = [
    make('A2', { fee: 500, closingAt: new Date('2026-12-21T10:00:00.000Z') }),
    make('A10', { fee: 500, closingAt: new Date('2026-12-21T10:00:00.000Z') }),
    make('B1', { fee: 0, closingAt: new Date('2026-12-22T10:00:00.000Z') }),
  ];

  assert.deepEqual(
    sortPublicEvents(events, clock, 'fee_asc').map((event) => event.code),
    ['B1', 'A2', 'A10'],
  );
  assert.deepEqual(
    sortPublicEvents(events, clock, 'fee_desc').map((event) => event.code),
    ['A2', 'A10', 'B1'],
  );
  assert.deepEqual(
    sortPublicEvents(events, clock, 'closing_asc').map((event) => event.code),
    ['A2', 'A10', 'B1'],
  );
  assert.deepEqual(
    sortByClosingAscWithCodeDesc(events).map((event) => event.code),
    ['A2', 'A10', 'B1'],
  );
  assert.deepEqual(['A10', 'A2', 'B1'].sort(compareCodeDesc), ['B1', 'A2', 'A10']);

  assert.deepEqual(paginate([1, 2, 3], 99, 6).items, []);
  assert.equal(paginate([1, 2, 3], 99, 6).totalItems, 3);
  assert.equal(paginate([1, 2, 3], 1, 6).totalPages, 1);
});

test('same-fee sweep handles nested, touching, spanning and identical windows', () => {
  const at = (hour) => new Date(`2026-12-20T${String(hour).padStart(2, '0')}:00:00.000Z`);
  const win = (code, start, end) => ({ code, openingAt: at(start), closingAt: at(end) });

  assert.equal(windowsOverlap(win('A', 10, 12), win('B', 12, 14)), false);
  assert.equal(windowsOverlap(win('A', 10, 12), win('B', 11, 13)), true);

  const a = win('A', 10, 14);
  const b = win('B', 11, 13);
  const c = win('C', 9, 15);
  assert.equal(exceedsSameFeeCompetitionLimit(c, [a, b]), true);
  assert.equal(exceedsSameFeeCompetitionLimit(win('D', 14, 16), [a, b]), false);
  assert.equal(exceedsSameFeeCompetitionLimit(win('E', 8, 10), [a, b]), false);
  assert.equal(exceedsSameFeeCompetitionLimit(win('F', 13, 15), [a, b]), false);
  assert.equal(
    exceedsSameFeeCompetitionLimit(win('G', 10, 12), [win('H', 10, 12), win('I', 10, 12)]),
    true,
  );
});

// ---------------------------------------------------------------------------
// Public registration, sign-in and profile
// ---------------------------------------------------------------------------

test('public registration enforces participant-only role, field validation and normalized uniqueness', async () => {
  const valid = {
    name: '  New Participant  ',
    email: '  New.Participant@Example.COM ',
    password: 'Secret123!',
    university: '  Example University  ',
    academicDivision: ' b ',
  };

  const created = await request(app).post('/api/auth/register').send(valid).expect(201);
  assert.equal(created.body.user.role, 'participant');
  assert.equal(created.body.user.name, 'New Participant');
  assert.equal(created.body.user.email, 'new.participant@example.com');
  assert.equal(created.body.user.university, 'Example University');
  assert.equal(created.body.user.academicDivision, 'B');
  assert.equal(created.body.user.passwordHash, undefined);
  assert.equal((await request(app).get('/api/auth/me')).body.user, null);

  // Role escalation and malformed bodies.
  for (const role of ['organizer', 'judge', 'admin', 'Participant', ' participant ']) {
    await request(app)
      .post('/api/auth/register')
      .send({ ...valid, email: `role-${role.replace(/\s/g, '')}@example.com`, role })
      .expect(400);
  }
  for (const body of [
    { ...valid, name: '   ', email: 'a1@example.com' },
    { ...valid, email: 'not-an-email', name: 'A' },
    { ...valid, email: 'a2@example.com', password: '12345' },
    { ...valid, email: 'a3@example.com', password: 'x'.repeat(129) },
    { ...valid, email: 'a4@example.com', university: '   ' },
    { ...valid, email: 'a5@example.com', academicDivision: 'D' },
    { ...valid, email: 'a6@example.com', academicDivision: '' },
    { ...valid, email: 'a7@example.com', academicDivision: null },
    { name: 'No Email', password: 'Secret123!', university: 'U', academicDivision: 'A' },
    [],
    null,
  ]) {
    const response = await request(app).post('/api/auth/register').send(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.ok(response.body.message);
  }

  // Password boundaries are accepted.
  await request(app)
    .post('/api/auth/register')
    .send({ ...valid, email: 'minpass@example.com', password: '123456' })
    .expect(201);
  await request(app)
    .post('/api/auth/register')
    .send({ ...valid, email: 'maxpass@example.com', password: 'x'.repeat(128) })
    .expect(201);

  // Duplicate after trim/lowercase, including against seeded roles.
  for (const email of [
    ' NEW.PARTICIPANT@example.com ',
    'participant@example.com',
    'ADMIN@festival.local',
    'organizer1@festival.local',
    'JUDGE@festival.local',
  ]) {
    const response = await request(app).post('/api/auth/register').send({ ...valid, email });
    assert.equal(response.status, 409, email);
    assert.match(response.body.message, /already exists/i);
  }
});

test('sign-in normalizes email, rejects bad credentials, and logout invalidates the old cookie', async () => {
  const agent = request.agent(app);
  const login = await agent
    .post('/api/auth/login')
    .send({ email: '  ORGANIZER1@Festival.Local ', password: 'OrganizerPass1!' })
    .expect(200);
  assert.equal(login.body.user.role, 'organizer');
  assert.equal(login.body.user.passwordHash, undefined);

  const cookie = login.headers['set-cookie']?.find((value) => value.startsWith('utf.sid='));
  assert.ok(cookie, 'session cookie is set');

  for (const body of [
    { email: '', password: 'whatever' },
    { email: 'organizer1@festival.local', password: '' },
    { email: 123, password: 'whatever' },
    { password: 'whatever' },
    {},
    [],
  ]) {
    const response = await request(app).post('/api/auth/login').send(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  for (const body of [
    { email: 'organizer1@festival.local', password: 'wrong' },
    { email: 'nobody@festival.local', password: 'whatever' },
  ]) {
    const response = await request(app).post('/api/auth/login').send(body);
    assert.equal(response.status, 401, JSON.stringify(body));
    assert.match(response.body.message, /invalid email or password/i);
  }

  const me = await agent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.email, 'organizer1@festival.local');
  await agent.post('/api/auth/logout').expect(200);
  assert.equal((await agent.get('/api/auth/me')).body.user, null);
  await agent.get('/api/organizer/dashboard').expect(401);

  // Reusing the pre-logout cookie cannot restore the destroyed server session.
  const oldCookie = await request(app)
    .get('/api/auth/me')
    .set('Cookie', cookie.split(';')[0])
    .expect(200);
  assert.equal(oldCookie.body.user, null);
  await request(app)
    .get('/api/organizer/dashboard')
    .set('Cookie', cookie.split(';')[0])
    .expect(401);
});

test('profile edits are participant-only and strictly limited to name and university', async () => {
  const participant = await loginAgent('participant@example.com', 'ParticipantPass1!');
  const before = await participant.get('/api/profile').expect(200);

  const updated = await participant
    .patch('/api/profile')
    .send({ name: '  Updated Name  ', university: '  Updated University  ' })
    .expect(200);
  assert.equal(updated.body.user.name, 'Updated Name');
  assert.equal(updated.body.user.university, 'Updated University');
  assert.equal(updated.body.user.email, before.body.user.email);
  assert.equal(updated.body.user.academicDivision, before.body.user.academicDivision);
  assert.equal(updated.body.user.role, 'participant');
  assert.equal(updated.body.user.passwordHash, undefined);

  const preserved = await User.findById(before.body.user.id).lean();
  for (const body of [
    {},
    { email: 'changed@example.com' },
    { academicDivision: 'B' },
    { role: 'admin' },
    { name: 'Valid Name', email: 'changed@example.com' },
    { name: '   ' },
    { university: '   ' },
    { name: 'x'.repeat(101) },
    { university: 'x'.repeat(151) },
    { name: 123 },
    { university: null },
    { constructor: 'x' },
    { __proto__: { name: 'polluted' } },
  ]) {
    const response = await participant.patch('/api/profile').send(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }

  const after = await User.findById(before.body.user.id).lean();
  assert.equal(after.name, preserved.name);
  assert.equal(after.email, preserved.email);
  assert.equal(after.university, preserved.university);
  assert.equal(after.academicDivision, preserved.academicDivision);
  assert.equal(after.role, 'participant');

  for (const [email, password] of [
    ['organizer1@festival.local', 'OrganizerPass1!'],
    ['judge@festival.local', 'JudgePass1!'],
    ['admin@festival.local', 'AdminPass1!'],
  ]) {
    const agent = await loginAgent(email, password);
    await agent.get('/api/profile').expect(403);
    await agent.patch('/api/profile').send({ name: 'Nope' }).expect(403);
  }
  await request(app).get('/api/profile').expect(401);
  await request(app).patch('/api/profile').send({ name: 'Nope' }).expect(401);
});

// ---------------------------------------------------------------------------
// Event creation, validation and editing
// ---------------------------------------------------------------------------

test('event creation rejects every invalid boundary and preserves existing records', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const beforeCount = await Event.countDocuments({});

  const invalid = [
    { code: 'lower1' },
    { code: 'BAD-1' },
    { code: 'BAD_1' },
    { code: ' BAD 1 ' },
    { code: '   ' },
    { code: 123 },
    { code: null },
    { title: '   ' },
    { title: 123 },
    { title: 'x'.repeat(201) },
    { description: '   ' },
    { description: 'x'.repeat(5001) },
    { format: 'Seminar' },
    { format: 'workshop' },
    { capacity: 0 },
    { capacity: 31 },
    { capacity: 1.5 },
    { capacity: '10' },
    { capacity: null },
    { fee: -1 },
    { fee: 4501 },
    { fee: 10.5 },
    { fee: '0' },
    { fee: null },
    { openingAt: '2026-12-30T10:00', closingAt: '2026-12-29T10:00' },
    { openingAt: '2026-12-29T10:00', closingAt: '2026-12-29T10:00' },
    { openingAt: '2026-12-29T10:00:30' },
    { openingAt: '2026-02-30T10:00' },
    { closingAt: '2027-01-03T00:00' },
    { closingAt: '2027-01-02T23:59', openingAt: '2027-01-03T00:00' },
    { openingAt: 'not-a-date' },
  ];

  for (const [index, overrides] of invalid.entries()) {
    const response = await organizer
      .post('/api/organizer/events')
      .send(eventBody({ code: `BAD${String(index).padStart(3, '0')}`, ...overrides }));
    assert.equal(response.status, 400, `case ${index}: ${response.text}`);
    assert.ok(response.body.message);
  }
  assert.equal(await Event.countDocuments({}), beforeCount);

  // Boundary values are accepted, and the code is trimmed/uppercased only by validation.
  const low = await createDraft(organizer, {
    code: ' LOW01 ',
    capacity: 1,
    fee: 0,
    openingAt: '2027-01-02T22:00',
    closingAt: '2027-01-02T23:59',
  });
  assert.equal(low.code, 'LOW01');
  assert.equal(low.state, 'Draft');
  const high = await createDraft(organizer, {
    code: 'HIGH01',
    capacity: 30,
    fee: 4500,
    openingAt: '2027-01-02T22:00',
    closingAt: '2027-01-02T23:59',
  });
  assert.equal(high.capacity, 30);
  assert.equal(high.fee, 4500);

  // Unknown client fields never change the draft/owner invariants.
  const ignored = await createDraft(organizer, {
    code: 'IGNORE1',
    published: true,
    owner: '000000000000000000000000',
    state: 'Open',
    createdAt: '2000-01-01T00:00:00.000Z',
  });
  assert.equal(ignored.published, false);
  assert.equal(ignored.state, 'Draft');
  const stored = await Event.findOne({ code: 'IGNORE1' }).lean();
  assert.equal(String(stored.owner), String((await User.findOne({ email: 'organizer1@festival.local' }))._id));

  // Duplicate codes are rejected across organizers and leave the original intact.
  await organizer.post('/api/organizer/events').send(eventBody({ code: 'IGNORE1' })).expect(409);
  const other = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  await other.post('/api/organizer/events').send(eventBody({ code: 'IGNORE1' })).expect(409);
  assert.equal(await Event.countDocuments({ code: 'IGNORE1' }), 1);
});

test('event edits enforce immutable code, field allowlist, atomic rejection and post-opening lock', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const draft = await createDraft(organizer, { code: 'EDIT01' });
  const before = await Event.findOne({ code: 'EDIT01' }).lean();

  for (const body of [
    {},
    { code: 'EDIT02' },
    { code: 123 },
    { owner: '000000000000000000000000' },
    { published: true },
    { state: 'Open' },
    { id: 'x' },
    { unknown: true },
    { title: '   ' },
    { description: '   ' },
    { format: 'Seminar' },
    { capacity: 0 },
    { fee: 4501 },
    { closingAt: '2027-01-03T00:00' },
    { openingAt: '2026-12-29T10:00', closingAt: '2026-12-29T10:00' },
  ]) {
    const response = await organizer.patch('/api/organizer/events/EDIT01').send(body);
    assert.ok([400, 409].includes(response.status), JSON.stringify(body));
  }

  // A valid field combined with an invalid one must not partially apply.
  await organizer
    .patch('/api/organizer/events/EDIT01')
    .send({ title: 'Should Not Apply', fee: 99999 })
    .expect(400);
  const preserved = await Event.findOne({ code: 'EDIT01' }).lean();
  assert.equal(preserved.title, before.title);
  assert.equal(preserved.fee, before.fee);
  assert.equal(preserved.code, 'EDIT01');
  assert.equal(preserved.published, false);

  // Same code plus a real field is allowed; the code itself is immutable.
  const sameCode = await organizer
    .patch('/api/organizer/events/EDIT01')
    .send({ code: 'EDIT01', title: 'Allowed Edit', capacity: 12 })
    .expect(200);
  assert.equal(sameCode.body.event.title, 'Allowed Edit');
  assert.equal(sameCode.body.event.capacity, 12);

  // Drafts can be rescheduled even after their opening passed, but cannot publish then.
  await organizer
    .patch('/api/organizer/events/EDIT01')
    .send({ openingAt: '2026-12-19T10:00', closingAt: '2026-12-19T12:00' })
    .expect(200);
  await publish(organizer, 'EDIT01').then((response) => assert.equal(response.status, 409));

  // Publish a future draft, then move the clock to its opening to lock all but text.
  await organizer
    .patch('/api/organizer/events/EDIT01')
    .send({ openingAt: '2026-12-28T10:00', closingAt: '2026-12-29T10:00' })
    .expect(200);
  await publish(organizer, 'EDIT01').expect(200);
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-28T10:00' }).expect(200);

  const locked = await Event.findOne({ code: 'EDIT01' }).lean();
  for (const body of [
    { capacity: 20 },
    { fee: 100 },
    { format: 'Competition' },
    { openingAt: '2026-12-28T11:00' },
    { closingAt: '2026-12-30T10:00' },
    { title: 'Allowed Title', capacity: 20 },
    { title: '   ' },
    { description: '   ' },
  ]) {
    const response = await organizer.patch('/api/organizer/events/EDIT01').send(body);
    assert.ok([400, 409].includes(response.status), JSON.stringify(body));
  }
  const afterLockedRejects = await Event.findOne({ code: 'EDIT01' }).lean();
  assert.equal(afterLockedRejects.title, locked.title);
  assert.equal(afterLockedRejects.capacity, locked.capacity);
  assert.equal(afterLockedRejects.fee, locked.fee);
  assert.equal(afterLockedRejects.format, locked.format);

  const textEdit = await organizer
    .patch('/api/organizer/events/EDIT01')
    .send({ title: 'Opened Title Edit', description: 'Opened description edit.' })
    .expect(200);
  assert.equal(textEdit.body.event.title, 'Opened Title Edit');
  assert.equal(textEdit.body.event.state, 'Open');
  await publish(organizer, 'EDIT01').then((response) => assert.equal(response.status, 409));
  await organizer
    .post('/api/organizer/events/EDIT01/unpublish')
    .then((response) => assert.equal(response.status, 409));
});

test('event ownership, draft visibility and invalid codes are rejected consistently', async () => {
  const owner = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const other = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const judge = await loginAgent('judge@festival.local', 'JudgePass1!');
  const participant = await loginAgent('participant@example.com', 'ParticipantPass1!');

  // DRF801 is owned by organizer1 and is a draft.
  await owner.get('/api/organizer/events/DRF801').expect(200);
  await owner.get('/api/events/DRF801').expect(200);
  await admin.get('/api/events/DRF801').expect(200);
  for (const agent of [other, judge, participant]) {
    await agent.get('/api/events/DRF801').expect(403);
  }
  await request(app).get('/api/events/DRF801').expect(403);
  for (const agent of [other, admin, judge, participant]) {
    await agent.get('/api/organizer/events/DRF801').then((response) =>
      assert.ok([401, 403].includes(response.status), response.text),
    );
  }
  for (const agent of [other, admin, judge, participant]) {
    await agent
      .patch('/api/organizer/events/DRF801')
      .send({ title: 'Hijack' })
      .then((response) => assert.ok([401, 403].includes(response.status), response.text));
    await agent
      .post('/api/organizer/events/DRF801/publish')
      .then((response) => assert.ok([401, 403].includes(response.status), response.text));
    await agent
      .post('/api/organizer/events/DRF801/unpublish')
      .then((response) => assert.ok([401, 403].includes(response.status), response.text));
  }
  const unchanged = await Event.findOne({ code: 'DRF801' }).lean();
  assert.equal(unchanged.title, 'Campus Sustainability Dashboard');
  assert.equal(unchanged.published, false);

  for (const code of ['abc', 'A-B', 'ZZZ999', 'DRF801X', '%20']) {
    await request(app).get(`/api/events/${encodeURIComponent(code)}`).then((response) =>
      assert.equal(response.status, 404, code),
    );
    await owner.get(`/api/organizer/events/${encodeURIComponent(code)}`).then((response) =>
      assert.equal(response.status, 404, code),
    );
  }

  // Drafts never appear in public lists or totals.
  const home = await request(app).get('/api/home').expect(200);
  assert.equal(home.body.totalPublishedEvents, 11);
  const all = await request(app).get('/api/events?page=1').expect(200);
  assert.equal(all.body.totalItems, 11);
  assert.ok(!all.body.items.some((event) => event.code.startsWith('DRF')));
  const searchDraft = await request(app).get('/api/events?search=DRF801').expect(200);
  assert.equal(searchDraft.body.totalItems, 0);
});

// ---------------------------------------------------------------------------
// Publish/unpublish and the same-fee competition limit
// ---------------------------------------------------------------------------

test('publish and unpublish obey opening time, publication status and ownership', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  await organizer.post('/api/organizer/events/CLS101/publish').expect(409);
  await organizer.post('/api/organizer/events/CLS101/unpublish').expect(409);
  await organizer.post('/api/organizer/events/DRF801/unpublish').expect(409);

  const draft = await createDraft(organizer, { code: 'PUB001' });
  assert.equal(draft.state, 'Draft');
  const published = await publish(organizer, 'PUB001').expect(200);
  assert.equal(published.body.event.published, true);
  assert.equal(published.body.event.state, 'Upcoming');
  await publish(organizer, 'PUB001').expect(409);

  const beforeUnpublish = await Event.findOne({ code: 'PUB001' }).lean();
  const unpublish = await organizer.post('/api/organizer/events/PUB001/unpublish').expect(200);
  assert.equal(unpublish.body.event.published, false);
  assert.equal(unpublish.body.event.state, 'Draft');
  const afterUnpublish = await Event.findOne({ code: 'PUB001' }).lean();
  assert.equal(afterUnpublish.title, beforeUnpublish.title);
  assert.equal(afterUnpublish.code, beforeUnpublish.code);
  await organizer.post('/api/organizer/events/PUB001/unpublish').expect(409);

  // Opening exactly at the stored clock is already too late to publish.
  await organizer
    .patch('/api/organizer/events/PUB001')
    .send({ openingAt: '2026-12-20T10:00', closingAt: '2026-12-20T12:00' })
    .expect(200);
  await publish(organizer, 'PUB001').expect(409);
  const stillDraft = await Event.findOne({ code: 'PUB001' }).lean();
  assert.equal(stillDraft.published, false);
});

test('same-fee competition limit is global, half-open, workshop-exempt and reversible', async () => {
  const one = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const two = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  const window = { openingAt: '2026-12-26T10:00', closingAt: '2026-12-27T10:00' };

  // Seed already has two open/overlapping fee-3000 competitions (19-22 Dec);
  // a third overlapping window (21 Dec) fails.
  const conflictWindow = { openingAt: '2026-12-21T10:00', closingAt: '2026-12-21T12:00' };
  await createDraft(one, {
    code: 'C3000A',
    format: 'Competition',
    fee: 3000,
    ...conflictWindow,
  });
  await publish(one, 'C3000A').then((response) => {
    assert.equal(response.status, 409);
    assert.match(response.body.message, /same entry fee/i);
  });
  assert.equal((await Event.findOne({ code: 'C3000A' }).lean()).published, false);

  // A third same-fee competition from another organizer also fails.
  await createDraft(two, {
    code: 'C3000B',
    format: 'Competition',
    fee: 3000,
    ...conflictWindow,
  });
  await publish(two, 'C3000B').then((response) => assert.equal(response.status, 409));

  // Workshops and different fees are exempt.
  await createDraft(one, { code: 'W3000', format: 'Workshop', fee: 3000, ...window });
  await publish(one, 'W3000').expect(200);
  await createDraft(one, { code: 'C3001', format: 'Competition', fee: 3001, ...window });
  await publish(one, 'C3001').expect(200);

  // Exactly two overlapping same-fee competitions are allowed, but a third
  // (including one nested or spanning) is rejected.
  const slot = { openingAt: '2026-12-29T10:00', closingAt: '2026-12-29T12:00' };
  await createDraft(one, { code: 'S777A', format: 'Competition', fee: 777, ...slot });
  await createDraft(one, { code: 'S777B', format: 'Competition', fee: 777, ...slot });
  await createDraft(one, {
    code: 'S777C',
    format: 'Competition',
    fee: 777,
    openingAt: '2026-12-29T09:00',
    closingAt: '2026-12-29T13:00',
  });
  await publish(one, 'S777A').expect(200);
  await publish(one, 'S777B').expect(200);
  await publish(one, 'S777C').then((response) => assert.equal(response.status, 409));

  // Touching endpoints do not overlap: the next window may start at closing.
  await createDraft(one, {
    code: 'S777D',
    format: 'Competition',
    fee: 777,
    openingAt: '2026-12-29T12:00',
    closingAt: '2026-12-29T14:00',
  });
  await publish(one, 'S777D').expect(200);

  // Unpublishing releases a slot for the rejected event.
  await one.post('/api/organizer/events/S777A/unpublish').expect(200);
  await publish(one, 'S777C').expect(200);
  assert.equal((await Event.findOne({ code: 'S777C' }).lean()).published, true);

  // Editing a published competition into a violation is rejected and atomic.
  await createDraft(one, {
    code: 'S888A',
    format: 'Competition',
    fee: 888,
    openingAt: '2026-12-27T10:00',
    closingAt: '2026-12-27T12:00',
  });
  await createDraft(one, {
    code: 'S888B',
    format: 'Competition',
    fee: 888,
    openingAt: '2026-12-27T11:00',
    closingAt: '2026-12-27T13:00',
  });
  await publish(one, 'S888A').expect(200);
  await publish(one, 'S888B').expect(200);
  await createDraft(one, {
    code: 'S999',
    format: 'Competition',
    fee: 999,
    openingAt: '2026-12-27T11:00',
    closingAt: '2026-12-27T12:00',
  });
  await publish(one, 'S999').expect(200);
  const beforeEdit = await Event.findOne({ code: 'S999' }).lean();
  const beforeCounts = await stateCounts();
  const editReject = await one
    .patch('/api/organizer/events/S999')
    .send({ fee: 888, openingAt: '2026-12-27T10:30', closingAt: '2026-12-27T11:30' })
    .expect(409);
  assert.match(editReject.body.message, /same entry fee/i);
  const afterEdit = await Event.findOne({ code: 'S999' }).lean();
  assert.equal(afterEdit.fee, beforeEdit.fee);
  assert.equal(new Date(afterEdit.openingAt).getTime(), new Date(beforeEdit.openingAt).getTime());
  assert.deepEqual(await stateCounts(), beforeCounts);

  // Changing format to Workshop releases the constraint; changing back re-applies it.
  await one
    .patch('/api/organizer/events/S999')
    .send({ format: 'Workshop', fee: 888 })
    .expect(200);
  await one
    .patch('/api/organizer/events/S999')
    .send({ format: 'Competition', fee: 888 })
    .expect(409);
});

test('concurrent same-fee publishes cannot exceed two open windows', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const window = { openingAt: '2026-12-28T10:00', closingAt: '2026-12-28T12:00' };

  await createDraft(organizer, { code: 'RACE01', format: 'Competition', fee: 1234, ...window });
  await publish(organizer, 'RACE01').expect(200);
  for (const code of ['RACE02', 'RACE03', 'RACE04', 'RACE05']) {
    await createDraft(organizer, { code, format: 'Competition', fee: 1234, ...window });
  }

  const responses = await Promise.all(
    ['RACE02', 'RACE03', 'RACE04', 'RACE05'].map((code) => publish(organizer, code)),
  );
  const statuses = responses.map((response) => response.status).sort();
  assert.deepEqual(
    statuses,
    [200, 409, 409, 409],
    responses.map((response) => `${response.status}:${response.body.message}`).join(' | '),
  );

  const published = await Event.countDocuments({
    published: true,
    format: 'Competition',
    fee: 1234,
  });
  assert.equal(published, 2);
});

test('concurrent clock advances stay monotonic and the shared lock is always released', async () => {
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const [first, second] = await Promise.all([
    admin.post('/api/admin/clock').send({ clockAt: '2026-12-21T10:00' }),
    admin.post('/api/admin/clock').send({ clockAt: '2026-12-20T10:05' }),
  ]);
  // Whichever request takes the lock first wins. If the later time lands
  // first, the earlier time is a backwards move and is rejected (200 + 409);
  // if the earlier time lands first, both are valid forward moves (200 + 200).
  // Either way the clock must end on the later time.
  assert.equal(first.status, 200);
  assert.ok([200, 409].includes(second.status), `unexpected status ${second.status}`);
  const festival = await request(app).get('/api/festival').expect(200);
  assert.equal(festival.body.festival.clockLocal, '2026-12-21T10:00');
  assert.equal(await ConstraintLock.countDocuments({}), 0);

  // A rejected publish must also release the lock cleanly.
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  await createDraft(organizer, {
    code: 'LOCKFAIL',
    format: 'Competition',
    fee: 3000,
    openingAt: '2026-12-21T11:00',
    closingAt: '2026-12-21T12:00',
  });
  await publish(organizer, 'LOCKFAIL').expect(409);
  assert.equal(await ConstraintLock.countDocuments({}), 0);
});

// ---------------------------------------------------------------------------
// Festival configuration and clock
// ---------------------------------------------------------------------------

test('festival settings validate title/date fields and reject changes that invalidate events', async () => {
  await FestivalConfig.updateOne(
    { _id: FESTIVAL_CONFIG_ID },
    { $set: { datesLocked: false } },
  );
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');

  for (const body of [
    {},
    { title: '   ' },
    { title: 'x'.repeat(121) },
    { firstDate: 'not-a-date' },
    { firstDate: '2027-1-3' },
    { firstDate: '2027-02-30' },
    { clockAt: '2026-12-21T10:00' },
    { unknown: true },
    [],
  ]) {
    const response = await admin.patch('/api/admin/festival').send(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }

  // The earliest valid first date is after the last seeded event closes.
  await admin.patch('/api/admin/festival').send({ firstDate: '2026-12-27' }).expect(409);
  const stillOld = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(stillOld.body.festival.firstDate, '2027-01-03');
  assert.equal(stillOld.body.festival.datesLocked, false);

  // A combined title + invalid date request is atomic.
  await admin
    .patch('/api/admin/festival')
    .send({ title: 'Should Not Apply', firstDate: '2026-12-27' })
    .expect(409);
  const atomic = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(atomic.body.festival.title, 'University Technology Festival');
  assert.equal(atomic.body.festival.firstDate, '2027-01-03');

  // A valid later date is accepted and the three-day range updates.
  const moved = await admin
    .patch('/api/admin/festival')
    .send({ title: '  Moved Festival  ', firstDate: '2026-12-28' })
    .expect(200);
  assert.equal(moved.body.festival.title, 'Moved Festival');
  assert.equal(moved.body.festival.firstDate, '2026-12-28');
  assert.equal(moved.body.festival.lastDate, '2026-12-30');
  assert.equal(moved.body.festival.festivalDatesLabel, '28–30 Dec 2026');

  // Same date is allowed even after locking; a different date is not.
  await admin.patch('/api/admin/festival').send({ firstDate: '2026-12-28' }).expect(200);
  await FestivalConfig.updateOne(
    { _id: FESTIVAL_CONFIG_ID },
    { $set: { datesLocked: true } },
  );
  await admin.patch('/api/admin/festival').send({ firstDate: '2026-12-29' }).expect(409);
  await admin.patch('/api/admin/festival').send({ title: 'Locked Title' }).expect(200);
});

test('clock advances only forward by whole minutes and crosses all boundaries consistently', async () => {
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');

  for (const body of [
    {},
    { clockAt: 'invalid' },
    { clockAt: '2026-12-20T10:00:30' },
    { clockAt: '2026-12-20T10:00:00.001Z' },
    { clockAt: '2026-12-20T10:00' },
    { clockAt: '2026-12-20T09:59' },
    { clockAt: '2026-12-20T05:00:00Z' },
    [],
  ]) {
    const response = await admin.post('/api/admin/clock').send(body);
    assert.ok([400, 409].includes(response.status), JSON.stringify(body));
  }
  const unchanged = await request(app).get('/api/festival').expect(200);
  assert.equal(unchanged.body.festival.clockLocal, '2026-12-20T10:00');

  // Offset input representing a later whole minute is accepted.
  const offsetAdvance = await admin
    .post('/api/admin/clock')
    .send({ clockAt: '2026-12-20T05:01:00Z' })
    .expect(200);
  assert.equal(offsetAdvance.body.festival.clockLocal, '2026-12-20T10:01');
  assert.equal(offsetAdvance.body.festival.clockLabel, '20 Dec 2026, 10:01 PKT');

  // Advance across many seed boundaries and check every surface agrees.
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-26T10:00' }).expect(200);
  const home = await request(app).get('/api/home').expect(200);
  const open = await request(app).get('/api/events?state=Open&page=1').expect(200);
  const upcoming = await request(app).get('/api/events?state=Upcoming&page=1').expect(200);
  const closed = await request(app).get('/api/events?state=Closed&page=1').expect(200);
  assert.equal(
    open.body.totalItems + upcoming.body.totalItems + closed.body.totalItems,
    home.body.totalPublishedEvents,
  );
  const adminDash = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(adminDash.body.festival.clockLocal, '2026-12-26T10:00');
  assert.equal(adminDash.body.eventTotals.Open, open.body.totalItems);
  assert.equal(adminDash.body.eventTotals.Upcoming, upcoming.body.totalItems);
  assert.equal(adminDash.body.eventTotals.Closed, closed.body.totalItems);
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const orgDash = await organizer.get('/api/organizer/dashboard').expect(200);
  assert.equal(orgDash.body.festival.clockLocal, '2026-12-26T10:00');
  const participant = await loginAgent('participant@example.com', 'ParticipantPass1!');
  const participantDash = await participant.get('/api/participant/dashboard').expect(200);
  assert.equal(participantDash.body.festival.clockLocal, '2026-12-26T10:00');
  assert.deepEqual(
    participantDash.body.openEvents.map((event) => event.code),
    open.body.items.map((event) => event.code),
  );

  // Advance to exactly an opening instant, then exactly a closing instant.
  await createDraft(organizer, {
    code: 'BOUND1',
    format: 'Workshop',
    openingAt: '2026-12-28T10:00',
    closingAt: '2026-12-29T10:00',
  });
  await publish(organizer, 'BOUND1').expect(200);

  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-28T09:59' }).expect(200);
  let detail = await request(app).get('/api/events/BOUND1').expect(200);
  assert.equal(detail.body.event.state, 'Upcoming');

  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-28T10:00' }).expect(200);
  detail = await request(app).get('/api/events/BOUND1').expect(200);
  assert.equal(detail.body.event.state, 'Open');
  assert.equal(detail.body.event.registrationState, 'Open');

  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-29T10:00' }).expect(200);
  detail = await request(app).get('/api/events/BOUND1').expect(200);
  assert.equal(detail.body.event.state, 'Closed');
});

test('first successful publication locks dates permanently; rejected publication does not', async () => {
  await FestivalConfig.updateOne(
    { _id: FESTIVAL_CONFIG_ID },
    { $set: { datesLocked: false } },
  );
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  // A rejected publish must not lock the dates.
  await createDraft(organizer, {
    code: 'LOCKNO',
    format: 'Competition',
    fee: 3000,
    openingAt: '2026-12-21T10:00',
    closingAt: '2026-12-21T12:00',
  });
  await publish(organizer, 'LOCKNO').expect(409);
  let dashboard = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(dashboard.body.festival.datesLocked, false);

  // A successful publish locks them.
  await createDraft(organizer, {
    code: 'LOCKYES',
    format: 'Workshop',
    openingAt: '2026-12-28T10:00',
    closingAt: '2026-12-28T12:00',
  });
  await publish(organizer, 'LOCKYES').expect(200);
  dashboard = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(dashboard.body.festival.datesLocked, true);
  await admin.patch('/api/admin/festival').send({ firstDate: '2026-12-29' }).expect(409);

  // Unpublishing does not unlock them.
  await organizer.post('/api/organizer/events/LOCKYES/unpublish').expect(200);
  dashboard = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(dashboard.body.festival.datesLocked, true);
  await admin.patch('/api/admin/festival').send({ firstDate: '2026-12-29' }).expect(409);
});

// ---------------------------------------------------------------------------
// Admin users
// ---------------------------------------------------------------------------

test('admin user creation and directory search enforce roles, uniqueness and validation', async () => {
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const baseline = await admin.get('/api/admin/users').expect(200);
  assert.deepEqual(baseline.body.accountTotals, {
    participant: 1,
    organizer: 2,
    judge: 1,
    admin: 1,
    total: 5,
  });

  const organizer = await admin
    .post('/api/admin/users')
    .send({
      name: '  Edge Organizer  ',
      email: '  EDGE.ORGANIZER@Example.COM ',
      password: 'OrganizerEdge1!',
      role: ' organizer ',
    })
    .expect(201);
  assert.equal(organizer.body.user.name, 'Edge Organizer');
  assert.equal(organizer.body.user.email, 'edge.organizer@example.com');
  assert.equal(organizer.body.user.role, 'organizer');
  assert.equal(organizer.body.user.passwordHash, undefined);

  const judge = await admin
    .post('/api/admin/users')
    .send({
      name: 'Edge Judge',
      email: 'edge.judge@example.com',
      password: 'JudgeEdge1!',
      role: 'judge',
    })
    .expect(201);
  assert.equal(judge.body.user.role, 'judge');

  for (const role of ['participant', 'admin', 'superuser', '', undefined, null, 1]) {
    const response = await admin
      .post('/api/admin/users')
      .send({
        name: 'Bad Role',
        email: `bad-${String(role)}@example.com`,
        password: 'Secret123!',
        role,
      });
    assert.equal(response.status, 400, String(role));
  }

  for (const body of [
    { name: '   ', email: 'noname@example.com', password: 'Secret123!', role: 'judge' },
    { name: 'x'.repeat(101), email: 'longname@example.com', password: 'Secret123!', role: 'judge' },
    { name: 'No Email', email: 'not-an-email', password: 'Secret123!', role: 'judge' },
    { name: 'Short', email: 'short@example.com', password: '12345', role: 'judge' },
    { name: 'Long', email: 'long@example.com', password: 'x'.repeat(129), role: 'judge' },
  ]) {
    const response = await admin.post('/api/admin/users').send(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }

  // Duplicate after trim/lowercase, including against participants/admins.
  for (const email of [
    ' EDGE.ORGANIZER@example.com ',
    'participant@example.com',
    'admin@festival.local',
    'JUDGE@festival.local',
  ]) {
    const response = await admin
      .post('/api/admin/users')
      .send({ name: 'Duplicate', email, password: 'Secret123!', role: 'organizer' });
    assert.equal(response.status, 409, email);
  }

  // Search + role filter are trimmed/case-insensitive and totals stay global.
  const byName = await admin.get('/api/admin/users?search=%20EDGE%20organizer%20').expect(200);
  assert.deepEqual(byName.body.users.map((user) => user.email), ['edge.organizer@example.com']);
  assert.equal(byName.body.totalItems, 1);
  assert.deepEqual(byName.body.accountTotals, {
    participant: 1,
    organizer: 3,
    judge: 2,
    admin: 1,
    total: 7,
  });
  const byEmail = await admin.get('/api/admin/users?search=EXAMPLE.COM').expect(200);
  assert.ok(byEmail.body.totalItems >= 3);
  const byRole = await admin.get('/api/admin/users?role=judge').expect(200);
  assert.equal(byRole.body.totalItems, 2);
  const combined = await admin
    .get('/api/admin/users?search=edge.judge&role=judge')
    .expect(200);
  assert.deepEqual(combined.body.users.map((user) => user.email), ['edge.judge@example.com']);
  const none = await admin.get('/api/admin/users?search=nobody&role=organizer').expect(200);
  assert.equal(none.body.totalItems, 0);
  assert.equal(none.body.accountTotals.total, 7);
  await admin.get('/api/admin/users?role=superuser').expect(400);

  // Created accounts can sign in with the intended roles.
  const orgAgent = await loginAgent('edge.organizer@example.com', 'OrganizerEdge1!');
  assert.equal((await orgAgent.get('/api/auth/me').expect(200)).body.user.role, 'organizer');
  const judgeAgent = await loginAgent('edge.judge@example.com', 'JudgeEdge1!');
  assert.equal((await judgeAgent.get('/api/judge/identity').expect(200)).body.user.role, 'judge');
  await judgeAgent.get('/api/organizer/dashboard').expect(403);
  await judgeAgent.get('/api/admin/dashboard').expect(403);
});

// ---------------------------------------------------------------------------
// Public catalog, home and details
// ---------------------------------------------------------------------------

test('public catalog validates every query parameter and excludes drafts', async () => {
  for (const query of [
    '?format=workshop',
    '?format=Seminar',
    '?state=Draft',
    '?state=open',
    '?sort=price',
    '?page=0',
    '?page=-1',
    '?page=1.5',
    '?page=abc',
    '?page=99999999999999999999',
    '?state=Open&state=Closed',
    '?search=a&search=b',
  ]) {
    const response = await request(app).get(`/api/events${query}`);
    assert.equal(response.status, 400, query);
    assert.ok(response.body.message);
  }

  const first = await request(app).get('/api/events').expect(200);
  assert.equal(first.body.totalItems, 11);
  assert.equal(first.body.page, 1);
  assert.equal(first.body.pageSize, 6);
  assert.equal(first.body.totalPages, 2);
  assert.equal(first.body.items.length, 6);
  assert.ok(first.body.items.every((event) => event.published && event.state !== 'Draft'));
  assert.ok(first.body.items.every((event) => event.detailsPath === `/events/${event.code}`));

  const second = await request(app).get('/api/events?page=2').expect(200);
  assert.equal(second.body.items.length, 5);
  assert.equal(second.body.totalItems, 11);
  const beyond = await request(app).get('/api/events?page=99').expect(200);
  assert.deepEqual(beyond.body.items, []);
  assert.equal(beyond.body.totalItems, 11);
  assert.equal(beyond.body.totalPages, 2);

  const empty = await request(app).get('/api/events?search=no-such-title').expect(200);
  assert.equal(empty.body.totalItems, 0);
  assert.deepEqual(empty.body.items, []);
  assert.equal(empty.body.totalPages, 0);

  const defaultOrder = await request(app).get('/api/events?page=1').expect(200);
  assert.deepEqual(
    defaultOrder.body.items.map((event) => event.state),
    ['Closed', 'Closed', 'Closed', 'Closed', 'Upcoming', 'Upcoming'],
  );

  const feeAsc = await request(app).get('/api/events?sort=fee_asc&page=1').expect(200);
  const fees = feeAsc.body.items.map((event) => event.fee);
  assert.deepEqual(fees, [...fees].sort((a, b) => a - b));
  const feeDesc = await request(app).get('/api/events?sort=fee_desc&page=1').expect(200);
  const descFees = feeDesc.body.items.map((event) => event.fee);
  assert.deepEqual(descFees, [...descFees].sort((a, b) => b - a));
});

test('search is a literal trimmed title substring and combines with format/state/sort', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  await createDraft(organizer, {
    code: 'RGX001',
    title: 'Regex (.*) Basics',
    format: 'Workshop',
    fee: 0,
    openingAt: '2026-12-29T10:00',
    closingAt: '2026-12-30T10:00',
  });
  await publish(organizer, 'RGX001').expect(200);

  const literal = await request(app).get('/api/events?search=%20%20.*%20%20').expect(200);
  assert.deepEqual(literal.body.items.map((event) => event.code), ['RGX001']);
  const regexLike = await request(app).get('/api/events?search=%5ERegex').expect(200);
  assert.equal(regexLike.body.totalItems, 0);
  const percent = await request(app).get('/api/events?search=%25').expect(200);
  assert.equal(percent.body.totalItems, 0);

  const combined = await request(app)
    .get('/api/events?search=LAB&format=Workshop&state=Closed&sort=closing_asc')
    .expect(200);
  assert.ok(combined.body.totalItems >= 1);
  assert.ok(combined.body.items.every((event) => event.format === 'Workshop' && event.state === 'Closed'));
  const noMatch = await request(app)
    .get('/api/events?search=LAB&format=Competition&state=Closed')
    .expect(200);
  assert.equal(noMatch.body.totalItems, 0);
});

test('home deadlines are the next three published closings, excluding drafts and exact-clock closings', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  await createDraft(organizer, {
    code: 'TIEB01',
    format: 'Workshop',
    openingAt: '2026-12-20T11:00',
    closingAt: '2026-12-20T12:00',
  });
  await createDraft(organizer, {
    code: 'TIEA01',
    format: 'Workshop',
    openingAt: '2026-12-20T11:00',
    closingAt: '2026-12-20T12:00',
  });
  await publish(organizer, 'TIEB01').expect(200);
  await publish(organizer, 'TIEA01').expect(200);

  const home = await request(app).get('/api/home').expect(200);
  assert.equal(home.body.totalPublishedEvents, 13);
  assert.deepEqual(
    home.body.deadlines.map((event) => event.code),
    ['TIEB01', 'TIEA01', 'OPN301'],
  );
  assert.ok(home.body.deadlines.every((event) => event.state !== 'Draft'));

  // A draft and an event closing exactly at the clock are never deadlines.
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-20T12:00' }).expect(200);
  const after = await request(app).get('/api/home').expect(200);
  assert.ok(!after.body.deadlines.some((event) => event.code === 'TIEB01' || event.code === 'TIEA01'));
  assert.equal(after.body.deadlines[0].code, 'OPN301');
});

test('event details expose every public field and the correct derived state', async () => {
  const detail = await request(app).get('/api/events/CMP401').expect(200);
  const event = detail.body.event;
  assert.equal(event.code, 'CMP401');
  assert.equal(event.title, 'AI Model Hackathon');
  assert.ok(event.description);
  assert.equal(event.format, 'Competition');
  assert.equal(event.capacity, 30);
  assert.equal(event.fee, 3000);
  assert.equal(event.organizerName, 'Bilal Ahmed');
  assert.equal(event.state, 'Open');
  assert.equal(event.registrationState, 'Open');
  assert.equal(event.openingLabel, '19 Dec 2026, 10:00 PKT');
  assert.equal(event.closingLabel, '22 Dec 2026, 10:00 PKT');
  assert.equal(event.detailsPath, '/events/CMP401');
  assert.equal(event.published, true);
  assert.equal(event.passwordHash, undefined);
});

// ---------------------------------------------------------------------------
// HTTP and security behavior
// ---------------------------------------------------------------------------

test('API errors are JSON, oversized/malformed bodies are rejected and headers are safe', async () => {
  const health = await request(app).get('/api/health').expect(200);
  assert.deepEqual(health.body, { status: 'ok' });
  assert.equal(health.headers['x-powered-by'], undefined);
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.ok(health.headers['x-frame-options']);
  assert.equal(health.headers['cache-control'], 'no-store');

  const missing = await request(app).get('/api/does-not-exist').expect(404);
  assert.match(missing.headers['content-type'], /application\/json/);
  assert.match(missing.body.message, /not found/i);

  const malformed = await request(app)
    .post('/api/auth/login')
    .set('Content-Type', 'application/json')
    .send('{"email":');
  assert.equal(malformed.status, 400);
  assert.match(malformed.body.message, /valid JSON/i);

  const oversized = await request(app)
    .post('/api/auth/login')
    .send({ email: `${'a'.repeat(110_000)}@example.com`, password: 'Secret123!' });
  assert.equal(oversized.status, 413);

  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  for (const [method, path] of [
    ['delete', '/api/organizer/events/CLS101'],
    ['delete', '/api/events/CLS101'],
    ['post', '/api/events/CLS101/book'],
    ['post', '/api/payments'],
    ['post', '/api/auth/verify-email'],
  ]) {
    const response = await request(app)[method](path).send({});
    assert.equal(response.status, 404, `${method} ${path}`);
  }
  assert.equal(await Event.countDocuments({ code: 'CLS101' }), 1);
  await organizer.get('/api/organizer/dashboard').expect(200);
});

// ---------------------------------------------------------------------------
// Concurrency and uniqueness
// ---------------------------------------------------------------------------

test('simultaneous duplicate registrations and event codes produce one winner', async () => {
  const registration = {
    name: 'Race Participant',
    email: 'race@example.com',
    password: 'RacePass1!',
    university: 'Race University',
    academicDivision: 'A',
  };
  const registrations = await Promise.all([
    request(app).post('/api/auth/register').send(registration),
    request(app).post('/api/auth/register').send({ ...registration, email: ' RACE@Example.com ' }),
  ]);
  assert.deepEqual(registrations.map((response) => response.status).sort(), [201, 409]);
  assert.equal(await User.countDocuments({ email: 'race@example.com' }), 1);

  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const body = eventBody({ code: 'RACECODE' });
  const creations = await Promise.all([
    organizer.post('/api/organizer/events').send(body),
    organizer.post('/api/organizer/events').send({ ...body, title: 'Second Race Event' }),
  ]);
  assert.deepEqual(creations.map((response) => response.status).sort(), [201, 409]);
  assert.equal(await Event.countDocuments({ code: 'RACECODE' }), 1);
});
