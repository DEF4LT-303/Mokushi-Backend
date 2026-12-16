import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

export async function seedLessonsAndGrammarRules(
  prisma: PrismaClient,
  modules: any[],
) {
  const targetModule =
    modules[0] ||
    (await prisma.module.findFirst({ orderBy: { createdAt: 'asc' } }));

  if (!targetModule) {
    console.warn('⚠️ No module available to attach lessons and grammar rules.');
    return { lessons: [], grammarRules: [] };
  }

  const moduleIds = modules.length
    ? modules.map((m: any) => m.id)
    : [targetModule.id];

  // Clean existing grammar rules and lessons for target modules
  await prisma.grammarRule.deleteMany({
    where: { lesson: { moduleId: { in: moduleIds } } },
  });
  await prisma.lesson.deleteMany({ where: { moduleId: { in: moduleIds } } });

  const jsonPath = path.resolve(__dirname, '../data/lessons-grammar.json');
  const rawData = fs.readFileSync(jsonPath, 'utf-8');
  const lessonSeeds = JSON.parse(rawData);

  const createdLessons: any[] = [];
  const createdRules: any[] = [];

  for (const lessonSeed of lessonSeeds) {
    const lesson = await prisma.lesson.create({
      data: {
        title: lessonSeed.title,
        lessonNumber: lessonSeed.lessonNumber,
        moduleId: targetModule.id,
      },
    });
    createdLessons.push(lesson);

    for (const ruleSeed of lessonSeed.grammarRules) {
      const rule = await prisma.grammarRule.create({
        data: {
          japanese: ruleSeed.japanese,
          romaji: ruleSeed.romaji,
          englishTitle: ruleSeed.englishTitle,
          description: ruleSeed.description,
          structurePattern: ruleSeed.structurePattern,
          usageNotes: ruleSeed.usageNotes,
          lessonId: lesson.id,
          examples: {
            create: ruleSeed.examples.map((example: any) => ({
              japaneseSentence: example.japaneseSentence,
              englishTranslation: example.englishTranslation,
            })),
          },
        },
      });
      createdRules.push(rule);
    }
  }

  console.log(
    `📘 Seeded ${createdLessons.length} lessons and ${createdRules.length} grammar rules`,
  );
  return { lessons: createdLessons, grammarRules: createdRules };
}

export async function seedRuleModels(prisma: PrismaClient, modules: any[]) {
  const jsonPath = path.resolve(__dirname, '../data/rules.json');
  const rawData = fs.readFileSync(jsonPath, 'utf-8');
  const ruleSeeds = JSON.parse(rawData);

  const ruleNames = ruleSeeds.map((r: any) => r.name);
  await prisma.rule.deleteMany({ where: { name: { in: ruleNames } } });

  const moduleMap = modules.reduce((map: Record<string, any>, mod: any) => {
    map[mod.slug] = mod;
    return map;
  }, {} as Record<string, any>);

  const createdRules: any[] = [];
  for (const seed of ruleSeeds) {
    const linkedModule = moduleMap[seed.moduleSlug];
    const rule = await prisma.rule.create({
      data: {
        name: seed.name,
        rules: seed.rules,
        ...(linkedModule
          ? { modules: { connect: { id: linkedModule.id } } }
          : {}),
      },
    });
    createdRules.push(rule);
  }

  console.log(`📗 Seeded ${createdRules.length} module rule records`);
  return createdRules;
}
