import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { createApp } from '../app.js';
import { Event } from '../models/Event.js';
import { User } from '../models/User.js';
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
    mongoUri: mongod.getUri('ut_festival_test'),
    sessionSecret: 'test-session-secret-that-is-long-enough-for-tests',
    profileId: 'P12-TEST',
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

function loginAgent(email, password) {
  const agent = request.agent(app);
  return agent.post('/api/auth/login').send({ email, password }).then((response) => {
    assert.equal(response.status, 200, response.text);
    return { agent, response };
  });
}

test('home returns festival metadata, total published events and ordered deadlines', async () => {
  const response = await request(app).get('/api/home').expect(200);
  const { festival, totalPublishedEvents, deadlines } = response.body;

  assert.equal(festival.title, 'University Technology Festival');
  assert.equal(festival.profileId, 'P12-TEST');
  assert.equal(festival.firstDate, '2027-01-03');
  assert.equal(festival.lastDate, '2027-01-05');
  assert.equal(festival.festivalDatesLabel, '3–5 Jan 2027');
  assert.equal(festival.clockLocal, '2026-12-20T10:00');
  assert.equal(festival.clockLabel, '20 Dec 2026, 10:00 PKT');
  assert.equal(festival.timezone, 'Asia/Karachi');
  assert.equal(totalPublishedEvents, 11);

  assert.deepEqual(
    deadlines.map((event) => event.code),
    ['OPN301', 'CMP402', 'CMP401'],
  );
  assert.ok(deadlines.every((event) => event.closingLabel.endsWith('PKT')));
  assert.ok(deadlines.every((event) => event.state === 'Open'));
  assert.equal(deadlines[0].detailsPath, '/events/OPN301');
});

test('seeding is idempotent when the festival already exists', async () => {
  await seedDatabase(config, { reset: false, seedOptions });
  assert.equal(await Event.countDocuments({}), 13);
  assert.equal(await Event.countDocuments({ published: true }), 11);
  assert.equal(await Event.countDocuments({ published: false }), 2);
  assert.equal(await User.countDocuments({ role: 'organizer' }), 2);
  assert.equal(await User.countDocuments({ role: 'participant' }), 1);
  assert.equal(await User.countDocuments({ role: 'admin' }), 1);
  assert.equal(await User.countDocuments({ role: 'judge' }), 1);

  const response = await request(app).get('/api/home').expect(200);
  assert.equal(response.body.festival.clockLocal, '2026-12-20T10:00');
  assert.equal(response.body.totalPublishedEvents, 11);
});

test('events use the default Closed -> Upcoming -> Open catalog order and six per page', async () => {
  const first = await request(app).get('/api/events').expect(200);
  assert.equal(first.body.totalItems, 11);
  assert.equal(first.body.totalPages, 2);
  assert.equal(first.body.page, 1);
  assert.equal(first.body.pageSize, 6);
  assert.deepEqual(
    first.body.items.map((event) => event.code),
    ['CLS101', 'CMP202', 'CMP201', 'CLS102', 'UPP501', 'CMP601'],
  );
  assert.deepEqual(
    first.body.items.map((event) => event.state),
    ['Closed', 'Closed', 'Closed', 'Closed', 'Upcoming', 'Upcoming'],
  );

  const second = await request(app).get('/api/events?page=2').expect(200);
  assert.equal(second.body.page, 2);
  assert.deepEqual(
    second.body.items.map((event) => event.code),
    ['CMP602', 'UPP701', 'OPN301', 'CMP402', 'CMP401'],
  );

  const beyond = await request(app).get('/api/events?page=3').expect(200);
  assert.equal(beyond.body.totalItems, 11);
  assert.deepEqual(beyond.body.items, []);
});

test('public events search, filters, sorting and validation behave as specified', async () => {
  const search = await request(app).get('/api/events?search=%20%20wEb%20%20').expect(200);
  assert.deepEqual(
    search.body.items.map((event) => event.code),
    ['CMP601'],
  );
  assert.equal(search.body.totalItems, 1);

  const literal = await request(app).get('/api/events?search=.*').expect(200);
  assert.equal(literal.body.totalItems, 0);
  assert.deepEqual(literal.body.items, []);

  const upcomingCompetitions = await request(app)
    .get('/api/events?format=Competition&state=Upcoming')
    .expect(200);
  assert.deepEqual(
    upcomingCompetitions.body.items.map((event) => event.code),
    ['CMP601', 'CMP602'],
  );

  const combined = await request(app)
    .get('/api/events?search=lab&format=Workshop&state=Closed')
    .expect(200);
  assert.deepEqual(
    combined.body.items.map((event) => event.code),
    ['CLS101'],
  );

  const feeAsc = await request(app).get('/api/events?sort=fee_asc').expect(200);
  assert.deepEqual(
    feeAsc.body.items.map((event) => event.code),
    ['UPP501', 'CLS101', 'OPN301', 'CLS102', 'CMP602', 'CMP601'],
  );

  const feeDesc = await request(app).get('/api/events?sort=fee_desc').expect(200);
  assert.deepEqual(
    feeDesc.body.items.map((event) => event.code),
    ['UPP701', 'CMP402', 'CMP401', 'CMP602', 'CMP601', 'CMP202'],
  );

  const closingAsc = await request(app).get('/api/events?sort=closing_asc').expect(200);
  assert.deepEqual(
    closingAsc.body.items.map((event) => event.code),
    ['CLS101', 'CMP202', 'CMP201', 'CLS102', 'OPN301', 'CMP402'],
  );

  const closingDesc = await request(app).get('/api/events?sort=closing_desc').expect(200);
  assert.deepEqual(
    closingDesc.body.items.map((event) => event.code),
    ['UPP701', 'CMP602', 'UPP501', 'CMP601', 'CMP402', 'CMP401'],
  );

  for (const badQuery of [
    'format=Seminar',
    'state=Draft',
    'sort=title_asc',
    'page=0',
    'page=-1',
    'page=abc',
    'page=1.5',
  ]) {
    const response = await request(app).get(`/api/events?${badQuery}`);
    assert.equal(response.status, 400, `${badQuery} should be rejected`);
    assert.ok(response.body.message);
  }
});

test('event details display public fields and organizer name; drafts are restricted', async () => {
  const response = await request(app).get('/api/events/CMP401').expect(200);
  const event = response.body.event;
  assert.equal(event.code, 'CMP401');
  assert.equal(event.title, 'AI Model Hackathon');
  assert.equal(event.format, 'Competition');
  assert.equal(event.capacity, 30);
  assert.equal(event.fee, 3000);
  assert.equal(event.organizerName, 'Bilal Ahmed');
  assert.equal(event.state, 'Open');
  assert.equal(event.registrationState, 'Open');
  assert.equal(event.openingLabel, '19 Dec 2026, 10:00 PKT');
  assert.equal(event.closingLabel, '22 Dec 2026, 10:00 PKT');
  assert.ok(event.description.length > 20);
  assert.equal(event.owner, undefined);
  assert.equal(event.passwordHash, undefined);

  await request(app).get('/api/events/DOESNOTEXIST').expect(404);
  await request(app).get('/api/events/cmp401').expect(404);

  const organizer = await User.findOne({ email: 'organizer1@festival.local' });
  const admin = await User.findOne({ email: 'admin@festival.local' });
  assert.ok(admin);
  await Event.create({
    code: 'DRF001',
    title: 'Unpublished Draft',
    description: 'A draft that must remain visible only to its owner and the administrator.',
    format: 'Workshop',
    capacity: 10,
    fee: 0,
    openingAt: new Date('2026-12-25T10:00:00.000Z'),
    closingAt: new Date('2026-12-26T10:00:00.000Z'),
    owner: organizer._id,
    published: false,
  });

  const anonymous = await request(app).get('/api/events/DRF001').expect(403);
  assert.match(anonymous.body.message, /not published/i);

  const { agent: ownerAgent } = await loginAgent('organizer1@festival.local', 'OrganizerPass1!');
  const ownerView = await ownerAgent.get('/api/events/DRF001').expect(200);
  assert.equal(ownerView.body.event.state, 'Draft');
  assert.equal(ownerView.body.event.organizerName, 'Ayesha Khan');

  const { agent: otherOrganizer } = await loginAgent(
    'organizer2@festival.local',
    'OrganizerPass2!',
  );
  await otherOrganizer.get('/api/events/DRF001').expect(403);

  const { agent: participantAgent } = await loginAgent(
    'participant@example.com',
    'ParticipantPass1!',
  );
  await participantAgent.get('/api/events/DRF001').expect(403);

  const { agent: adminAgent } = await loginAgent('admin@festival.local', 'AdminPass1!');
  const adminView = await adminAgent.get('/api/events/DRF001').expect(200);
  assert.equal(adminView.body.event.state, 'Draft');

  // The draft must never leak into public listings or Home totals/deadlines.
  const listing = await request(app).get('/api/events').expect(200);
  assert.equal(listing.body.totalItems, 11);
  assert.ok(listing.body.items.every((item) => item.code !== 'DRF001'));
  const home = await request(app).get('/api/home').expect(200);
  assert.equal(home.body.totalPublishedEvents, 11);
  assert.equal(await Event.countDocuments({ code: 'DRF001' }), 1);
  assert.equal(admin.email, 'admin@festival.local');
});

test('public registration creates participants only and normalizes unique emails', async () => {
  const created = await request(app)
    .post('/api/auth/register')
    .send({
      name: '  New Participant  ',
      email: '  New.User@Example.COM ',
      password: 'secret123',
      university: '  NED University  ',
      academicDivision: 'b',
      role: 'participant',
    })
    .expect(201);

  assert.equal(created.body.user.email, 'new.user@example.com');
  assert.equal(created.body.user.name, 'New Participant');
  assert.equal(created.body.user.university, 'NED University');
  assert.equal(created.body.user.academicDivision, 'B');
  assert.equal(created.body.user.role, 'participant');
  assert.equal(created.body.user.passwordHash, undefined);
  assert.equal(created.headers['set-cookie'], undefined);

  const duplicate = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Second Account',
      email: 'NEW.USER@example.com',
      password: 'secret123',
      university: 'Another University',
      academicDivision: 'A',
    })
    .expect(409);
  assert.match(duplicate.body.message, /already exists/i);

  const privileged = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Would-be Organizer',
      email: 'organizer.attempt@example.com',
      password: 'secret123',
      university: 'Example University',
      academicDivision: 'A',
      role: 'organizer',
    })
    .expect(400);
  assert.match(privileged.body.message, /participant accounts only/i);

  const invalidPayloads = [
    { university: 'X', academicDivision: 'D' },
    { university: '   ', academicDivision: 'A' },
    { university: undefined },
    { university: 'X', academicDivision: 'A', password: '123' },
    { university: 'X', academicDivision: 'A', email: 'not-an-email' },
  ];
  for (const [index, overrides] of invalidPayloads.entries()) {
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Invalid User',
        email: `invalid-${index}@example.com`,
        password: 'secret123',
        university: 'Example University',
        academicDivision: 'A',
        ...overrides,
      });
    assert.equal(response.status, 400, JSON.stringify(overrides));
  }

  const saved = await User.findOne({ email: 'new.user@example.com' }).select('+passwordHash');
  assert.equal(saved.role, 'participant');
  assert.notEqual(saved.passwordHash, 'secret123');

  // A second account with role omitted is still a participant.
  const withoutRole = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'No Role User',
      email: 'norole@example.com',
      password: 'secret123',
      university: 'Example University',
      academicDivision: 'C',
    })
    .expect(201);
  assert.equal(withoutRole.body.user.role, 'participant');
  assert.equal(withoutRole.body.user.academicDivision, 'C');
});

test('sign-in, session identity, profile restrictions and sign-out work end to end', async () => {
  await request(app)
    .post('/api/auth/login')
    .send({ email: 'new.user@example.com', password: 'wrong-password' })
    .expect(401);
  await request(app).post('/api/auth/login').send({ email: '' }).expect(400);

  const agent = request.agent(app);
  const login = await agent
    .post('/api/auth/login')
    .send({ email: '  NEW.USER@EXAMPLE.COM ', password: 'secret123' })
    .expect(200);
  assert.equal(login.body.user.email, 'new.user@example.com');
  assert.equal(login.body.user.name, 'New Participant');
  assert.equal(login.body.user.role, 'participant');
  assert.equal(login.body.user.passwordHash, undefined);

  const me = await agent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.email, 'new.user@example.com');

  const dashboard = await agent.get('/api/participant/dashboard').expect(200);
  assert.equal(dashboard.body.profile.email, 'new.user@example.com');
  assert.equal(dashboard.body.festival.clockLabel, '20 Dec 2026, 10:00 PKT');
  assert.deepEqual(
    dashboard.body.openEvents.map((event) => event.code),
    ['OPN301', 'CMP402', 'CMP401'],
  );
  assert.ok(dashboard.body.openEvents.every((event) => event.state === 'Open'));

  const profile = await agent.get('/api/profile').expect(200);
  assert.equal(profile.body.user.university, 'NED University');

  const updated = await agent
    .patch('/api/profile')
    .send({ name: 'Updated Participant', university: 'Karachi Institute of Technology' })
    .expect(200);
  assert.equal(updated.body.user.name, 'Updated Participant');
  assert.equal(updated.body.user.university, 'Karachi Institute of Technology');
  assert.equal(updated.body.user.email, 'new.user@example.com');
  assert.equal(updated.body.user.academicDivision, 'B');

  for (const body of [
    { email: 'changed@example.com' },
    { role: 'admin' },
    { academicDivision: 'A' },
    { password: 'newpassword' },
    { name: 'Should Not Apply', role: 'admin' },
    {},
    { name: '   ' },
    { university: '   ' },
  ]) {
    const rejected = await agent.patch('/api/profile').send(body);
    assert.equal(rejected.status, 400, JSON.stringify(body));
  }

  const afterRejected = await agent.get('/api/profile').expect(200);
  assert.equal(afterRejected.body.user.name, 'Updated Participant');
  assert.equal(afterRejected.body.user.email, 'new.user@example.com');
  assert.equal(afterRejected.body.user.role, 'participant');
  assert.equal(afterRejected.body.user.academicDivision, 'B');
  assert.equal(afterRejected.body.user.university, 'Karachi Institute of Technology');

  // A session cookie captured before sign-out must no longer work afterwards.
  const secondAgent = request.agent(app);
  const secondLogin = await secondAgent
    .post('/api/auth/login')
    .send({ email: 'new.user@example.com', password: 'secret123' })
    .expect(200);
  const rawCookie = secondLogin.headers['set-cookie'][0].split(';')[0];
  await secondAgent.get('/api/participant/dashboard').expect(200);
  await secondAgent.post('/api/auth/logout').expect(200);
  assert.equal((await secondAgent.get('/api/auth/me').expect(200)).body.user, null);
  await secondAgent.get('/api/participant/dashboard').expect(401);
  // Replaying the old cookie after sign-out must also be rejected.
  await request(app).get('/api/participant/dashboard').set('Cookie', rawCookie).expect(401);

  await agent.post('/api/auth/logout').expect(200);
  assert.equal((await agent.get('/api/auth/me').expect(200)).body.user, null);
  await agent.get('/api/profile').expect(401);
});

test('participant endpoints reject anonymous users and other roles with clear reasons', async () => {
  await request(app).get('/api/participant/dashboard').expect(401);
  await request(app).get('/api/profile').expect(401);
  await request(app).patch('/api/profile').send({ name: 'Anon' }).expect(401);

  const { agent: organizerAgent } = await loginAgent(
    'organizer1@festival.local',
    'OrganizerPass1!',
  );
  const orgDashboard = await organizerAgent.get('/api/participant/dashboard').expect(403);
  assert.match(orgDashboard.body.message, /permission/i);
  await organizerAgent.patch('/api/profile').send({ name: 'Organizer Edit' }).expect(403);

  const { agent: adminAgent } = await loginAgent('admin@festival.local', 'AdminPass1!');
  await adminAgent.get('/api/participant/dashboard').expect(403);
  await adminAgent.get('/api/profile').expect(403);

  // An organizer cannot gain participant access by lying about identity in a payload.
  const forged = await organizerAgent
    .post('/api/auth/register')
    .send({
      name: 'Forged',
      email: 'forged@example.com',
      password: 'secret123',
      university: 'Example University',
      academicDivision: 'A',
      role: 'admin',
    })
    .expect(400);
  assert.match(forged.body.message, /participant accounts only/i);
});

test('health, unknown routes and malformed JSON return predictable JSON responses', async () => {
  const health = await request(app).get('/api/health').expect(200);
  assert.deepEqual(health.body, { status: 'ok' });

  const missing = await request(app).get('/api/does-not-exist').expect(404);
  assert.equal(missing.body.message, 'API route not found.');
  assert.match(missing.headers['content-type'], /application\/json/);
  assert.equal(missing.headers['cache-control'], 'no-store');

  const malformed = await request(app)
    .post('/api/auth/login')
    .set('Content-Type', 'application/json')
    .send('{"email": "broken"')
    .expect(400);
  assert.match(malformed.body.message, /valid JSON/i);
});
