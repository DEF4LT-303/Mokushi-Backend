import { JlptLevel, PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

interface EnglishLessonWord {
  word: string;
  reading: string;
  romaji: string;
  meaning: string;
  lesson: number;
}

export function getEnglishDataDir(): string {
  const candidatePaths = [
    path.resolve(__dirname, '../../../English'),
    path.resolve(__dirname, '../../English'),
    path.resolve(__dirname, '../English'),
    path.resolve(process.cwd(), '../English'),
    path.resolve(process.cwd(), 'English'),
    path.resolve(process.cwd(), '../..', 'English'),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `English lessons folder not found. Searched paths:\n${candidatePaths.join('\n')}`,
  );
}

export async function seedRapidFire(
  prisma: PrismaClient,
  users: any[] = [],
) {
  // Clean up previous seed user hard words & overall stats
  await prisma.hardWord.deleteMany({
    where: { user: { email: { contains: 'seed+' } } },
  });
  await prisma.rapidFireOverallStat.deleteMany({
    where: { user: { email: { contains: 'seed+' } } },
  });

  const rapidFireLessons = await createRapidFireLessons(prisma);

  const usersForStats = users.length
    ? users
    : await prisma.user.findMany({
        where: { email: { contains: 'seed+' } },
        take: 5,
      });

  let rapidFireOverallStats: any[] = [];
  if (usersForStats.length && rapidFireLessons.length) {
    rapidFireOverallStats = await createRapidFireStats(
      prisma,
      usersForStats,
      rapidFireLessons,
    );
    console.log(`📊 Seeded ${rapidFireOverallStats.length} sample rapid-fire stats`);
  }

  return { rapidFireLessons, rapidFireOverallStats };
}

async function createRapidFireLessons(prisma: PrismaClient) {
  const englishDir = getEnglishDataDir();
  console.log(`📂 Reading English lesson data from: ${englishDir}`);

  const files = fs
    .readdirSync(englishDir)
    .filter((file) => /^lesson\d+\.json$/i.test(file));

  // Sort files numerically by lesson number
  files.sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ''), 10);
    const numB = parseInt(b.replace(/\D/g, ''), 10);
    return numA - numB;
  });

  const createdLessons: any[] = [];
  let totalWordsCount = 0;

  for (const file of files) {
    const filePath = path.join(englishDir, file);
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const rawWords: EnglishLessonWord[] = JSON.parse(fileContent);

    if (!rawWords.length) {
      continue;
    }

    const lessonNumber = rawWords[0].lesson;
    const isPremium = lessonNumber > 5; // Free: lessons 1-5; Premium: lessons 6-25
    const title = `Lesson ${lessonNumber}: Vocabulary`;

    // Upsert the lesson record
    const rapidFireLesson = await prisma.rapidFireLesson.upsert({
      where: {
        jlptLevel_lessonNumber: {
          jlptLevel: JlptLevel.N5,
          lessonNumber,
        },
      },
      update: {
        title,
        isPremium,
      },
      create: {
        title,
        lessonNumber,
        jlptLevel: JlptLevel.N5,
        isPremium,
      },
    });

    // Clean up existing words for this lesson before seeding fresh words
    await prisma.rapidFireWord.deleteMany({
      where: { rapidFireLessonId: rapidFireLesson.id },
    });

    // Batch insert vocabulary words
    await prisma.rapidFireWord.createMany({
      data: rawWords.map((item) => ({
        word: item.word.trim(),
        reading: item.reading.trim(),
        romaji: item.romaji.trim(),
        meaning: item.meaning.trim(),
        rapidFireLessonId: rapidFireLesson.id,
      })),
    });

    const fullLesson = await prisma.rapidFireLesson.findUnique({
      where: { id: rapidFireLesson.id },
      include: { words: true },
    });

    if (fullLesson) {
      createdLessons.push(fullLesson);
      totalWordsCount += fullLesson.words.length;
    }
  }

  console.log(
    `⚡ Seeded ${createdLessons.length} rapid-fire lessons with ${totalWordsCount} vocabulary words`,
  );
  return createdLessons;
}

async function createRapidFireStats(
  prisma: PrismaClient,
  users: any[],
  rapidFireLessons: any[],
) {
  const overallStats: any[] = [];
  if (!users.length || !rapidFireLessons.length) return overallStats;

  const seedUser =
    users.find((u: any) => u.email?.includes('seed+')) || users[0];
  if (!seedUser) return overallStats;

  // Clean up any existing overall stat and hard words for this seed user
  await prisma.hardWord.deleteMany({
    where: { userId: seedUser.id },
  });
  await prisma.rapidFireOverallStat.deleteMany({
    where: { userId: seedUser.id, jlptLevel: JlptLevel.N5 },
  });

  const firstLesson = rapidFireLessons[0];
  const overallStat = await prisma.rapidFireOverallStat.create({
    data: {
      userId: seedUser.id,
      jlptLevel: JlptLevel.N5,
      masteryRate: 80,
      totalHardWords: 2,
      totalLessons: rapidFireLessons.length,
      totalAnswers: 10,
      totalCorrect: 8,
      lessonStats: {
        create: rapidFireLessons.map((lesson) => ({
          rapidFireLessonId: lesson.id,
          userId: seedUser.id,
          lessonNumber: lesson.lessonNumber,
          totalWords: lesson.words.length,
          masteryRate: lesson.lessonNumber === 1 ? 80 : 0,
          totalAnswers: lesson.lessonNumber === 1 ? 10 : 0,
          totalCorrect: lesson.lessonNumber === 1 ? 8 : 0,
          lastPracticed: lesson.lessonNumber === 1 ? new Date() : null,
        })),
      },
      lessonsPracticed: {
        connect: [{ id: firstLesson.id }],
      },
    },
    include: { lessonStats: true },
  });

  overallStats.push(overallStat);

  // Mark first two words of first lesson as hard for seed user
  try {
    const firstLessonWords = firstLesson?.words || [];
    const hardRecords = firstLessonWords.slice(0, 2).map((w: any) => ({
      userId: seedUser.id,
      rapidFireWordId: w.id,
    }));
    if (hardRecords.length) {
      await prisma.hardWord.createMany({ data: hardRecords });
    }
  } catch (err) {
    // Ignore error if already exists
  }

  return overallStats;
}
