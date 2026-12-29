import { PrismaClient } from '@prisma/client';
import { seedAnalyticsDemo } from './seeders/analytics-demo.seeder';
import { seedSampleAttempts } from './seeders/attempt.seeder';
import {
  seedLessonsAndGrammarRules,
  seedRuleModels,
} from './seeders/grammar-rule.seeder';
import { seedModules } from './seeders/module.seeder';
import { seedPaymentPlans } from './seeders/payment-plan.seeder';
import { seedQuestions } from './seeders/question.seeder';
import { seedQuizzes } from './seeders/quiz.seeder';
import { seedRapidFire } from './seeders/rapid-fire.seeder';
import { seedUsers } from './seeders/user.seeder';

const prisma = new PrismaClient();

// CLI parsing: pass argument flags like `users`, `plans`, `modules`, `rapid-fire`, or `all`
const requested = process.argv.slice(2).map((s) => s.toLowerCase());

function shouldRun(name: string): boolean {
  if (!requested.length) return true; // default no args -> run all
  return requested.includes(name.toLowerCase()) || requested.includes('all');
}

async function main() {
  console.log('🌱 Starting database seeding...');
  console.log('🧹 Running targeted cleanup per requested seed');

  let users: any[] = [];
  let modules: any[] = [];
  let questions: any[] = [];
  let quizzes: any[] = [];

  // 1. Users
  if (shouldRun('users')) {
    users = await seedUsers(prisma);
  }

  // 2. Modules
  if (shouldRun('modules')) {
    modules = await seedModules(prisma);
    await seedLessonsAndGrammarRules(prisma, modules);
  }

  // 3. Grammar rules & lessons (standalone command)
  if (shouldRun('rules')) {
    await seedLessonsAndGrammarRules(prisma, modules);
  }

  // 4. Rule models
  if (shouldRun('rule-models')) {
    await seedRuleModels(prisma, modules);
  }

  // 5. Questions
  if (shouldRun('questions')) {
    questions = await seedQuestions(prisma, modules);
  }

  // 6. Quizzes
  if (shouldRun('quizzes')) {
    quizzes = await seedQuizzes(prisma, questions, modules);
  }

  // 7. Attempts
  if (shouldRun('attempts')) {
    await seedSampleAttempts(prisma, users, quizzes);
  }

  // 8. Rapid Fire
  if (shouldRun('rapid-fire') || shouldRun('rapidfire')) {
    await seedRapidFire(prisma, users);
  }

  // 9. Payment Plans
  if (shouldRun('plans') || shouldRun('payment-plans')) {
    await seedPaymentPlans(prisma);
  }

  // 10. Analytics & Leaderboard Demo Data (standalone)
  if (requested.includes('analytics-demo')) {
    await seedAnalyticsDemo(prisma);
  }

  console.log('✅ Database seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
