import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { CacheService } from "../common/services/cache.service";
import { CreateGrammarRuleDto } from "../module/dto/create-grammar-rule.dto";
import { CreateLessonDto } from "../module/dto/create-lesson.dto";
import { UpdateGrammarRuleDto } from "../module/dto/update-grammar-rule.dto";
import { UpdateLessonDto } from "../module/dto/update-lesson.dto";

@Injectable()
export class LessonsService {
  constructor(
    private readonly databaseService: DatabaseService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async getAllLessonsWithRules() {
    const cacheKey = "lessons:all";
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const lessons = await this.databaseService.lesson.findMany({
      orderBy: { lessonNumber: "asc" },
      include: { grammarRules: { include: { examples: true } } },
    });

    if (this.cache) {
      await this.cache.set(cacheKey, lessons, 1800); // 30 mins TTL
    }

    return lessons;
  }

  async getLessonsByModule(moduleId: string) {
    const cacheKey = `lessons:module:${moduleId}`;
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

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

    if (this.cache) {
      await this.cache.set(cacheKey, moduleWithLessons.lessons, 1800);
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

    const created = await this.databaseService.lesson.create({
      data: {
        ...dto,
        moduleId,
      },
      include: { grammarRules: { include: { examples: true } } },
    });

    await this.cache?.invalidatePattern("lesson");
    await this.cache?.invalidatePattern("module");
    return created;
  }

  async getLessonById(lessonId: string) {
    const cacheKey = `lesson:${lessonId}:details`;
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const lesson = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
      include: { grammarRules: { include: { examples: true } } },
    });

    if (!lesson) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    if (this.cache) {
      await this.cache.set(cacheKey, lesson, 1800);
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

    const updated = await this.databaseService.lesson.update({
      where: { id: lessonId },
      data: dto,
      include: { grammarRules: { include: { examples: true } } },
    });

    await this.cache?.invalidatePattern("lesson");
    await this.cache?.invalidatePattern("module");
    return updated;
  }

  async deleteLesson(lessonId: string) {
    const existing = await this.databaseService.lesson.findUnique({
      where: { id: lessonId },
    });

    if (!existing) {
      throw new NotFoundException(`Lesson with id '${lessonId}' not found`);
    }

    const deleted = await this.databaseService.lesson.delete({
      where: { id: lessonId },
    });
    await this.cache?.invalidatePattern("lesson");
    await this.cache?.invalidatePattern("module");
    return deleted;
  }

  async getRulesByLesson(lessonId: string) {
    const cacheKey = `rules:lesson:${lessonId}`;
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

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

    if (this.cache) {
      await this.cache.set(cacheKey, lessonWithRules.grammarRules, 1800);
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

    const created = await this.databaseService.grammarRule.create({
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

    await this.cache?.invalidatePattern("rule");
    await this.cache?.invalidatePattern("lesson");
    await this.cache?.invalidatePattern("module");
    return created;
  }

  async getRuleById(ruleId: string) {
    const cacheKey = `rule:${ruleId}:details`;
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const rule = await this.databaseService.grammarRule.findUnique({
      where: { id: ruleId },
      include: { examples: true },
    });

    if (!rule) {
      throw new NotFoundException(`Grammar rule with id '${ruleId}' not found`);
    }

    if (this.cache) {
      await this.cache.set(cacheKey, rule, 1800);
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

    const updated = await this.databaseService.grammarRule.update({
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

    await this.cache?.invalidatePattern("rule");
    await this.cache?.invalidatePattern("lesson");
    await this.cache?.invalidatePattern("module");
    return updated;
  }

  async deleteRule(ruleId: string) {
    const existing = await this.databaseService.grammarRule.findUnique({
      where: { id: ruleId },
    });

    if (!existing) {
      throw new NotFoundException(`Grammar rule with id '${ruleId}' not found`);
    }

    const deleted = await this.databaseService.grammarRule.delete({
      where: { id: ruleId },
    });
    await this.cache?.invalidatePattern("rule");
    await this.cache?.invalidatePattern("lesson");
    await this.cache?.invalidatePattern("module");
    return deleted;
  }
}
