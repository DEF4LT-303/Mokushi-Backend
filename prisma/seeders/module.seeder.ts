import { CategoryType, JlptLevel, PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

export const SEED_MODULE_SLUGS = [
  'n5-hiragana-reading',
  'n5-katakana-reading',
  'n5-basic-vocabulary',
  'n5-listening-basics',
  'n5-basic-kanji',
];

export async function seedModules(prisma: PrismaClient) {
  const jsonPath = path.resolve(__dirname, '../data/modules.json');
  const rawData = fs.readFileSync(jsonPath, 'utf-8');
  const modulesData = JSON.parse(rawData);

  // Clean previous seed modules by slug (cascades to related questions/quizConfigs/quizzes)
  await prisma.module.deleteMany({
    where: { slug: { in: SEED_MODULE_SLUGS } },
  });

  const createdModules: any[] = [];
  for (const moduleData of modulesData) {
    const module = await prisma.module.create({
      data: {
        slug: moduleData.slug,
        name: moduleData.name,
        description: moduleData.description,
        jlptLevel: moduleData.jlptLevel as JlptLevel,
        categoryType: moduleData.categoryType as CategoryType,
        learningObjectives: moduleData.learningObjectives,
        motivationalQuote: moduleData.motivationalQuote,
        instructions: moduleData.instructions,
        quizConfigs: {
          create: {
            name: `${moduleData.name} Default Config`,
            numQuestions: 10,
            durationSec: 600,
          },
        },
      },
      include: {
        quizConfigs: true,
      },
    });
    createdModules.push(module);
  }

  console.log(`📚 Seeded ${createdModules.length} modules`);
  return createdModules;
}
