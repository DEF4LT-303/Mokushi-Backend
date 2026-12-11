import { faker } from '@faker-js/faker';
import { PrismaClient, UserAttemptStatus } from '@prisma/client';
import { SEED_MODULE_SLUGS } from './module.seeder';

export async function seedSampleAttempts(
  prisma: PrismaClient,
  users: any[] = [],
  quizzes: any[] = [],
) {
  // If users were not passed, fetch existing seed users
  let usersToUse = users;
  if (!usersToUse || !usersToUse.length) {
    usersToUse = await prisma.user.findMany({
      where: { email: { contains: 'seed+' } },
      take: 10,
    });
  }

  // If quizzes were not passed, fetch existing seed quizzes
  let quizzesToUse = quizzes;
  if (!quizzesToUse || !quizzesToUse.length) {
    const existingModules = await prisma.module.findMany({
      where: { slug: { in: SEED_MODULE_SLUGS } },
    });
    const moduleIds = existingModules.map((m: any) => m.id);
    quizzesToUse = await prisma.quiz.findMany({
      where: {
        OR: [
          { title: 'JLPT N5 Practice Quiz' },
          { moduleId: { in: moduleIds } },
        ],
      },
    });
  }

  const attempts: any[] = [];
  if (!quizzesToUse.length || !usersToUse.length) return attempts;

  const quizIds = quizzesToUse.map((q: any) => q.id);
  await prisma.userAttempt.deleteMany({
    where: { quizId: { in: quizIds } },
  });

  const quiz = quizzesToUse[0];
  const quizQuestions = await prisma.quizQuestion.findMany({
    where: { quizId: quiz.id },
  });

  if (!quizQuestions.length) return attempts;

  // Create attempts for a few users
  for (let i = 1; i < Math.min(4, usersToUse.length); i++) {
    const user = usersToUse[i];
    let correctCount = 0;

    const userAttempt = await prisma.userAttempt.create({
      data: {
        userId: user.id,
        quizId: quiz.id,
        score: 0,
        status: UserAttemptStatus.COMPLETED,
        startedAt: new Date(),
        submittedAt: new Date(),
      },
    });

    for (const qq of quizQuestions) {
      const question = await prisma.question.findUnique({
        where: { id: qq.questionId },
      });
      const options = (question as any)?.options || [];
      const chosen = faker.helpers.arrayElement(
        options.length ? options : ['answer1'],
      );
      const correct = chosen === (question as any)?.correctAnswer;
      if (correct) correctCount++;

      await prisma.userAnswer.create({
        data: {
          userAttemptId: userAttempt.id,
          quizQuestionId: qq.id,
          answer: chosen as any,
          correct,
        },
      });
    }

    const pct = Math.round(
      (correctCount / (quizQuestions.length || 1)) * 100,
    );
    await prisma.userAttempt.update({
      where: { id: userAttempt.id },
      data: { score: pct },
    });

    attempts.push(userAttempt);
  }

  console.log(`🧪 Seeded ${attempts.length} sample user quiz attempts`);
  return attempts;
}
