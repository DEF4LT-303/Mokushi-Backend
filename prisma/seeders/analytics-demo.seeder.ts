import {
  JlptLevel,
  PrismaClient,
  Role,
  UserAttemptStatus,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';

type PaceProfile = 'RUSHING' | 'BALANCED' | 'THOROUGH';

interface DemoLearnerSpec {
  slug: string;
  firstName: string;
  lastName: string;
  /** Target average normalized score (0-100) */
  targetAvg: number;
  /** Number of completed quiz attempts to generate */
  attemptsCount: number;
  pace: PaceProfile;
  /** Whether to also populate rich Rapid-Fire stats & hard words */
  seedRapidFire?: boolean;
}

const DEMO_LEARNERS: DemoLearnerSpec[] = [
  // 80-100% bracket
  { slug: 'hana', firstName: 'Hana', lastName: 'Sato', targetAvg: 94, attemptsCount: 14, pace: 'BALANCED', seedRapidFire: true },
  { slug: 'kenji', firstName: 'Kenji', lastName: 'Takahashi', targetAvg: 89, attemptsCount: 12, pace: 'BALANCED', seedRapidFire: true },
  { slug: 'yuki', firstName: 'Yuki', lastName: 'Tanaka', targetAvg: 85, attemptsCount: 11, pace: 'THOROUGH', seedRapidFire: true },
  { slug: 'sora', firstName: 'Sora', lastName: 'Watanabe', targetAvg: 82, attemptsCount: 10, pace: 'RUSHING' },

  // 60-80% bracket
  { slug: 'ren', firstName: 'Ren', lastName: 'Kobayashi', targetAvg: 75, attemptsCount: 18, pace: 'BALANCED', seedRapidFire: true },
  { slug: 'mei', firstName: 'Mei', lastName: 'Nakamura', targetAvg: 71, attemptsCount: 12, pace: 'BALANCED', seedRapidFire: true },
  { slug: 'taro', firstName: 'Taro', lastName: 'Yamamoto', targetAvg: 66, attemptsCount: 9, pace: 'THOROUGH' },
  { slug: 'aoi', firstName: 'Aoi', lastName: 'Ito', targetAvg: 62, attemptsCount: 8, pace: 'RUSHING' },

  // 40-60% bracket
  { slug: 'haru', firstName: 'Haru', lastName: 'Kato', targetAvg: 55, attemptsCount: 10, pace: 'BALANCED', seedRapidFire: true },
  { slug: 'rina', firstName: 'Rina', lastName: 'Yoshida', targetAvg: 48, attemptsCount: 7, pace: 'RUSHING' },
  { slug: 'daiki', firstName: 'Daiki', lastName: 'Yamada', targetAvg: 43, attemptsCount: 6, pace: 'THOROUGH' },

  // 20-40% bracket
  { slug: 'kaito', firstName: 'Kaito', lastName: 'Sasaki', targetAvg: 34, attemptsCount: 6, pace: 'RUSHING' },
  { slug: 'yuna', firstName: 'Yuna', lastName: 'Yamaguchi', targetAvg: 26, attemptsCount: 5, pace: 'THOROUGH' },

  // 0-20% bracket
  { slug: 'sato', firstName: 'Sato', lastName: 'Matsumoto', targetAvg: 16, attemptsCount: 5, pace: 'RUSHING' },
];

function randFloat(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randInt(min: number, max: number): number {
  return Math.floor(randFloat(min, max + 1));
}

function pickUtilization(pace: PaceProfile): number {
  if (pace === 'RUSHING') return randFloat(0.18, 0.38);
  if (pace === 'THOROUGH') return randFloat(0.82, 1.08);
  return randFloat(0.45, 0.78);
}

export async function seedAnalyticsDemo(prisma: PrismaClient) {
  console.log('📊 Seeding analytics & leaderboard demo users...');

  // 1. Clean up ONLY previous analytics demo users (cascades their attempts, answers, rapid-fire stats, hard words)
  await prisma.user.deleteMany({
    where: { email: { startsWith: 'analytics+' } },
  });

  // 2. Load existing quizzes with questions and configs; if sparse, also create quizzes from modules that have questions
  let quizzes = await prisma.quiz.findMany({
    include: {
      module: { select: { id: true, name: true, categoryType: true, jlptLevel: true } },
      quizConfig: { select: { id: true, numQuestions: true, durationSec: true } },
      questions: {
        orderBy: { order: 'asc' },
        include: {
          question: {
            select: { id: true, options: true, correctAnswer: true },
          },
        },
      },
    },
  });

  quizzes = quizzes.filter((q) => q.questions.length > 0);

  // If there are modules with questions that don't have a quiz yet, create a quiz for them with dynamic configs
  const modulesWithQuizzes = new Set(quizzes.map((q) => q.moduleId).filter(Boolean));
  const allModules = await prisma.module.findMany({
    include: {
      questions: { take: 20 },
      quizConfigs: true,
    },
  });

  for (const mod of allModules) {
    if (modulesWithQuizzes.has(mod.id) || mod.questions.length === 0) continue;

    let config = mod.quizConfigs[0];
    if (!config) {
      const qCount = Math.min(mod.questions.length, randInt(6, 15));
      const secPerQ = randInt(20, 35);
      config = await prisma.quizConfig.create({
        data: {
          name: `${mod.name} Standard`,
          moduleId: mod.id,
          numQuestions: qCount,
          durationSec: qCount * secPerQ,
        },
      });
    }

    const pickedQuestions = mod.questions.slice(
      0,
      Math.min(mod.questions.length, config.numQuestions),
    );

    const createdQuiz = await prisma.quiz.create({
      data: {
        title: `${mod.name} Practice`,
        jlptLevel: mod.jlptLevel,
        moduleId: mod.id,
        quizConfigId: config.id,
        questions: {
          create: pickedQuestions.map((q, idx) => ({
            questionId: q.id,
            order: idx + 1,
          })),
        },
      },
      include: {
        module: { select: { id: true, name: true, categoryType: true, jlptLevel: true } },
        quizConfig: { select: { id: true, numQuestions: true, durationSec: true } },
        questions: {
          orderBy: { order: 'asc' },
          include: {
            question: {
              select: { id: true, options: true, correctAnswer: true },
            },
          },
        },
      },
    });

    quizzes.push(createdQuiz);
  }

  if (quizzes.length === 0) {
    console.warn(
      '⚠️ No quizzes with questions found in database. Run `npm run seed:modules`, `npm run seed:questions`, `npm run seed:quizzes` first.',
    );
    return;
  }

  // Load rapid-fire lessons & words for optional rapid-fire stats
  const rfLessonsN5 = await prisma.rapidFireLesson.findMany({
    where: { jlptLevel: JlptLevel.N5 },
    orderBy: { lessonNumber: 'asc' },
    include: { words: { select: { id: true } } },
  });

  const passwordHash = await bcrypt.hash('password123', 10);
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  let totalAttemptsCreated = 0;

  for (const spec of DEMO_LEARNERS) {
    const email = `analytics+${spec.slug}@mokushi.local`;
    const user = await prisma.user.create({
      data: {
        email,
        password: passwordHash,
        fullName: `${spec.firstName} ${spec.lastName}`,
        firstName: spec.firstName,
        lastName: spec.lastName,
        role: Role.USER,
        provider: 'local',
      },
    });

    // Generate attempts spread over the last 40 days with mild upward improvement
    for (let i = 0; i < spec.attemptsCount; i++) {
      const quiz = quizzes[(i + spec.slug.length) % quizzes.length];
      const qList = quiz.questions;
      const totalQ = qList.length;

      // Chronological spacing: oldest first, most recent within last 1-2 days
      const progressRatio =
        spec.attemptsCount > 1 ? i / (spec.attemptsCount - 1) : 1;
      const daysAgo = Math.round((1 - progressRatio) * 38) + (i === spec.attemptsCount - 1 ? 0 : 1);
      const submittedAt = new Date(
        now - daysAgo * DAY_MS - randInt(0, 8 * 3600 * 1000),
      );

      // Dynamic duration handling
      const configuredDuration =
        quiz.quizConfig?.durationSec ?? totalQ * 25;
      const utilization = pickUtilization(spec.pace);
      const elapsedSec = Math.max(
        totalQ * 4,
        Math.round(configuredDuration * utilization),
      );
      const startedAt = new Date(submittedAt.getTime() - elapsedSec * 1000);

      // Slight upward improvement trend + per-attempt jitter around targetAvg
      const trendShift = (progressRatio - 0.5) * 14;
      const jitter = randFloat(-10, 10);
      const desiredPct = Math.max(
        5,
        Math.min(100, spec.targetAvg + trendShift + jitter),
      );
      const targetCorrect = Math.max(
        0,
        Math.min(totalQ, Math.round((desiredPct / 100) * totalQ)),
      );

      // Build exact UserAnswer records
      let correctSoFar = 0;
      const answersData = qList.map((qq, idx) => {
        const remainingSlots = totalQ - idx;
        const remainingNeeded = targetCorrect - correctSoFar;
        const shouldBeCorrect =
          remainingNeeded > 0 &&
          (remainingNeeded >= remainingSlots || Math.random() < remainingNeeded / remainingSlots);

        if (shouldBeCorrect) correctSoFar++;

        const opts = Array.isArray(qq.question.options)
          ? (qq.question.options as string[])
          : [];
        const wrongOption =
          opts.find((o) => o !== qq.question.correctAnswer) ?? 'wrong_answer';

        return {
          quizQuestionId: qq.id,
          answer: shouldBeCorrect ? qq.question.correctAnswer : wrongOption,
          correct: shouldBeCorrect,
        };
      });

      const normalizedScore = Number(((correctSoFar / totalQ) * 100).toFixed(2));

      await prisma.userAttempt.create({
        data: {
          userId: user.id,
          quizId: quiz.id,
          score: correctSoFar,
          normalizedScore,
          status: UserAttemptStatus.COMPLETED,
          startedAt,
          submittedAt,
          userAnswers: {
            create: answersData,
          },
        },
      });
      totalAttemptsCreated++;
    }

    // Seed Rapid-Fire stats & hard words for featured demo users
    if (spec.seedRapidFire && rfLessonsN5.length > 0) {
      const practicedCount = Math.min(
        rfLessonsN5.length,
        Math.max(4, Math.round((spec.targetAvg / 100) * Math.min(15, rfLessonsN5.length))),
      );
      const practicedLessons = rfLessonsN5.slice(0, practicedCount);

      let overallAnswers = 0;
      let overallCorrect = 0;
      const hardWordIds: string[] = [];

      const lessonStatRows: Array<{
        rapidFireLessonId: string;
        lessonNumber: number;
        totalWords: number;
        masteryRate: number;
        totalAnswers: number;
        totalCorrect: number;
        lastPracticed: Date;
      }> = [];

      for (let li = 0; li < practicedLessons.length; li++) {
        const lesson = practicedLessons[li];
        const wordsCount = lesson.words.length;
        const totalAnswers = Math.max(10, wordsCount);
        // Mix of MASTERED (>=80%), PRACTICING (50-79%), NEEDS_WORK (<50%)
        const lessonMastery = Math.max(
          25,
          Math.min(100, Math.round(spec.targetAvg + randFloat(-22, 16))),
        );
        const totalCorrect = Math.round((lessonMastery / 100) * totalAnswers);
        overallAnswers += totalAnswers;
        overallCorrect += totalCorrect;

        lessonStatRows.push({
          rapidFireLessonId: lesson.id,
          lessonNumber: lesson.lessonNumber,
          totalWords: wordsCount,
          masteryRate: lessonMastery,
          totalAnswers,
          totalCorrect,
          lastPracticed: new Date(now - randInt(0, 20) * DAY_MS),
        });

        // Mark 1-4 hard words on weaker lessons
        if (lesson.words.length > 0 && (lessonMastery < 75 || li < 3)) {
          const hwCount = Math.min(lesson.words.length, randInt(1, 4));
          for (let h = 0; h < hwCount; h++) {
            hardWordIds.push(lesson.words[h].id);
          }
        }
      }

      const overallMastery =
        overallAnswers > 0
          ? Math.round((overallCorrect / overallAnswers) * 100)
          : 0;

      const overall = await prisma.rapidFireOverallStat.create({
        data: {
          userId: user.id,
          jlptLevel: JlptLevel.N5,
          masteryRate: overallMastery,
          totalHardWords: hardWordIds.length,
          totalLessons: rfLessonsN5.length,
          totalAnswers: overallAnswers,
          totalCorrect: overallCorrect,
          lessonsPracticed: {
            connect: practicedLessons.map((l) => ({ id: l.id })),
          },
        },
      });

      for (const row of lessonStatRows) {
        await prisma.rapidFireLessonStat.create({
          data: {
            overallStatId: overall.id,
            userId: user.id,
            rapidFireLessonId: row.rapidFireLessonId,
            lessonNumber: row.lessonNumber,
            totalWords: row.totalWords,
            masteryRate: row.masteryRate,
            totalAnswers: row.totalAnswers,
            totalCorrect: row.totalCorrect,
            lastPracticed: row.lastPracticed,
          },
        });
      }

      if (hardWordIds.length > 0) {
        await prisma.hardWord.createMany({
          data: hardWordIds.map((wordId) => ({
            userId: user.id,
            rapidFireWordId: wordId,
            createdAt: new Date(now - randInt(0, 15) * DAY_MS),
          })),
          skipDuplicates: true,
        });
      }
    }
  }

  console.log(
    `✅ Seeded ${DEMO_LEARNERS.length} demo learners with ${totalAttemptsCreated} varied quiz attempts across ${quizzes.length} quizzes!`,
  );
  console.log(
    '🔑 Demo login (password: password123): analytics+ren@mokushi.local (18 attempts, balanced) | analytics+hana@mokushi.local (top scorer) | analytics+rina@mokushi.local (rushing)',
  );
}
