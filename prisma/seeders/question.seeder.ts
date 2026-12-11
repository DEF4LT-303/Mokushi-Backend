import { faker } from '@faker-js/faker';
import { CategoryType, PrismaClient, QuestionType } from '@prisma/client';
import { SEED_MODULE_SLUGS } from './module.seeder';

export async function seedQuestions(
  prisma: PrismaClient,
  modules: any[],
) {
  // If modules were not supplied in this run, fetch existing modules by seed slugs
  let modulesToUse = modules;
  if (!modulesToUse || !modulesToUse.length) {
    modulesToUse = await prisma.module.findMany({
      where: { slug: { in: SEED_MODULE_SLUGS } },
    });
  }

  const moduleIds = modulesToUse.map((m: any) => m.id);
  if (moduleIds.length) {
    await prisma.question.deleteMany({ where: { moduleId: { in: moduleIds } } });
  }

  const questions: any[] = [];
  for (const module of modulesToUse) {
    const questionCount = faker.number.int({ min: 5, max: 15 });

    for (let i = 0; i < questionCount; i++) {
      const questionData = generateQuestionData(module);
      const question = await prisma.question.create({
        data: {
          ...questionData,
          moduleId: module.id,
        },
      });
      questions.push(question);
    }
  }

  console.log(`❓ Seeded ${questions.length} questions across ${modulesToUse.length} modules`);
  return questions;
}

function generateQuestionData(module: any) {
  let questionType: QuestionType;
  if (module.categoryType === CategoryType.GRAMMAR) {
    questionType = QuestionType.GRAMMAR;
  } else if (module.categoryType === CategoryType.VOCABULARY) {
    if (module.slug.includes('kanji')) {
      questionType = QuestionType.KANJI;
    } else {
      questionType = faker.helpers.arrayElement([
        QuestionType.VOCABULARY,
        QuestionType.VOCABULARY,
        QuestionType.VOCABULARY,
        QuestionType.KANJI,
      ]);
    }
  } else {
    questionType = faker.helpers.arrayElement([
      QuestionType.VOCABULARY,
      QuestionType.GRAMMAR,
    ]);
  }

  const content = generateQuestionContent(module, questionType);
  const options = generateQuestionOptions(questionType, content);
  const correctAnswer = faker.helpers.arrayElement(options);
  const explanation = generateExplanation(questionType);

  return {
    content,
    options,
    correctAnswer,
    explanation,
    questionType,
  };
}

function generateQuestionContent(module: any, questionType: QuestionType) {
  if (questionType === QuestionType.GRAMMAR) {
    const patterns = [
      'これは___です。',
      '___は___です。',
      '___に___があります。',
      '___で___をします。',
      '___は___が好きです。',
    ];
    return faker.helpers.arrayElement(patterns);
  } else if (questionType === QuestionType.VOCABULARY) {
    const words = ['食べ物', '飲み物', '家族', '学校', '家', '車', '本', '友達'];
    const word = faker.helpers.arrayElement(words);
    return `「${word}」の意味は何ですか？`;
  } else if (questionType === QuestionType.KANJI) {
    const kanji = ['人', '大', '小', '山', '川', '田', '木', '火'];
    const kanjiChar = faker.helpers.arrayElement(kanji);
    return `「${kanjiChar}」の読み方は何ですか？`;
  }

  return faker.lorem.sentence();
}

function generateQuestionOptions(questionType: QuestionType, content: string) {
  if (questionType === QuestionType.GRAMMAR) {
    const options = ['は', 'が', 'を', 'に', 'で', 'と', 'から', 'まで'];
    return faker.helpers.arrayElements(options, 4);
  }

  const correctOptions = generateCorrectOptions(content);
  const wrongOptions = generateWrongOptions(content);
  const allOptions = [...correctOptions, ...wrongOptions];
  return faker.helpers.shuffle(allOptions).slice(0, 4);
}

function generateCorrectOptions(content: string) {
  if (content.includes('食べ物')) return ['food'];
  if (content.includes('飲み物')) return ['drink'];
  if (content.includes('家族')) return ['family'];
  if (content.includes('学校')) return ['school'];

  if (content.includes('人')) return ['ひと', 'じん'];
  if (content.includes('大')) return ['おお', 'だい'];
  if (content.includes('小')) return ['ちい', 'しょう'];
  if (content.includes('山')) return ['やま', 'さん'];
  if (content.includes('川')) return ['かわ', 'せん'];
  if (content.includes('田')) return ['た', 'でん'];
  if (content.includes('木')) return ['き', 'もく'];
  if (content.includes('火')) return ['ひ', 'か'];

  return ['正解1', '正解2'];
}

function generateWrongOptions(content: string) {
  if (
    content.includes('人') ||
    content.includes('大') ||
    content.includes('小') ||
    content.includes('山') ||
    content.includes('川') ||
    content.includes('田') ||
    content.includes('木') ||
    content.includes('火')
  ) {
    const wrongKanjiReadings = [
      'あか', 'あお', 'しろ', 'くろ', 'みどり',
      'みず', 'つち', 'かぜ', 'そら', 'ほし',
      'つき', 'たいよう', 'はな', 'き', 'いえ',
    ];
    return faker.helpers.arrayElements(wrongKanjiReadings, 3);
  }

  const wrongOptions = [
    'wrong1', 'wrong2', 'wrong3', 'wrong4', 'wrong5',
    '間違い1', '間違い2', '間違い3', '間違い4',
  ];
  return faker.helpers.arrayElements(wrongOptions, 3);
}

function generateExplanation(questionType: QuestionType) {
  const explanations = {
    [QuestionType.GRAMMAR]: [
      'この文法は基本的な文型です。',
      'この表現は日常会話でよく使われます。',
      'この文法は丁寧語の形です。',
    ],
    [QuestionType.VOCABULARY]: [
      'この単語は基本的な語彙です。',
      'この言葉は漢字で書くことができます。',
      'この語彙はJLPTでよく出題されます。',
    ],
    [QuestionType.KANJI]: [
      'この漢字は音読みと訓読みがあります。',
      'この漢字は部首から成り立っています。',
      'この漢字は複数の読み方があります。',
    ],
  };

  return faker.helpers.arrayElement(explanations[questionType]);
}
