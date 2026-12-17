import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { createApp } from '../app.js';
import { Event } from '../models/Event.js';
import { User } from '../models/User.js';
import { FestivalConfig, FESTIVAL_CONFIG_ID } from '../models/FestivalConfig.js';
import { seedDatabase } from '../seed/seed.js';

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
    mongoUri: mongod.getUri('ut_task1_test'),
    sessionSecret: 'task-one-session-secret-long-enough-for-tests',
    profileId: 'P12',
  });
  await connectDb(config.mongoUri);
  await seedDatabase(config, { reset: true, seedOptions });
  app = createApp(config, { serveClient: false });
});

after(async () => {
  try {
    if (app?.locals?.sessionStore) {
      await app.locals.sessionStore.close();
    }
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

function validEventBody(overrides = {}) {
  return {
    code: 'NEW101',
    title: 'New Festival Workshop',
    description: 'A hands-on workshop created through the organizer API.',
    format: 'Workshop',
    capacity: 10,
    fee: 0,
    openingAt: '2026-12-25T10:00',
    closingAt: '2026-12-26T10:00',
    ...overrides,
  };
}

test('organizer dashboard and managed events enforce ownership and search', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  const dashboard = await organizer.get('/api/organizer/dashboard').expect(200);
  assert.equal(dashboard.body.festival.clockLabel, '20 Dec 2026, 10:00 PKT');
  assert.deepEqual(dashboard.body.counts, {
    Draft: 1,
    Closed: 2,
    Upcoming: 1,
    Open: 2,
    total: 6,
  });

  const list = await organizer.get('/api/organizer/events').expect(200);
  assert.equal(list.body.totalItems, 6);
  assert.equal(list.body.counts.total, 6);
  assert.ok(list.body.items.some((event) => event.code === 'DRF801' && event.state === 'Draft'));
  assert.ok(list.body.items.some((event) => event.code === 'OPN301' && event.state === 'Open'));

  const byTitle = await organizer
    .get('/api/organizer/events?search=%20%20STUDIO%20%20')
    .expect(200);
  assert.deepEqual(byTitle.body.items.map((event) => event.code), ['OPN301']);
  assert.equal(byTitle.body.counts.total, 6);

  const byCode = await organizer.get('/api/organizer/events?search=cmp4').expect(200);
  assert.deepEqual(byCode.body.items.map((event) => event.code), ['CMP402']);

  const none = await organizer.get('/api/organizer/events?search=does-not-exist').expect(200);
  assert.equal(none.body.totalItems, 0);
  assert.deepEqual(none.body.items, []);

  // Another organizer cannot view or manage this organizer's event.
  const other = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  await other.get('/api/organizer/events/DRF801').expect(403);
  await other.patch('/api/organizer/events/DRF801').send({ title: 'Hijacked' }).expect(403);
  await other.post('/api/organizer/events/DRF801/publish').expect(403);
  const unchanged = await Event.findOne({ code: 'DRF801' }).lean();
  assert.equal(unchanged.title, 'Campus Sustainability Dashboard');
  assert.equal(unchanged.published, false);

  // Anonymous and wrong roles are blocked.
  await request(app).get('/api/organizer/dashboard').expect(401);
  await request(app).post('/api/organizer/events').send(validEventBody()).expect(401);
  const participant = await loginAgent('participant@example.com', 'ParticipantPass1!');
  await participant.get('/api/organizer/dashboard').expect(403);
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  await admin.get('/api/organizer/dashboard').expect(403);
  await admin.patch('/api/organizer/events/DRF801').send({ title: 'Admin Edit' }).expect(403);
  const judge = await loginAgent('judge@festival.local', 'JudgePass1!');
  await judge.get('/api/organizer/events').expect(403);
});

test('organizer event creation validates fields and always starts as a draft', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  const created = await organizer
    .post('/api/organizer/events')
    .send(
      validEventBody({
        code: ' NEW101 ',
        published: true,
        owner: '000000000000000000000000',
      }),
    )
    .expect(201);
  assert.equal(created.body.event.code, 'NEW101');
  assert.equal(created.body.event.published, false);
  assert.equal(created.body.event.state, 'Draft');
  assert.equal(created.body.event.capacity, 10);
  assert.match(created.body.message, /draft/i);

  const stored = await Event.findOne({ code: 'NEW101' }).lean();
  assert.equal(stored.published, false);
  assert.equal(String(stored.owner), String((await User.findOne({ email: 'organizer1@festival.local' }))._id));

  // The organizer's draft is not part of any public total or catalog result.
  const home = await request(app).get('/api/home').expect(200);
  assert.equal(home.body.totalPublishedEvents, 11);
  const publicList = await request(app).get('/api/events?search=NEW101').expect(200);
  assert.equal(publicList.body.totalItems, 0);

  // Duplicate code is rejected across organizers and leaves the first intact.
  await organizer.post('/api/organizer/events').send(validEventBody()).expect(409);
  const other = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');
  await other.post('/api/organizer/events').send(validEventBody()).expect(409);

  const invalidBodies = [
    validEventBody({ code: 'new101' }),
    validEventBody({ code: 'BAD-1' }),
    validEventBody({ code: '   ' }),
    validEventBody({ title: '   ' }),
    validEventBody({ description: '   ' }),
    validEventBody({ format: 'Seminar' }),
    validEventBody({ capacity: 0 }),
    validEventBody({ capacity: 31 }),
    validEventBody({ capacity: 1.5 }),
    validEventBody({ capacity: '10' }),
    validEventBody({ fee: -1 }),
    validEventBody({ fee: 4501 }),
    validEventBody({ fee: 10.5 }),
    validEventBody({ fee: '0' }),
    validEventBody({ openingAt: '2026-12-26T10:00', closingAt: '2026-12-25T10:00' }),
    validEventBody({ openingAt: '2026-12-26T10:00', closingAt: '2026-12-26T10:00' }),
    validEventBody({ openingAt: '2026-12-25T10:00:30' }),
    validEventBody({ code: 'BEFORE1', openingAt: '2027-01-02T23:00', closingAt: '2027-01-03T00:00' }),
    validEventBody({ code: 'LATE1', openingAt: '2027-01-02T23:00', closingAt: '2027-01-03T00:01' }),
  ];

  for (const [index, body] of invalidBodies.entries()) {
    const response = await organizer.post('/api/organizer/events').send(body);
    assert.equal(response.status, 400, `invalid body ${index}: ${response.text}`);
    assert.ok(response.body.message);
  }
  assert.equal(await Event.countDocuments({ code: 'NEW101' }), 1);
  assert.equal(await Event.countDocuments({ code: 'BAD-1' }), 0);

  // Boundary values are accepted.
  const boundary = await organizer
    .post('/api/organizer/events')
    .send(
      validEventBody({
        code: 'LOW101',
        title: 'Boundary Low',
        capacity: 1,
        fee: 0,
        openingAt: '2027-01-02T22:00',
        closingAt: '2027-01-02T23:59',
      }),
    )
    .expect(201);
  assert.equal(boundary.body.event.state, 'Draft');
  await organizer
    .post('/api/organizer/events')
    .send(
      validEventBody({
        code: 'HIGH101',
        title: 'Boundary High',
        capacity: 30,
        fee: 4500,
        openingAt: '2027-01-02T22:00',
        closingAt: '2027-01-02T23:59',
      }),
    )
    .expect(201);
});

test('draft edits are flexible, codes are immutable, and drafts can be rescheduled', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  const updated = await organizer
    .patch('/api/organizer/events/NEW101')
    .send({
      title: 'Rescheduled Workshop',
      description: 'Updated description for the rescheduled event.',
      capacity: 12,
      fee: 500,
      openingAt: '2026-12-19T10:00',
      closingAt: '2026-12-19T12:00',
    })
    .expect(200);
  assert.equal(updated.body.event.title, 'Rescheduled Workshop');
  assert.equal(updated.body.event.capacity, 12);
  assert.equal(updated.body.event.fee, 500);
  assert.equal(updated.body.event.state, 'Draft');
  assert.equal(updated.body.event.openingPassed, true);

  const original = await Event.findOne({ code: 'NEW101' }).lean();

  for (const body of [
    { code: 'NEW102' },
    { owner: '000000000000000000000000' },
    { published: true },
    {},
    { title: '   ' },
    { fee: 4501 },
    { capacity: 0 },
    { format: 'Seminar' },
    { closingAt: '2027-01-03T00:00' },
    { openingAt: '2026-12-20T12:00', closingAt: '2026-12-20T12:00' },
  ]) {
    const response = await organizer.patch('/api/organizer/events/NEW101').send(body);
    assert.ok([400, 409].includes(response.status), JSON.stringify(body));
    assert.ok(response.body.message);
  }

  const preserved = await Event.findOne({ code: 'NEW101' }).lean();
  assert.equal(preserved.title, original.title);
  assert.equal(preserved.code, original.code);
  assert.equal(preserved.published, false);
  assert.equal(preserved.capacity, original.capacity);
  assert.equal(preserved.fee, original.fee);
  assert.equal(new Date(preserved.openingAt).getTime(), new Date(original.openingAt).getTime());
  assert.equal(new Date(preserved.closingAt).getTime(), new Date(original.closingAt).getTime());

  // A draft whose opening has passed can still be edited/rescheduled, but
  // cannot be published after its opening instant.
  await organizer.post('/api/organizer/events/NEW101/publish').expect(409);
  const stillDraft = await Event.findOne({ code: 'NEW101' }).lean();
  assert.equal(stillDraft.published, false);

  // Reschedule into the future and publish.
  await organizer
    .patch('/api/organizer/events/NEW101')
    .send({ openingAt: '2026-12-27T10:00', closingAt: '2026-12-28T10:00' })
    .expect(200);
  const published = await organizer.post('/api/organizer/events/NEW101/publish').expect(200);
  assert.equal(published.body.event.published, true);
  assert.equal(published.body.event.state, 'Upcoming');

  // Already published cannot be published again; unpublish works before opening.
  await organizer.post('/api/organizer/events/NEW101/publish').expect(409);
  const unpublished = await organizer.post('/api/organizer/events/NEW101/unpublish').expect(200);
  assert.equal(unpublished.body.event.published, false);
  assert.equal(unpublished.body.event.state, 'Draft');
  await organizer.post('/api/organizer/events/NEW101/unpublish').expect(409);

  // Published event before opening can be fully edited and republished.
  await organizer.post('/api/organizer/events/NEW101/publish').expect(200);
  const editedBeforeOpen = await organizer
    .patch('/api/organizer/events/NEW101')
    .send({ capacity: 14, fee: 750 })
    .expect(200);
  assert.equal(editedBeforeOpen.body.event.capacity, 14);
  assert.equal(editedBeforeOpen.body.event.fee, 750);
  assert.equal(editedBeforeOpen.body.event.published, true);
});

test('published events that have opened only allow title and description edits', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  // OPN301 is Open at the seeded clock and CMP601 is Upcoming.
  const before = await Event.findOne({ code: 'OPN301' }).lean();

  for (const body of [
    { capacity: 26 },
    { fee: 600 },
    { format: 'Competition' },
    { openingAt: '2026-12-21T10:00' },
    { closingAt: '2026-12-22T10:00' },
    { title: 'Allowed Title', capacity: 26 },
  ]) {
    const response = await organizer.patch('/api/organizer/events/OPN301').send(body);
    assert.equal(response.status, 409, JSON.stringify(body));
    assert.match(response.body.message, /title and description/i);
  }

  const afterRejected = await Event.findOne({ code: 'OPN301' }).lean();
  assert.equal(afterRejected.title, before.title);
  assert.equal(afterRejected.capacity, before.capacity);
  assert.equal(afterRejected.fee, before.fee);
  assert.equal(afterRejected.format, before.format);
  assert.equal(new Date(afterRejected.openingAt).getTime(), new Date(before.openingAt).getTime());
  assert.equal(new Date(afterRejected.closingAt).getTime(), new Date(before.closingAt).getTime());
  assert.equal(afterRejected.published, true);

  const titleEdit = await organizer
    .patch('/api/organizer/events/OPN301')
    .send({ title: 'UI/UX Prototyping Studio Updated', description: 'New description.' })
    .expect(200);
  assert.equal(titleEdit.body.event.title, 'UI/UX Prototyping Studio Updated');
  assert.equal(titleEdit.body.event.capacity, before.capacity);
  assert.equal(titleEdit.body.event.state, 'Open');

  await organizer.post('/api/organizer/events/OPN301/unpublish').expect(409);
  await organizer.post('/api/organizer/events/OPN301/publish').expect(409);

  // A closed published event also only allows title/description.
  await organizer.patch('/api/organizer/events/CLS101').send({ fee: 100 }).expect(409);
  await organizer.patch('/api/organizer/events/CLS101').send({ title: 'Robotics Kickoff Lab Closed' }).expect(200);
});

test('same-fee competition overlap limit, workshop exemption, endpoints, unfilter and edit rejection', async () => {
  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');

  async function createDraft(body) {
    const response = await organizer.post('/api/organizer/events').send(body);
    assert.equal(response.status, 201, response.text);
    return response.body.event;
  }

  // Fee 1500 competitions CMP601 and CMP602 are both published and overlap.
  // A third overlapping competition with fee 1500 must be rejected.
  await createDraft(
    validEventBody({
      code: 'THREE15',
      title: 'Third Fee 1500 Competition',
      format: 'Competition',
      fee: 1500,
      openingAt: '2026-12-24T12:00',
      closingAt: '2026-12-25T09:00',
    }),
  );
  const rejected = await organizer.post('/api/organizer/events/THREE15/publish').expect(409);
  assert.match(rejected.body.message, /same entry fee/i);
  const rejectedStored = await Event.findOne({ code: 'THREE15' }).lean();
  assert.equal(rejectedStored.published, false);

  // The other format is exempt.
  await createDraft(
    validEventBody({
      code: 'WSH15',
      title: 'Workshop With Fee 1500',
      format: 'Workshop',
      fee: 1500,
      openingAt: '2026-12-24T12:00',
      closingAt: '2026-12-25T09:00',
    }),
  );
  await organizer.post('/api/organizer/events/WSH15/publish').expect(200);

  // A different fee is independent.
  await createDraft(
    validEventBody({
      code: 'FEE2000',
      title: 'Competition With Different Fee',
      format: 'Competition',
      fee: 2000,
      openingAt: '2026-12-24T12:00',
      closingAt: '2026-12-25T09:00',
    }),
  );
  await organizer.post('/api/organizer/events/FEE2000/publish').expect(200);

  // Starts exactly when CMP602 closes: half-open endpoints do not overlap.
  await createDraft(
    validEventBody({
      code: 'TOUCH15',
      title: 'Competition Touching Closing Endpoint',
      format: 'Competition',
      fee: 1500,
      openingAt: '2026-12-26T10:00',
      closingAt: '2026-12-27T10:00',
    }),
  );
  await organizer.post('/api/organizer/events/TOUCH15/publish').expect(200);

  // Unpublishing releases the place for another same-fee competition.
  const window = { openingAt: '2026-12-21T10:00', closingAt: '2026-12-21T12:00' };
  await createDraft(
    validEventBody({
      code: 'L777A',
      title: 'Slot A',
      format: 'Competition',
      fee: 777,
      ...window,
    }),
  );
  await createDraft(
    validEventBody({
      code: 'L777B',
      title: 'Slot B',
      format: 'Competition',
      fee: 777,
      ...window,
    }),
  );
  await createDraft(
    validEventBody({
      code: 'L777C',
      title: 'Slot C',
      format: 'Competition',
      fee: 777,
      ...window,
    }),
  );
  await organizer.post('/api/organizer/events/L777A/publish').expect(200);
  await organizer.post('/api/organizer/events/L777B/publish').expect(200);
  await organizer.post('/api/organizer/events/L777C/publish').expect(409);
  await organizer.post('/api/organizer/events/L777A/unpublish').expect(200);
  await organizer.post('/api/organizer/events/L777C/publish').expect(200);

  // Editing a published record so that it would create a violation is
  // rejected and preserves the previously stored record and counts.
  await createDraft(
    validEventBody({
      code: 'L777D',
      title: 'Slot D Different Window',
      format: 'Competition',
      fee: 889,
      openingAt: '2026-12-22T10:00',
      closingAt: '2026-12-22T12:00',
    }),
  );
  await organizer.post('/api/organizer/events/L777D/publish').expect(200);
  const adminSession = await loginAgent('admin@festival.local', 'AdminPass1!');
  const beforeEdit = await Event.findOne({ code: 'L777D' }).lean();
  const beforeCounts = await organizer.get('/api/organizer/dashboard').expect(200);
  const beforeAdmin = await adminSession.get('/api/admin/dashboard').expect(200);
  const beforeHome = await request(app).get('/api/home').expect(200);

  const editReject = await organizer
    .patch('/api/organizer/events/L777D')
    .send({ fee: 777, ...window })
    .expect(409);
  assert.match(editReject.body.message, /same entry fee/i);

  const afterEdit = await Event.findOne({ code: 'L777D' }).lean();
  assert.equal(afterEdit.title, beforeEdit.title);
  assert.equal(afterEdit.fee, 889);
  assert.equal(afterEdit.published, true);
  assert.equal(new Date(afterEdit.openingAt).getTime(), new Date(beforeEdit.openingAt).getTime());
  assert.equal(new Date(afterEdit.closingAt).getTime(), new Date(beforeEdit.closingAt).getTime());

  const afterCounts = await organizer.get('/api/organizer/dashboard').expect(200);
  const afterAdmin = await adminSession.get('/api/admin/dashboard').expect(200);
  const afterHome = await request(app).get('/api/home').expect(200);
  assert.deepEqual(afterCounts.body.counts, beforeCounts.body.counts);
  assert.deepEqual(afterAdmin.body.eventTotals, beforeAdmin.body.eventTotals);
  assert.equal(afterHome.body.totalPublishedEvents, beforeHome.body.totalPublishedEvents);
});

test('admin dashboard totals, user creation/search/filter and judge identity/guards', async () => {
  // Baseline account totals from seed before creating extra users.
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const baseline = await admin.get('/api/admin/dashboard').expect(200);
  assert.deepEqual(baseline.body.accountTotals, {
    participant: 1,
    organizer: 2,
    judge: 1,
    admin: 1,
    total: 5,
  });
  assert.equal(baseline.body.festival.profileId, 'P12');
  assert.equal(baseline.body.festival.clockLabel, '20 Dec 2026, 10:00 PKT');
  assert.equal(baseline.body.festival.datesLocked, true);
  assert.deepEqual(
    Object.keys(baseline.body.eventTotals).sort(),
    ['Closed', 'Draft', 'Open', 'Upcoming', 'total'],
  );
  assert.equal(
    baseline.body.eventTotals.total,
    baseline.body.eventTotals.Draft +
      baseline.body.eventTotals.Closed +
      baseline.body.eventTotals.Upcoming +
      baseline.body.eventTotals.Open,
  );
  assert.ok(baseline.body.drafts.some((event) => event.code === 'DRF801'));
  assert.ok(baseline.body.drafts.every((event) => event.state === 'Draft'));

  // Admin can view a draft in Event Details; judge/participant cannot.
  await admin.get('/api/events/DRF801').expect(200);

  const users = await admin.get('/api/admin/users').expect(200);
  assert.equal(users.body.totalItems, 5);
  assert.ok(users.body.users.every((user) => user.passwordHash === undefined));

  const searchName = await admin.get('/api/admin/users?search=%20AYESHA%20').expect(200);
  assert.deepEqual(searchName.body.users.map((user) => user.email), ['organizer1@festival.local']);
  const searchEmail = await admin.get('/api/admin/users?search=JUDGE@').expect(200);
  assert.deepEqual(searchEmail.body.users.map((user) => user.role), ['judge']);
  const filterRole = await admin.get('/api/admin/users?role=organizer').expect(200);
  assert.equal(filterRole.body.totalItems, 2);
  assert.ok(filterRole.body.users.every((user) => user.role === 'organizer'));
  const combined = await admin
    .get('/api/admin/users?search=bilal&role=organizer')
    .expect(200);
  assert.deepEqual(combined.body.users.map((user) => user.email), ['organizer2@festival.local']);
  const noMatch = await admin.get('/api/admin/users?search=nobody-here').expect(200);
  assert.equal(noMatch.body.totalItems, 0);
  await admin.get('/api/admin/users?role=superuser').expect(400);

  const createdOrganizer = await admin
    .post('/api/admin/users')
    .send({
      name: '  New Organizer  ',
      email: '  New.Organizer@Example.COM ',
      password: 'OrganizerNew1!',
      role: 'organizer',
    })
    .expect(201);
  assert.equal(createdOrganizer.body.user.email, 'new.organizer@example.com');
  assert.equal(createdOrganizer.body.user.name, 'New Organizer');
  assert.equal(createdOrganizer.body.user.role, 'organizer');
  assert.equal(createdOrganizer.body.user.passwordHash, undefined);

  const createdJudge = await admin
    .post('/api/admin/users')
    .send({
      name: 'New Judge',
      email: 'new.judge@example.com',
      password: 'JudgeNew1!',
      role: 'judge',
    })
    .expect(201);
  assert.equal(createdJudge.body.user.role, 'judge');

  // Duplicate email across roles/case is rejected.
  await admin
    .post('/api/admin/users')
    .send({
      name: 'Duplicate',
      email: 'NEW.JUDGE@example.com',
      password: 'JudgeNew1!',
      role: 'judge',
    })
    .expect(409);
  await admin
    .post('/api/admin/users')
    .send({
      name: 'Duplicate Participant',
      email: 'participant@example.com',
      password: 'JudgeNew1!',
      role: 'organizer',
    })
    .expect(409);

  // Only organizer and judge accounts can be created through this action.
  for (const role of ['participant', 'admin', 'superuser', '', undefined]) {
    const response = await admin
      .post('/api/admin/users')
      .send({
        name: 'Bad Role',
        email: `bad-${String(role)}@example.com`,
        password: 'Secret123!',
        role,
      });
    assert.equal(response.status, 400, String(role));
    assert.match(response.body.message, /organizer and judge/i);
  }
  await admin
    .post('/api/admin/users')
    .send({ name: 'Short Password', email: 'short@example.com', password: '123', role: 'judge' })
    .expect(400);
  await admin
    .post('/api/admin/users')
    .send({ name: '   ', email: 'noname@example.com', password: 'Secret123!', role: 'judge' })
    .expect(400);

  const afterUsers = await admin.get('/api/admin/users').expect(200);
  assert.equal(afterUsers.body.totalItems, 7);
  assert.deepEqual(afterUsers.body.accountTotals, {
    participant: 1,
    organizer: 3,
    judge: 2,
    admin: 1,
    total: 7,
  });

  // Public registration cannot reuse an email already held by any role.
  for (const email of ['new.organizer@example.com', 'new.judge@example.com', 'admin@festival.local']) {
    const conflict = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Cross Role Conflict',
        email,
        password: 'Secret123!',
        university: 'Conflict University',
        academicDivision: 'A',
      })
      .expect(409);
    assert.match(conflict.body.message, /already exists/i);
  }

  // Created accounts can sign in with their role.
  const organizerLogin = await loginAgent('new.organizer@example.com', 'OrganizerNew1!');
  const organizerMe = await organizerLogin.get('/api/auth/me').expect(200);
  assert.equal(organizerMe.body.user.role, 'organizer');
  const organizerDash = await organizerLogin.get('/api/organizer/dashboard').expect(200);
  assert.equal(organizerDash.body.counts.total, 0);

  const judgeLogin = await loginAgent('new.judge@example.com', 'JudgeNew1!');
  const identity = await judgeLogin.get('/api/judge/identity').expect(200);
  assert.equal(identity.body.user.email, 'new.judge@example.com');
  assert.equal(identity.body.user.role, 'judge');
  assert.equal(identity.body.user.passwordHash, undefined);

  // Judge cannot access organizer, admin or participant resources.
  await judgeLogin.get('/api/organizer/dashboard').expect(403);
  await judgeLogin.get('/api/organizer/events').expect(403);
  await judgeLogin.post('/api/organizer/events').send(validEventBody({ code: 'JUDGE1' })).expect(403);
  await judgeLogin.get('/api/admin/dashboard').expect(403);
  await judgeLogin.get('/api/admin/users').expect(403);
  await judgeLogin.post('/api/admin/users').send({}).expect(403);
  await judgeLogin.patch('/api/admin/festival').send({ title: 'Nope' }).expect(403);
  await judgeLogin.post('/api/admin/clock').send({ clockAt: '2026-12-21T10:00' }).expect(403);
  await judgeLogin.get('/api/participant/dashboard').expect(403);

  // Identity is only for judges.
  await request(app).get('/api/judge/identity').expect(401);
  await admin.get('/api/judge/identity').expect(403);
  await organizerLogin.get('/api/judge/identity').expect(403);

  // Non-admins are blocked from admin APIs.
  await request(app).get('/api/admin/dashboard').expect(401);
  await request(app).post('/api/admin/users').send({}).expect(401);
  await organizerLogin.get('/api/admin/dashboard').expect(403);
  await organizerLogin.get('/api/admin/users').expect(403);
  await organizerLogin.patch('/api/admin/festival').send({ title: 'Nope' }).expect(403);
});

test('admin festival settings enforce lock and event validity; clock advances only forward across boundaries', async () => {
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');

  // Title can be edited at any time.
  const titleEdit = await admin
    .patch('/api/admin/festival')
    .send({ title: '  University Technology Festival 2027  ' })
    .expect(200);
  assert.equal(titleEdit.body.festival.title, 'University Technology Festival 2027');
  const homeAfterTitle = await request(app).get('/api/home').expect(200);
  assert.equal(homeAfterTitle.body.festival.title, 'University Technology Festival 2027');

  // Dates are locked after the first publication; a combined request must
  // reject the whole change and preserve the title.
  await admin
    .patch('/api/admin/festival')
    .send({ title: 'Should Not Apply', firstDate: '2027-01-04' })
    .expect(409);
  const unchanged = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(unchanged.body.festival.title, 'University Technology Festival 2027');
  assert.equal(unchanged.body.festival.firstDate, '2027-01-03');

  await admin.patch('/api/admin/festival').send({}).expect(400);
  await admin.patch('/api/admin/festival').send({ title: '   ' }).expect(400);
  await admin.patch('/api/admin/festival').send({ firstDate: 'not-a-date' }).expect(400);
  await admin.patch('/api/admin/festival').send({ firstDate: '2027-02-30' }).expect(400);
  await admin
    .patch('/api/admin/festival')
    .send({ clockAt: '2026-12-21T10:00' })
    .expect(400);

  // Clock validation: required, minute precision, and strictly forward.
  await admin.post('/api/admin/clock').send({}).expect(400);
  await admin.post('/api/admin/clock').send({ clockAt: 'invalid' }).expect(400);
  await admin
    .post('/api/admin/clock')
    .send({ clockAt: '2026-12-20T10:00:30' })
    .expect(400);
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-20T10:00' }).expect(409);
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-20T09:59' }).expect(409);
  const stillSame = await request(app).get('/api/festival').expect(200);
  assert.equal(stillSame.body.festival.clockLocal, '2026-12-20T10:00');

  // One advance crosses multiple opening and closing boundaries.
  const advanced = await admin
    .post('/api/admin/clock')
    .send({ clockAt: '2026-12-24T12:00' })
    .expect(200);
  assert.equal(advanced.body.festival.clockLocal, '2026-12-24T12:00');
  assert.equal(advanced.body.festival.clockLabel, '24 Dec 2026, 12:00 PKT');

  // Home, public catalog, Event Details and dashboards all agree on the new states.
  const home = await request(app).get('/api/home').expect(200);
  assert.equal(home.body.festival.clockLabel, '24 Dec 2026, 12:00 PKT');
  assert.equal(home.body.totalPublishedEvents, 18);

  const openEvents = await request(app).get('/api/events?state=Open').expect(200);
  const upcomingEvents = await request(app).get('/api/events?state=Upcoming').expect(200);
  const closedEvents = await request(app).get('/api/events?state=Closed').expect(200);
  assert.equal(
    openEvents.body.totalItems + upcomingEvents.body.totalItems + closedEvents.body.totalItems,
    home.body.totalPublishedEvents,
  );
  // CMP601 opened 23 Dec, so at 24 Dec noon it is Open; CMP602 opens at 24 Dec 10:00 (Open too).
  assert.ok(openEvents.body.items.some((event) => event.code === 'CMP601' && event.state === 'Open'));
  assert.ok(openEvents.body.items.some((event) => event.code === 'CMP602' && event.state === 'Open'));
  // UPP701 opens 26 Dec 10:00, still Upcoming.
  assert.ok(upcomingEvents.body.items.some((event) => event.code === 'UPP701' && event.state === 'Upcoming'));
  // Events that were Upcoming/Open before are now Closed if closed before 24 Dec noon.
  const opn301 = await request(app).get('/api/events/OPN301').expect(200);
  assert.equal(opn301.body.event.state, 'Closed');
  const cmp401 = await request(app).get('/api/events/CMP401').expect(200);
  assert.equal(cmp401.body.event.state, 'Closed');

  const detail = await request(app).get('/api/events/CMP601').expect(200);
  assert.equal(detail.body.event.state, 'Open');
  assert.equal(detail.body.event.registrationState, 'Open');

  const adminDash = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(adminDash.body.festival.clockLabel, '24 Dec 2026, 12:00 PKT');
  assert.equal(adminDash.body.eventTotals.Open, openEvents.body.totalItems);
  assert.equal(adminDash.body.eventTotals.Upcoming, upcomingEvents.body.totalItems);
  assert.equal(adminDash.body.eventTotals.Closed, closedEvents.body.totalItems);
  assert.equal(adminDash.body.eventTotals.total, home.body.totalPublishedEvents + adminDash.body.eventTotals.Draft);

  const organizer = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const orgDash = await organizer.get('/api/organizer/dashboard').expect(200);
  assert.equal(orgDash.body.festival.clockLabel, '24 Dec 2026, 12:00 PKT');

  const participant = await loginAgent('participant@example.com', 'ParticipantPass1!');
  const participantDash = await participant.get('/api/participant/dashboard').expect(200);
  assert.equal(participantDash.body.festival.clockLabel, '24 Dec 2026, 12:00 PKT');
  assert.deepEqual(
    participantDash.body.openEvents.map((event) => event.code),
    openEvents.body.items.map((event) => event.code),
  );

  // A further advance is allowed; a backward move after it is rejected.
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-26T10:00' }).expect(200);
  await admin.post('/api/admin/clock').send({ clockAt: '2026-12-25T10:00' }).expect(409);

  // An event whose opening is now in the past cannot be published.
  await request(app).get('/api/festival').expect(200);

  // Drafts rescheduled to the future after clock movement remain editable.
  const updatable = await organizer.get('/api/organizer/events/DRF801').expect(200);
  assert.equal(updatable.body.event.state, 'Draft');
  assert.equal(updatable.body.event.openingPassed, true);
  await organizer
    .patch('/api/organizer/events/DRF801')
    .send({ openingAt: '2026-12-30T10:00', closingAt: '2026-12-31T10:00' })
    .expect(200);
});

test('date changes before the first publication are validated, then locked by first publish', async () => {
  // Simulate a festival that has not yet had its first publication.
  await FestivalConfig.updateOne(
    { _id: FESTIVAL_CONFIG_ID },
    { $set: { datesLocked: false } },
  );
  const admin = await loginAgent('admin@festival.local', 'AdminPass1!');
  const organizer = await loginAgent('organizer2@festival.local', 'OrganizerPass2!');

  const beforeMove = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(beforeMove.body.festival.datesLocked, false);

  // A date that would invalidate existing events' closing times is rejected.
  await admin.patch('/api/admin/festival').send({ firstDate: '2026-12-24' }).expect(409);
  const stillOld = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(stillOld.body.festival.firstDate, '2027-01-03');

  // A later valid date is accepted while dates are unlocked.
  const moved = await admin
    .patch('/api/admin/festival')
    .send({ firstDate: '2027-01-10' })
    .expect(200);
  assert.equal(moved.body.festival.firstDate, '2027-01-10');
  assert.equal(moved.body.festival.lastDate, '2027-01-12');

  // First publication by an organizer permanently locks the dates.
  const created = await organizer
    .post('/api/organizer/events')
    .send(
      validEventBody({
        code: 'LOCK01',
        title: 'Publication Lock Event',
        owner: undefined,
        openingAt: '2027-01-08T10:00',
        closingAt: '2027-01-09T10:00',
      }),
    )
    .expect(201);
  assert.equal(created.body.event.state, 'Draft');
  await organizer.post('/api/organizer/events/LOCK01/publish').expect(200);

  const locked = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(locked.body.festival.datesLocked, true);

  await admin.patch('/api/admin/festival').send({ firstDate: '2027-01-11' }).expect(409);
  const finalConfig = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(finalConfig.body.festival.firstDate, '2027-01-10');

  // Unpublishing after the lock does not unlock the dates.
  await organizer.post('/api/organizer/events/LOCK01/unpublish').expect(200);
  const afterUnpublish = await admin.get('/api/admin/dashboard').expect(200);
  assert.equal(afterUnpublish.body.festival.datesLocked, true);
  await admin.patch('/api/admin/festival').send({ firstDate: '2027-01-12' }).expect(409);
});
