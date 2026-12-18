import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig, validateRuntimeConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { FestivalConfig, FESTIVAL_CONFIG_ID } from '../models/FestivalConfig.js';
import { User } from '../models/User.js';
import { Event } from '../models/Event.js';
import { Entry } from '../models/Entry.js';
import { Team } from '../models/Team.js';
import { Invitation } from '../models/Invitation.js';
import { Notice } from '../models/Notice.js';
import { ConstraintLock } from '../models/ConstraintLock.js';
import {
  addDays,
  addDaysToDateString,
  addMinutes,
  dateStringToStartDate,
  parseDateOnly,
  parsePakistanDateTime,
  roundToMinute,
  toPakistanDateString,
  toPakistanInputValue,
} from '../lib/time.js';
import {
  normalizeAcademicDivision,
  normalizeEmail,
  requiredText,
  validatePassword,
} from '../lib/validation.js';
import { hashPassword } from '../services/authService.js';

const DAY_MINUTES = 24 * 60;

function envValue(env, key) {
  return typeof env[key] === 'string' ? env[key].trim() : '';
}

/**
 * Read optional seed configuration from environment variables.
 * Passwords are never logged and never stored in source control.
 */
export function readSeedOptions(env = process.env) {
  const title = envValue(env, 'SEED_TITLE') || 'University Technology Festival';
  const clockInput = envValue(env, 'SEED_CLOCK');
  const firstDateInput = envValue(env, 'SEED_FIRST_DATE');

  const participantEmail = envValue(env, 'SEED_PARTICIPANT_EMAIL');
  const participantPassword = envValue(env, 'SEED_PARTICIPANT_PASSWORD');
  let participant = null;
  if (participantEmail || participantPassword) {
    if (!participantEmail || !participantPassword) {
      throw new Error(
        'SEED_PARTICIPANT_EMAIL and SEED_PARTICIPANT_PASSWORD must both be set to seed a participant account.',
      );
    }
    participant = {
      name: envValue(env, 'SEED_PARTICIPANT_NAME') || 'Demo Participant',
      email: participantEmail,
      password: participantPassword,
      university: envValue(env, 'SEED_PARTICIPANT_UNIVERSITY') || 'Example University',
      academicDivision: envValue(env, 'SEED_PARTICIPANT_DIVISION') || 'A',
    };
  }

  const organizers = [
    {
      name: envValue(env, 'SEED_ORGANIZER_1_NAME') || 'Ayesha Khan',
      email: envValue(env, 'SEED_ORGANIZER_1_EMAIL') || 'organizer1@festival.local',
      password: envValue(env, 'SEED_ORGANIZER_1_PASSWORD'),
    },
    {
      name: envValue(env, 'SEED_ORGANIZER_2_NAME') || 'Bilal Ahmed',
      email: envValue(env, 'SEED_ORGANIZER_2_EMAIL') || 'organizer2@festival.local',
      password: envValue(env, 'SEED_ORGANIZER_2_PASSWORD'),
    },
  ];

  const admin = {
    name: envValue(env, 'SEED_ADMIN_NAME') || 'Festival Administrator',
    email: envValue(env, 'SEED_ADMIN_EMAIL') || 'admin@festival.local',
    password: envValue(env, 'SEED_ADMIN_PASSWORD'),
  };

  const judge = {
    name: envValue(env, 'SEED_JUDGE_NAME') || 'Festival Judge',
    email: envValue(env, 'SEED_JUDGE_EMAIL') || 'judge@festival.local',
    password: envValue(env, 'SEED_JUDGE_PASSWORD'),
  };

  return { title, clockInput, firstDateInput, participant, admin, judge, organizers };
}

async function upsertUser({
  name,
  email,
  password,
  role,
  university,
  academicDivision,
}) {
  const cleanName = requiredText(name, 'Name', { max: 100 });
  const cleanEmail = normalizeEmail(email);
  const cleanPassword = password ? validatePassword(password) : '';
  const cleanUniversity = university
    ? requiredText(university, 'University', { max: 150 })
    : undefined;
  const cleanDivision = academicDivision
    ? normalizeAcademicDivision(academicDivision)
    : undefined;

  const existing = await User.findOne({ email: cleanEmail }).select('+passwordHash');
  if (existing) {
    existing.name = cleanName;
    existing.role = role;
    existing.university = cleanUniversity;
    existing.academicDivision = cleanDivision;
    if (cleanPassword) {
      existing.passwordHash = await hashPassword(cleanPassword);
    }
    await existing.save();
    return existing;
  }

  const passwordHash = await hashPassword(
    cleanPassword || crypto.randomBytes(24).toString('hex'),
  );
  return User.create({
    name: cleanName,
    email: cleanEmail,
    passwordHash,
    role,
    university: cleanUniversity,
    academicDivision: cleanDivision,
  });
}

/**
 * Build the demo events for the festival.
 *
 * The schedule uses the stored festival clock so all public states exist:
 *  - Closed: registration closed at least a day before the clock.
 *  - Open:   registration is currently open.
 *  - Upcoming: registration opens after the clock.
 *
 * All closing times stay strictly before 00:00 on the first festival date.
 * The competitions also respect the same-fee window limit (at most two open at
 * any instant) so the data remains valid when publishing rules arrive.
 */
function buildSeedEvents(clockAt, owners) {
  const [owner1, owner2] = owners;

  const minutes = (amount) => addMinutes(clockAt, amount);
  const days = (amount) => addDays(clockAt, amount);

  return [
    {
      code: 'CLS101',
      title: 'Robotics Kickoff Lab',
      description:
        'Assemble and program a small line-following robot in a hands-on opening lab for first-time builders.',
      format: 'Workshop',
      capacity: 24,
      fee: 0,
      openingAt: minutes(-5 * DAY_MINUTES),
      closingAt: minutes(-2 * DAY_MINUTES),
      owner: owner1._id,
    },
    {
      code: 'CLS102',
      title: 'Cloud Deployment Clinic',
      description:
        'Walk through deploying a small web application, configuring environment variables and reading production logs.',
      format: 'Workshop',
      capacity: 20,
      fee: 500,
      openingAt: minutes(-4 * DAY_MINUTES),
      closingAt: minutes(-1 * DAY_MINUTES),
      owner: owner2._id,
    },
    {
      code: 'CMP201',
      title: 'Code Sprint: Algorithms',
      description:
        'A timed individual problem-solving competition covering data structures, graphs and dynamic programming.',
      format: 'Competition',
      capacity: 30,
      fee: 1500,
      openingAt: minutes(-5 * DAY_MINUTES),
      closingAt: minutes(-1 * DAY_MINUTES),
      owner: owner1._id,
    },
    {
      code: 'CMP202',
      title: 'Capture the Flag Qualifier',
      description:
        'Teams solve web, cryptography and forensics challenges to qualify for the festival grand final.',
      format: 'Competition',
      capacity: 20,
      fee: 1500,
      openingAt: minutes(-5 * DAY_MINUTES),
      closingAt: minutes(-1 * DAY_MINUTES),
      owner: owner2._id,
    },
    {
      code: 'OPN301',
      title: 'UI/UX Prototyping Studio',
      description:
        'Turn a rough idea into a clickable mobile prototype and present it for rapid feedback from mentors.',
      format: 'Workshop',
      capacity: 25,
      fee: 500,
      openingAt: days(-1),
      closingAt: addDays(clockAt, 1),
      owner: owner1._id,
    },
    {
      code: 'CMP401',
      title: 'AI Model Hackathon',
      description:
        'Build, evaluate and pitch a practical machine-learning prototype in a collaborative team sprint.',
      format: 'Competition',
      capacity: 30,
      fee: 3000,
      openingAt: days(-1),
      closingAt: addDays(clockAt, 2),
      owner: owner2._id,
    },
    {
      code: 'CMP402',
      title: 'Autonomous Rover Challenge',
      description:
        'Design a sensor-driven rover that can navigate an unknown arena and complete time-boxed delivery tasks.',
      format: 'Competition',
      capacity: 15,
      fee: 3000,
      openingAt: minutes(-12 * 60),
      closingAt: addDays(clockAt, 2),
      owner: owner1._id,
    },
    {
      code: 'UPP501',
      title: 'Cybersecurity Basics',
      description:
        'Learn password hygiene, safe browsing and responsible disclosure through guided attack-and-defend exercises.',
      format: 'Workshop',
      capacity: 30,
      fee: 0,
      openingAt: addDays(clockAt, 3),
      closingAt: addDays(clockAt, 5),
      owner: owner2._id,
    },
    {
      code: 'CMP601',
      title: 'Web App Build-Off',
      description:
        'Ship a complete full-stack application from a surprise brief within one festival day and demo it live.',
      format: 'Competition',
      capacity: 30,
      fee: 1500,
      openingAt: addDays(clockAt, 3),
      closingAt: addDays(clockAt, 5),
      owner: owner1._id,
    },
    {
      code: 'CMP602',
      title: 'Data Visualization Sprint',
      description:
        'Transform an open civic dataset into a clear, honest visual story and defend your design choices.',
      format: 'Competition',
      capacity: 20,
      fee: 1500,
      openingAt: addDays(clockAt, 4),
      closingAt: addDays(clockAt, 6),
      owner: owner2._id,
    },
    {
      code: 'UPP701',
      title: 'AR/VR Storytelling',
      description:
        'Explore spatial interfaces and build a short augmented-reality scene that tells a campus story.',
      format: 'Workshop',
      capacity: 10,
      fee: 4500,
      openingAt: addDays(clockAt, 6),
      closingAt: addDays(clockAt, 7),
      owner: owner2._id,
    },
    // Draft records demonstrate organizer/admin visibility and are never part
    // of public totals, listings or deadlines.
    {
      code: 'DRF801',
      title: 'Campus Sustainability Dashboard',
      description:
        'Design and build a dashboard that turns campus energy and water data into practical sustainability actions.',
      format: 'Workshop',
      capacity: 18,
      fee: 0,
      openingAt: addDays(clockAt, 2),
      closingAt: addDays(clockAt, 3),
      owner: owner1._id,
      published: false,
    },
    {
      code: 'DRF802',
      title: 'Embedded Systems Design Sprint',
      description:
        'Prototype a small sensor-driven device, program its firmware and present a working demonstration.',
      format: 'Competition',
      capacity: 16,
      fee: 2000,
      openingAt: addDays(clockAt, 2),
      closingAt: addDays(clockAt, 4),
      owner: owner2._id,
      published: false,
    },
  ];
}

/**
 * Seed the database. Safe to run repeatedly: existing festival configuration is
 * kept, users are matched by normalized email, and events by immutable code.
 */
export async function seedDatabase(config, options = {}) {
  const {
    reset = false,
    logger = () => {},
    seedOptions = readSeedOptions(process.env),
  } = options;

  if (reset) {
    await Promise.all([
      Event.deleteMany({}),
      Entry.deleteMany({}),
      Team.deleteMany({}),
      Invitation.deleteMany({}),
      Notice.deleteMany({}),
      User.deleteMany({}),
      FestivalConfig.deleteMany({}),
      ConstraintLock.deleteMany({}),
      Event.db.collection('sessions').deleteMany({}),
    ]);
    logger('Cleared events, registrations, users, festival configuration and sessions (SEED_RESET).');
  }

  await Promise.all([
    User.init(),
    Event.init(),
    Entry.init(),
    Team.init(),
    Invitation.init(),
    Notice.init(),
    FestivalConfig.init(),
  ]);

  let festival = await FestivalConfig.findById(FESTIVAL_CONFIG_ID);
  if (!festival) {
    const clockAt = seedOptions.clockInput
      ? parsePakistanDateTime(seedOptions.clockInput, 'Seed clock')
      : roundToMinute(new Date());

    const firstDate = parseDateOnly(
      seedOptions.firstDateInput ||
        addDaysToDateString(toPakistanDateString(clockAt), 14),
      'Seed first date',
    );

    if (clockAt.getTime() >= dateStringToStartDate(firstDate).getTime()) {
      throw new Error('Seed clock must be strictly before 00:00 on the first festival date.');
    }

    festival = await FestivalConfig.create({
      _id: FESTIVAL_CONFIG_ID,
      title: requiredText(seedOptions.title || 'University Technology Festival', 'Festival title', {
        max: 120,
      }),
      firstDate,
      clockAt,
      datesLocked: true,
    });
    logger(
      `Created festival "${festival.title}" starting ${festival.firstDate} with clock ${toPakistanInputValue(festival.clockAt)} PKT.`,
    );
  } else {
    logger(
      `Keeping existing festival "${festival.title}" (first date ${festival.firstDate}, clock ${toPakistanInputValue(festival.clockAt)} PKT).`,
    );
  }

  const adminAccount = seedOptions.admin || {
    name: 'Festival Administrator',
    email: 'admin@festival.local',
    password: '',
  };
  const adminUser = await upsertUser({
    name: adminAccount.name,
    email: adminAccount.email,
    password: adminAccount.password,
    role: 'admin',
  });
  logger(
    `Seeded administrator ${adminUser.email} (${adminUser.name})${adminAccount.password ? '' : ' — no password configured, random sign-in password generated'}.`,
  );

  const judgeAccount = seedOptions.judge || {
    name: 'Festival Judge',
    email: 'judge@festival.local',
    password: '',
  };
  const judgeUser = await upsertUser({
    name: judgeAccount.name,
    email: judgeAccount.email,
    password: judgeAccount.password,
    role: 'judge',
  });
  logger(
    `Seeded judge ${judgeUser.email} (${judgeUser.name})${judgeAccount.password ? '' : ' — no password configured, random sign-in password generated'}.`,
  );

  const owners = [];
  for (let index = 0; index < seedOptions.organizers.length; index += 1) {
    const organizer = seedOptions.organizers[index];
    const user = await upsertUser({
      name: organizer.name,
      email: organizer.email,
      password: organizer.password,
      role: 'organizer',
    });
    owners.push(user);
    logger(
      `Seeded organizer ${user.email} (${user.name})${organizer.password ? '' : ' — no password configured, random sign-in password generated'}.`,
    );
  }

  if (seedOptions.participant) {
    const participant = await upsertUser({
      ...seedOptions.participant,
      role: 'participant',
    });
    logger(`Seeded participant ${participant.email} (${participant.name}).`);
  }

  const firstDateMidnight = dateStringToStartDate(festival.firstDate).getTime();
  const events = buildSeedEvents(festival.clockAt, owners);

  for (const eventData of events) {
    const opening = eventData.openingAt.getTime();
    const closing = eventData.closingAt.getTime();
    if (!(opening < closing)) {
      throw new Error(`Seed event ${eventData.code} must open before it closes.`);
    }
    if (!(closing < firstDateMidnight)) {
      throw new Error(
        `Seed event ${eventData.code} closes at or after the festival starts (${festival.firstDate}). Set a later SEED_FIRST_DATE or use SEED_RESET=true.`,
      );
    }

    const isPublished = eventData.published !== false;
    const existing = await Event.findOne({ code: eventData.code });
    if (existing) {
      existing.title = eventData.title;
      existing.description = eventData.description;
      existing.format = eventData.format;
      existing.capacity = eventData.capacity;
      existing.fee = eventData.fee;
      existing.openingAt = eventData.openingAt;
      existing.closingAt = eventData.closingAt;
      existing.owner = eventData.owner;
      existing.published = isPublished;
      await existing.save();
    } else {
      await Event.create({ ...eventData, published: isPublished });
    }
  }

  if (!festival.datesLocked) {
    festival.datesLocked = true;
    await festival.save();
  }

  const seededPublishedCount = events.filter((event) => event.published !== false).length;
  const seededDraftCount = events.length - seededPublishedCount;
  const summary = {
    festivalTitle: festival.title,
    firstDate: festival.firstDate,
    clockLocal: toPakistanInputValue(festival.clockAt),
    seededEvents: seededPublishedCount,
    seededDrafts: seededDraftCount,
    adminEmail: normalizeEmail(adminUser.email),
    judgeEmail: normalizeEmail(judgeUser.email),
    organizerEmails: owners.map((owner) => normalizeEmail(owner.email)),
    participantEmail: seedOptions.participant ? normalizeEmail(seedOptions.participant.email) : null,
  };
  logger(
    `Seed complete: ${summary.seededEvents} published events, ${summary.seededDrafts} drafts, 1 administrator, 1 judge, ${summary.organizerEmails.length} organizers${summary.participantEmail ? ', 1 participant' : ''}.`,
  );
  return summary;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const config = loadConfig();
  try {
    validateRuntimeConfig(config);
    const seedOptions = readSeedOptions(process.env);
    const reset = ['1', 'true', 'yes'].includes(
      String(process.env.SEED_RESET || '').trim().toLowerCase(),
    );
    await connectDb(config.mongoUri);
    await seedDatabase(config, {
      reset,
      seedOptions,
      logger: (message) => console.log(message),
    });
  } catch (error) {
    console.error('Seed failed:', error.message);
    process.exitCode = 1;
  } finally {
    await disconnectDb();
  }
}
