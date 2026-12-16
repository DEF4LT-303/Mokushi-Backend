import { faker } from '@faker-js/faker';
import { JlptLevel, PrismaClient } from '@prisma/client';
import { SEED_MODULE_SLUGS } from './module.seeder';

export async function seedQuizzes(
  prisma: PrismaClient,
  questions: any[] = [],
  modules: any[] = [],
  quizConfigs: any[] = [],
) {
  // If modules were not passed, fetch existing modules
  let modulesToUse = modules;
  if (!modulesToUse || !modulesToUse.length) {
    modulesToUse = await prisma.module.findMany({
      where: { slug: { in: SEED_MODULE_SLUGS } },
      include: { quizConfigs: true },
    });
  }

  const moduleIds = modulesToUse.map((m: any) => m.id);

  // If questions were not passed, fetch existing questions for these modules
  let questionsToUse = questions;
  if (!questionsToUse || !questionsToUse.length) {
    questionsToUse = await prisma.question.findMany({
      where: { moduleId: { in: moduleIds } },
    });
  }

  // If quizConfigs were not passed, collect from modules
  let configsToUse = quizConfigs;
  if (!configsToUse || !configsToUse.length) {
    configsToUse = modulesToUse.flatMap((m: any) => m.quizConfigs ?? []);
  }

  // Clean previous seed quizzes
  await prisma.quiz.deleteMany({
    where: {
      OR: [
        { title: 'JLPT N5 Practice Quiz' },
        { moduleId: { in: moduleIds } },
      ],
    },
  });

  const quizzes: any[] = [];

  // 1. Create N5 aggregated quiz
  const n5ModuleIds = modulesToUse
    .filter((m: any) => m.jlptLevel === JlptLevel.N5)
    .map((m: any) => m.id);

  const n5Questions = questionsToUse.filter((q: any) =>
    n5ModuleIds.includes(q.moduleId),
  );

  if (n5Questions.length > 0) {
    const n5Quiz = await prisma.quiz.create({
      data: {
        title: 'JLPT N5 Practice Quiz',
        jlptLevel: JlptLevel.N5,
      },
    });

    const selectedN5Questions = faker.helpers.arrayElements(
      n5Questions,
      Math.min(10, n5Questions.length),
    );

    for (let i = 0; i < selectedN5Questions.length; i++) {
      await prisma.quizQuestion.create({
        data: {
          quizId: n5Quiz.id,
          questionId: selectedN5Questions[i].id,
          order: i + 1,
        },
      });
    }

    quizzes.push(n5Quiz);
  }

  // 2. Create module-specific quizzes using quiz configs
  for (const qc of configsToUse) {
    const moduleQuestions = questionsToUse.filter(
      (q: any) => q.moduleId === qc.moduleId,
    );
    if (moduleQuestions.length === 0) continue;

    const targetModule = modulesToUse.find((m: any) => m.id === qc.moduleId);
    const quiz = await prisma.quiz.create({
      data: {
        title: `${qc.name} - ${faker.word.noun()}`,
        jlptLevel: targetModule?.jlptLevel || JlptLevel.N5,
        moduleId: qc.moduleId,
        quizConfigId: qc.id,
      },
    });

    const selected = faker.helpers.arrayElements(
      moduleQuestions,
      Math.min(qc.numQuestions, moduleQuestions.length),
    );

    for (let i = 0; i < selected.length; i++) {
      await prisma.quizQuestion.create({
        data: {
          quizId: quiz.id,
          questionId: selected[i].id,
          order: i + 1,
        },
      });
    }

    quizzes.push(quiz);
  }

  console.log(`📝 Seeded ${quizzes.length} quizzes`);
  return quizzes;
}
