import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { CategoryType, JlptLevel, PlanType, Role } from "@prisma/client";
import { DatabaseService } from "src/database/database.service";
import { CacheService } from "src/common/services/cache.service";
import { CreateGrammarRuleDto } from "./dto/create-grammar-rule.dto";
import { CreateLessonDto } from "./dto/create-lesson.dto";
import { CreateModuleDto } from "./dto/create-module.dto";
import { UpdateGrammarRuleDto } from "./dto/update-grammar-rule.dto";
import { UpdateLessonDto } from "./dto/update-lesson.dto";
import { UpdateModuleDto } from "./dto/update-module.dto";

@Injectable()
export class ModuleService {
  constructor(
    private readonly databaseService: DatabaseService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async create(createModuleDto: CreateModuleDto) {
    const { quizConfigs, ...moduleData } = createModuleDto;

    const created = await this.databaseService.module.create({
      data: {
        ...moduleData,
        ...(quizConfigs && quizConfigs.length > 0
          ? {
              quizConfigs: {
                create: quizConfigs,
              },
            }
          : {}),
      },
      include: {
        quizConfigs: true,
        lessons: { include: { grammarRules: true } },
      },
    });

    await this.cache?.invalidatePattern("module");
    return created;
  }

  async findMany(params: {
    jlptLevel?: string;
    categoryType?: string;
    skip?: number;
    take?: number;
  }) {
    const { jlptLevel, categoryType, skip, take } = params;
    const normalizedJlpt = jlptLevel?.toUpperCase() as JlptLevel;
    const normalizedCategory = categoryType?.toUpperCase() as CategoryType;

    const cacheKey = `module:list:${normalizedJlpt || "all"}:${normalizedCategory || "all"}:${skip ?? 0}:${take ?? "all"}`;
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const where = {
      jlptLevel:
        normalizedJlpt && Object.values(JlptLevel).includes(normalizedJlpt)
          ? normalizedJlpt
          : undefined,
      categoryType:
        normalizedCategory &&
        Object.values(CategoryType).includes(normalizedCategory)
          ? normalizedCategory
          : undefined,
    };

    const [modules, count] = await Promise.all([
      this.databaseService.module.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          quizConfigs: true,
          lessons: { include: { grammarRules: true } },
        },
      }),
      this.databaseService.module.count({ where }),
    ]);

    const result = {
      count,
      data: modules,
    };

    if (this.cache) {
      await this.cache.set(cacheKey, result, 1800); // 30 minutes TTL
    }

    return result;
  }

  async findOne(id: string) {
    const cacheKey = `module:${id}:details`;
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const module = await this.databaseService.module.findUnique({
      where: { id },
      include: {
        quizConfigs: true,
        lessons: { include: { grammarRules: true } },
      },
    });
    if (!module) {
      throw new NotFoundException(`Module with id '${id}' not found`);
    }

    if (this.cache) {
      await this.cache.set(cacheKey, module, 1800); // 30 minutes TTL
    }

    return module;
  }

  async update(id: string, updateModuleDto: UpdateModuleDto) {
    const existing = await this.databaseService.module.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Module with id '${id}' not found`);
    }

    const { quizConfigs, ...moduleData } = updateModuleDto;

    const updated = await this.databaseService.module.update({
      where: { id },
      data: {
        ...moduleData,
        ...(quizConfigs && quizConfigs.length > 0
          ? {
              quizConfigs: {
                create: quizConfigs,
              },
            }
          : {}),
      },
      include: {
        quizConfigs: true,
        lessons: { include: { grammarRules: true } },
      },
    });

    await this.cache?.invalidatePattern("module");
    return updated;
  }

  async remove(id: string) {
    const existing = await this.databaseService.module.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Module with id '${id}' not found`);
    }
    const deleted = await this.databaseService.module.delete({ where: { id } });
    await this.cache?.invalidatePattern("module");
    return deleted;
  }

  // * Quiz config management
  async getQuizConfigsByModule(moduleId: string) {
    return this.databaseService.quizConfig.findMany({
      where: { moduleId },
      orderBy: { numQuestions: "asc" },
    });
  }

  async createQuizConfig(
    moduleId: string,
    config: { name: string; numQuestions: number; durationSec: number },
  ) {
    const created = await this.databaseService.quizConfig.create({
      data: {
        ...config,
        moduleId,
      },
    });
    await this.cache?.invalidatePattern("module");
    return created;
  }

  async updateQuizConfig(
    configId: string,
    dto: { name: string; numQuestions: number; durationSec: number },
  ) {
    const existing = await this.databaseService.quizConfig.findFirst({
      where: { id: configId },
    });

    if (!existing) {
      throw new NotFoundException(`Quiz config '${configId}' not found`);
    }

    const updated = await this.databaseService.quizConfig.update({
      where: { id: configId },
      data: dto,
    });
    await this.cache?.invalidatePattern("module");
    return updated;
  }

  async deleteQuizConfig(configId: string) {
    const existing = await this.databaseService.quizConfig.findFirst({
      where: { id: configId },
    });

    if (!existing) {
      throw new NotFoundException(`Quiz config '${configId}' not found`);
    }

    const deleted = await this.databaseService.quizConfig.delete({
      where: { id: configId },
    });
    await this.cache?.invalidatePattern("module");
    return deleted;
  }
  // * Quiz config management

  async getQuizByModule(
    id: string,
    quizConfigId: string,
    user?: any,
    existingQuizId?: string,
  ) {
    const [module, quizConfig] = await Promise.all([
      this.databaseService.module.findUnique({ where: { id } }),
      this.databaseService.quizConfig.findUnique({
        where: { id: quizConfigId },
      }),
    ]);

    if (!module)
      throw new NotFoundException(`Module with id '${id}' not found`);
    if (!quizConfig || quizConfig.moduleId !== id) {
      throw new NotFoundException(
        `Quiz config with id '${quizConfigId}' not found for this module`,
      );
    }

    // Access control: if module is premium and user is not admin, verify bundle purchase
    if (module.isPremium && user?.role !== Role.ADMIN) {
      const userPurchases =
        user?.purchases ||
        (user?.id
          ? await this.databaseService.userPurchase.findMany({
              where: { userId: user.id },
              select: { planType: true },
            })
          : []);

      const hasN5 = userPurchases.some(
        (p: any) =>
          p.planType === PlanType.N5 ||
          p.planType === PlanType.N5_N4_BUNDLE ||
          p.planType === PlanType.N5_RAPID_FIRE_BUNDLE,
      );
      const hasN4 = userPurchases.some(
        (p: any) =>
          p.planType === PlanType.N4 ||
          p.planType === PlanType.N5_N4_BUNDLE ||
          p.planType === PlanType.N4_RAPID_FIRE_BUNDLE,
      );

      const hasAccess =
        (module.jlptLevel === JlptLevel.N5 && hasN5) ||
        (module.jlptLevel === JlptLevel.N4 && hasN4);

      if (!hasAccess) {
        throw new ForbiddenException(
          `Module '${module.name}' is locked. Please unlock the ${module.jlptLevel} plan or bundle to take quizzes.`,
        );
      }
    }

    const include = {
      questions: {
        orderBy: { order: "asc" as const },
        include: { question: true },
      },
      quizConfig: true,
    };

    // A resumed attempt keeps the quiz it was started with
    let quiz = existingQuizId
      ? await this.databaseService.quiz.findUniqueOrThrow({
          where: { id: existingQuizId },
          include,
        })
      : null;

    if (!quiz) {
      const moduleQuestions = await this.databaseService.question.findMany({
        where: { moduleId: id },
        select: { id: true },
      });

      const shuffled = moduleQuestions.sort(() => 0.5 - Math.random());
      const selectedQuestions = shuffled.slice(0, quizConfig.numQuestions);

      quiz = await this.databaseService.quiz.create({
        data: {
          title: `${module.name} Quiz - ${quizConfig.name}`,
          jlptLevel: module.jlptLevel,
          moduleId: module.id,
          quizConfigId: quizConfig.id,
          questions: {
            createMany: {
              data: selectedQuestions.map((q, i) => ({
                questionId: q.id,
                order: i + 1,
              })),
            },
          },
        },
        include,
      });
    }

    return {
      module: {
        id: module.id,
        slug: module.slug,
        name: module.name,
        description: module.description,
        jlptLevel: module.jlptLevel,
        categoryType: module.categoryType,
        isPremium: module.isPremium,
      },
      quiz: {
        id: quiz.id,
        title: quiz.title,
        jlptLevel: quiz.jlptLevel,
        questionCount: quiz.questions.length,
        durationSec: quizConfig.durationSec,
        quizConfig: {
          id: quizConfig.id,
          name: quizConfig.name,
          numQuestions: quizConfig.numQuestions,
          durationSec: quizConfig.durationSec,
        },
        questions: quiz.questions.map((qq) => ({
          quizQuestionId: qq.id,
          questionId: qq.question.id,
          order: qq.order,
          content: qq.question.content,
          options: qq.question.options,
          questionType: qq.question.questionType,
        })),
      },
    };
  }

  async fetchAllModuleRules() {
    try {
      const rules = await this.databaseService.rule.findMany({
        orderBy: { createdAt: "asc" },
      });

      if (!rules || rules.length === 0) {
        throw new NotFoundException("No rules found");
      }

      return rules.map((rule) => ({
        id: rule.id,
        name: rule.name,
        rules: rule.rules,
      }));
    } catch (error) {
      throw new Error(
        `Failed to fetch rules: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  async getLessonsByModule(moduleId: string) {
    const moduleWithLessons = await this.databaseService.module.findUnique({
      where: { id: moduleId },
      include: {
        lessons: {
          include: { grammarRules: { include: { examples: true } } },
          orderBy: { lessonNumber: "asc" },
        },
      },
    });

    if (!moduleWithLessons) {
      throw new NotFoundException(`Module with id '${moduleId}' not found`);
    }

    return moduleWithLessons.lessons;
  }

  async createLesson(moduleId: string, dto: CreateLessonDto) {
    const module = await this.databaseService.module.findUnique({
      where: { id: moduleId },
    });

    if (!module) {
      throw new NotFoundException(`Module with id '${moduleId}' not found`);
    }

    return this.databaseService.lesson.create({
      data: {
        ...dto,
        moduleId,
      },
      include: { grammarRules: { include: { examples: true } } },
    });
  }

  async getLessonById(lessonId: string) {
    const lesson = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
      include: { grammarRules: { include: { examples: true } } },
    });

    if (!lesson) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    return lesson;
  }

  async updateLesson(lessonId: string, dto: UpdateLessonDto) {
    const existing = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
    });

    if (!existing) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    return this.databaseService.lesson.update({
      where: { id: lessonId },
      data: dto,
      include: { grammarRules: { include: { examples: true } } },
    });
  }

  async deleteLesson(lessonId: string) {
    const existing = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
    });

    if (!existing) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    return this.databaseService.lesson.delete({ where: { id: lessonId } });
  }

  async getRulesByLesson(lessonId: string) {
    const lessonWithRules = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
      include: {
        grammarRules: {
          include: { examples: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!lessonWithRules) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    return lessonWithRules.grammarRules;
  }

  async createRule(lessonId: string, dto: CreateGrammarRuleDto) {
    const lesson = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
    });

    if (!lesson) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    const { examples, ...ruleData } = dto;

    return this.databaseService.grammarRule.create({
      data: {
        ...ruleData,
        lessonId,
        ...(examples && examples.length > 0
          ? {
              examples: {
                create: examples,
              },
            }
          : {}),
      },
      include: { examples: true },
    });
  }

  async getRuleById(ruleId: string) {
    const rule = await this.databaseService.grammarRule.findUnique({
      where: { id: ruleId },
      include: { examples: true },
    });

    if (!rule) {
      throw new NotFoundException(`Grammar rule with id '${ruleId}' not found`);
    }

    return rule;
  }

  async updateRule(ruleId: string, dto: UpdateGrammarRuleDto) {
    const existing = await this.databaseService.grammarRule.findUnique({
      where: { id: ruleId },
    });

    if (!existing) {
      throw new NotFoundException(`Grammar rule with id '${ruleId}' not found`);
    }

    const { examples, ...ruleData } = dto;

    return this.databaseService.grammarRule.update({
      where: { id: ruleId },
      data: {
        ...ruleData,
        ...(examples && examples.length > 0
          ? {
              examples: {
                create: examples,
              },
            }
          : {}),
      },
      include: { examples: true },
    });
  }

  async deleteRule(ruleId: string) {
    const existing = await this.databaseService.grammarRule.findUnique({
      where: { id: ruleId },
    });

    if (!existing) {
      throw new NotFoundException(`Grammar rule with id '${ruleId}' not found`);
    }

    return this.databaseService.grammarRule.delete({ where: { id: ruleId } });
  }
}
