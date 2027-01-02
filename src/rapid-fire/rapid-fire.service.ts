import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { JlptLevel, PlanType, Role } from "@prisma/client";
import { CacheService } from "../common/services/cache.service";
import { DatabaseService } from "../database/database.service";
import { RapidFireLessonOverviewDto } from "./dto/lesson-detail.dto";
import { RapidFireLessonStatDto } from "./dto/lesson-stat.dto";
import { OverallStatsDto } from "./dto/overall-stats.dto";
import {
  QueryRapidFireLessonsDto,
  QueryRapidFireWordsDto,
} from "./dto/query-rapid-fire.dto";
import { SubmitRapidFireAnswersResponseDto } from "./dto/rapid-fire-answer-response.dto";
import { SubmitRapidFireAnswersDto } from "./dto/rapid-fire-answer.dto";
import { RapidFireLessonDto } from "./dto/rapid-fire-lesson.dto";
import {
  RapidFireWordDetailDto,
  RapidFireWordDto,
  ToggleHardWordResponseDto,
} from "./dto/rapid-fire-word.dto";

const MAX_WORDS_PAGE_SIZE = 50;

@Injectable()
export class RapidFireService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cache: CacheService,
  ) { }

  private cacheKey(userId: string, level: JlptLevel) {
    return `rapidfire:stats:${userId}:${level}`;
  }

  parseOptionalLevel(raw?: string): JlptLevel | undefined {
    if (!raw) return undefined;
    const normalized = raw.toUpperCase();
    if (!(normalized in JlptLevel)) {
      throw new BadRequestException(`Invalid jlptLevel '${raw}'`);
    }
    return normalized as JlptLevel;
  }

  /* ------------------------------------------------------------------ */
  /* Entitlement Helpers (Single Source of Truth)                       */
  /* ------------------------------------------------------------------ */

  private async getUserPurchases(
    userId?: string,
    user?: any,
  ): Promise<Array<{ planType: PlanType }>> {
    if (!userId || user?.role === Role.ADMIN) return [];
    if (Array.isArray(user?.purchases)) return user.purchases;
    const rows = await this.databaseService.userPurchase.findMany({
      where: { userId },
      select: { planType: true },
    });
    return rows ?? [];
  }

  private hasEntitlementForLevel(
    jlptLevel: JlptLevel,
    purchases: Array<{ planType: PlanType }>,
    role?: Role,
  ): boolean {
    if (role === Role.ADMIN) return true;
    if (jlptLevel === JlptLevel.N5) {
      return purchases.some(
        (p) =>
          p.planType === PlanType.RAPID_FIRE_N5 ||
          p.planType === PlanType.N5_RAPID_FIRE_BUNDLE,
      );
    }
    if (jlptLevel === JlptLevel.N4) {
      return purchases.some(
        (p) =>
          p.planType === PlanType.RAPID_FIRE_N4 ||
          p.planType === PlanType.N4_RAPID_FIRE_BUNDLE,
      );
    }
    return false;
  }

  async checkUserLessonAccess(
    lesson: { isPremium: boolean; jlptLevel: JlptLevel },
    userId?: string,
    user?: any,
  ): Promise<boolean> {
    if (!lesson.isPremium) return true;
    if (!userId) return false;
    if (user?.role === Role.ADMIN) return true;

    const purchases = await this.getUserPurchases(userId, user);
    return this.hasEntitlementForLevel(lesson.jlptLevel, purchases, user?.role);
  }

  private async assertUserLessonAccess(
    lesson: { title: string; isPremium: boolean; jlptLevel: JlptLevel },
    userId?: string,
    user?: any,
    actionVerb = "practice",
  ): Promise<void> {
    const hasAccess = await this.checkUserLessonAccess(lesson, userId, user);
    if (!hasAccess) {
      throw new ForbiddenException(
        `Rapid-Fire lesson '${lesson.title}' is locked. Please unlock the Rapid Fire ${lesson.jlptLevel} plan or bundle to ${actionVerb}.`,
      );
    }
  }

  /* ------------------------------------------------------------------ */
  /* Stats & Session Endpoints (Compact Payloads)                       */
  /* ------------------------------------------------------------------ */

  async getCombinedStats(userId: string, jlptLevel?: JlptLevel) {
    const level = jlptLevel ?? JlptLevel.N5;
    const cacheKey = this.cacheKey(userId, level);

    const cached = await this.cache.get(cacheKey);
    if (cached) return cached;

    const [overall, lessons] = await Promise.all([
      this.getOrCreateOverallStat(userId, level),
      this.databaseService.rapidFireLesson.findMany({
        where: { jlptLevel: level },
        select: {
          id: true,
          title: true,
          lessonNumber: true,
          isPremium: true,
          _count: { select: { words: true } },
        },
        orderBy: { lessonNumber: "asc" },
      }),
    ]);

    const lessonIds = lessons.map((l) => l.id);

    // Fetch only counts/IDs instead of full word objects to keep payload compact
    const [stats, hardMarks] = await Promise.all([
      this.databaseService.rapidFireLessonStat.findMany({
        where: { overallStatId: overall.id },
      }),
      lessonIds.length > 0
        ? this.databaseService.hardWord.findMany({
          where: {
            userId,
            rapidFireWord: { rapidFireLessonId: { in: lessonIds } },
          },
          select: {
            rapidFireWord: { select: { rapidFireLessonId: true } },
          },
        })
        : Promise.resolve([]),
    ]);

    const statByLessonId = new Map(stats.map((s) => [s.rapidFireLessonId, s]));
    const hardCountByLesson: Record<string, number> = {};
    for (const hm of hardMarks) {
      const lid = hm.rapidFireWord.rapidFireLessonId;
      hardCountByLesson[lid] = (hardCountByLesson[lid] ?? 0) + 1;
    }

    const lessonDtos: RapidFireLessonStatDto[] = lessons.map((lesson) => {
      const stat = statByLessonId.get(lesson.id);
      return {
        lessonId: lesson.id,
        lessonNumber: lesson.lessonNumber,
        lessonTitle: lesson.title,
        isPremium: lesson.isPremium,
        totalWords: lesson._count.words,
        masteryRate: stat?.masteryRate ?? 0,
        hardWordCount: hardCountByLesson[lesson.id] ?? 0,
        totalAnswers: stat?.totalAnswers ?? 0,
        totalCorrect: stat?.totalCorrect ?? 0,
        lastPracticed: stat?.lastPracticed
          ? stat.lastPracticed.toISOString()
          : undefined,
      };
    });

    const overallDto = this.mapOverallStatToDto(
      {
        ...overall,
        totalLessons: lessons.length || overall.totalLessons,
        totalHardWords: hardMarks.length,
      },
      lessonDtos,
    );

    const result = {
      overall: overallDto,
      lessons: lessonDtos,
    };

    await this.cache.set(cacheKey, result, 30);
    return result;
  }

  async getOverallStats(
    userId: string,
    jlptLevel?: JlptLevel,
  ): Promise<OverallStatsDto> {
    const level = jlptLevel ?? JlptLevel.N5;
    const overall = await this.getOrCreateOverallStat(userId, level);
    return this.mapOverallStatToDto(overall);
  }

  async getLessonStats(
    userId: string,
    jlptLevel?: JlptLevel,
  ): Promise<RapidFireLessonStatDto[]> {
    const level = jlptLevel ?? JlptLevel.N5;
    const combined = await this.getCombinedStats(userId, level);
    return combined.lessons;
  }

  async getLessonDetail(
    userId: string,
    lessonId: string,
    user?: any,
  ): Promise<RapidFireLessonOverviewDto> {
    const rapidFireLesson =
      await this.databaseService.rapidFireLesson.findUnique({
        where: { id: lessonId },
        include: { words: true },
      });

    if (!rapidFireLesson) {
      throw new NotFoundException(
        `Rapid-fire lesson for id '${lessonId}' not found`,
      );
    }

    await this.assertUserLessonAccess(rapidFireLesson, userId, user, "practice");

    const overallStat = await this.getOrCreateOverallStat(
      userId,
      rapidFireLesson.jlptLevel,
    );
    const [lessonStat, hardMarks] = await Promise.all([
      this.getOrCreateLessonStat(
        overallStat.id,
        overallStat.userId,
        rapidFireLesson.id,
        rapidFireLesson.lessonNumber,
        rapidFireLesson.words.length,
      ),
      this.databaseService.hardWord.findMany({
        where: {
          userId,
          rapidFireWord: { rapidFireLessonId: rapidFireLesson.id },
        },
        select: { rapidFireWordId: true },
      }),
    ]);

    const hardIds = new Set(hardMarks.map((h) => h.rapidFireWordId));

    // Words carry `isHard: boolean`, so we don't duplicate full word objects inside lessonStat.hardWords
    return {
      lessonId: rapidFireLesson.id,
      lessonTitle: rapidFireLesson.title,
      lessonNumber: rapidFireLesson.lessonNumber,
      isPremium: rapidFireLesson.isPremium,
      jlptLevel: rapidFireLesson.jlptLevel,
      words: rapidFireLesson.words.map((word) =>
        this.mapWordToDto(word, hardIds.has(word.id)),
      ),
      lessonStat: this.mapLessonStatToDto(
        { ...lessonStat, rapidFireLesson },
        hardIds.size,
        Array.from(hardIds),
      ),
      overallStat: this.mapOverallStatToDto(overallStat),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Catalog & Search Endpoints                                         */
  /* ------------------------------------------------------------------ */

  async getAllLessons(
    query?: QueryRapidFireLessonsDto,
    userId?: string,
    user?: any,
  ): Promise<RapidFireLessonDto[]> {
    const where: any = {};
    if (query?.jlptLevel) {
      where.jlptLevel = query.jlptLevel;
    }
    if (query?.isPremium !== undefined) {
      where.isPremium = query.isPremium;
    }

    const [lessons, userPurchases] = await Promise.all([
      this.databaseService.rapidFireLesson.findMany({
        where,
        orderBy: [{ jlptLevel: "asc" }, { lessonNumber: "asc" }],
        include: {
          _count: { select: { words: true } },
        },
      }),
      this.getUserPurchases(userId, user),
    ]);

    return lessons.map((lesson) => {
      const isUnlocked =
        !lesson.isPremium ||
        (!!userId &&
          this.hasEntitlementForLevel(
            lesson.jlptLevel,
            userPurchases,
            user?.role,
          ));

      return {
        id: lesson.id,
        title: lesson.title,
        lessonNumber: lesson.lessonNumber,
        jlptLevel: lesson.jlptLevel,
        isPremium: lesson.isPremium,
        wordCount: lesson._count.words,
        isUnlocked,
      };
    });
  }

  async getLessonById(
    lessonId: string,
    userId?: string,
    user?: any,
  ): Promise<RapidFireLessonDto> {
    const lesson = await this.databaseService.rapidFireLesson.findUnique({
      where: { id: lessonId },
      include: {
        _count: { select: { words: true } },
      },
    });

    if (!lesson) {
      throw new NotFoundException(
        `Rapid-fire lesson for id '${lessonId}' not found`,
      );
    }

    const isUnlocked = await this.checkUserLessonAccess(lesson, userId, user);

    return {
      id: lesson.id,
      title: lesson.title,
      lessonNumber: lesson.lessonNumber,
      jlptLevel: lesson.jlptLevel,
      isPremium: lesson.isPremium,
      wordCount: lesson._count.words,
      isUnlocked,
    };
  }

  async getRapidFireWordsForLesson(
    lessonId: string,
    userId?: string,
    user?: any,
  ): Promise<RapidFireWordDto[]> {
    const rapidFireLesson =
      await this.databaseService.rapidFireLesson.findUnique({
        where: { id: lessonId },
        include: { words: true },
      });

    if (!rapidFireLesson) {
      throw new NotFoundException(
        `Rapid-fire lesson for id '${lessonId}' not found`,
      );
    }

    await this.assertUserLessonAccess(
      rapidFireLesson,
      userId,
      user,
      "view words",
    );

    let hardIds = new Set<string>();
    if (userId) {
      const hardMarks = await this.databaseService.hardWord.findMany({
        where: {
          userId,
          rapidFireWord: { rapidFireLessonId: lessonId },
        },
        select: { rapidFireWordId: true },
      });
      hardIds = new Set(hardMarks.map((h) => h.rapidFireWordId));
    }

    return rapidFireLesson.words.map((word) =>
      this.mapWordToDto(word, hardIds.has(word.id)),
    );
  }

  async getWordById(
    wordId: string,
    userId?: string,
    user?: any,
  ): Promise<RapidFireWordDetailDto> {
    const word = await this.databaseService.rapidFireWord.findUnique({
      where: { id: wordId },
      include: {
        rapidFireLesson: true,
      },
    });

    if (!word) {
      throw new NotFoundException(`Word with id '${wordId}' not found`);
    }

    // Enforce premium access control so locked words cannot be fetched directly
    if (word.rapidFireLesson) {
      await this.assertUserLessonAccess(
        word.rapidFireLesson,
        userId,
        user,
        "view this word",
      );
    }

    let isHard = false;
    if (userId) {
      const mark = await this.databaseService.hardWord.findUnique({
        where: {
          userId_rapidFireWordId: {
            userId,
            rapidFireWordId: wordId,
          },
        },
      });
      isHard = !!mark;
    }

    return {
      id: word.id,
      word: word.word,
      reading: word.reading,
      romaji: word.romaji,
      meaning: word.meaning,
      rapidFireLessonId: word.rapidFireLessonId,
      lessonTitle: word.rapidFireLesson?.title,
      lessonNumber: word.rapidFireLesson?.lessonNumber,
      jlptLevel: word.rapidFireLesson?.jlptLevel,
      isPremium: word.rapidFireLesson?.isPremium,
      isHard,
    };
  }

  async searchWords(
    query: QueryRapidFireWordsDto,
    userId?: string,
    user?: any,
  ): Promise<{ total: number; words: RapidFireWordDetailDto[] }> {
    const { jlptLevel, lessonNumber, search, skip = 0 } = query;
    const take = Math.min(Math.max(query.take ?? 50, 1), MAX_WORDS_PAGE_SIZE);

    const purchases = await this.getUserPurchases(userId, user);
    const isAdmin = user?.role === Role.ADMIN;

    // Build entitlement-safe lesson filter so unentitled users never see premium words
    const lessonWhere: any = {};
    if (jlptLevel) lessonWhere.jlptLevel = jlptLevel;
    if (lessonNumber) lessonWhere.lessonNumber = lessonNumber;

    if (!isAdmin) {
      const unlockedLevels: JlptLevel[] = [];
      if (this.hasEntitlementForLevel(JlptLevel.N5, purchases, user?.role)) {
        unlockedLevels.push(JlptLevel.N5);
      }
      if (this.hasEntitlementForLevel(JlptLevel.N4, purchases, user?.role)) {
        unlockedLevels.push(JlptLevel.N4);
      }

      if (unlockedLevels.length === 0) {
        lessonWhere.isPremium = false;
      } else {
        lessonWhere.OR = [
          { isPremium: false },
          { jlptLevel: { in: unlockedLevels } },
        ];
      }
    }

    const where: any = {};
    if (Object.keys(lessonWhere).length > 0) {
      where.rapidFireLesson = lessonWhere;
    }

    if (search) {
      where.OR = [
        { word: { contains: search } },
        { reading: { contains: search } },
        { romaji: { contains: search } },
        { meaning: { contains: search } },
      ];
    }

    const [total, words] = await Promise.all([
      this.databaseService.rapidFireWord.count({ where }),
      this.databaseService.rapidFireWord.findMany({
        where,
        skip: Math.max(skip, 0),
        take,
        orderBy: [
          { rapidFireLesson: { lessonNumber: "asc" } },
          { word: "asc" },
        ],
        include: {
          rapidFireLesson: {
            select: {
              title: true,
              lessonNumber: true,
              jlptLevel: true,
              isPremium: true,
            },
          },
        },
      }),
    ]);

    let hardIds = new Set<string>();
    if (userId && words.length > 0) {
      const wordIds = words.map((w) => w.id);
      const marks = await this.databaseService.hardWord.findMany({
        where: {
          userId,
          rapidFireWordId: { in: wordIds },
        },
        select: { rapidFireWordId: true },
      });
      hardIds = new Set(marks.map((m) => m.rapidFireWordId));
    }

    return {
      total,
      words: words.map((w) => ({
        id: w.id,
        word: w.word,
        reading: w.reading,
        romaji: w.romaji,
        meaning: w.meaning,
        rapidFireLessonId: w.rapidFireLessonId,
        lessonTitle: w.rapidFireLesson?.title,
        lessonNumber: w.rapidFireLesson?.lessonNumber,
        jlptLevel: w.rapidFireLesson?.jlptLevel,
        isPremium: w.rapidFireLesson?.isPremium,
        isHard: hardIds.has(w.id),
      })),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Hard Words Management                                              */
  /* ------------------------------------------------------------------ */

  async getUserHardWords(
    userId: string,
    jlptLevel?: JlptLevel,
  ): Promise<{ total: number; hardWords: RapidFireWordDetailDto[] }> {
    const where: any = { userId };
    if (jlptLevel) {
      where.rapidFireWord = {
        rapidFireLesson: { jlptLevel },
      };
    }

    const hardMarks = await this.databaseService.hardWord.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        rapidFireWord: {
          include: {
            rapidFireLesson: {
              select: {
                title: true,
                lessonNumber: true,
                jlptLevel: true,
                isPremium: true,
              },
            },
          },
        },
      },
    });

    return {
      total: hardMarks.length,
      hardWords: hardMarks.map((hm) => {
        const w = hm.rapidFireWord;
        return {
          id: w.id,
          word: w.word,
          reading: w.reading,
          romaji: w.romaji,
          meaning: w.meaning,
          rapidFireLessonId: w.rapidFireLessonId,
          lessonTitle: w.rapidFireLesson?.title,
          lessonNumber: w.rapidFireLesson?.lessonNumber,
          jlptLevel: w.rapidFireLesson?.jlptLevel,
          isPremium: w.rapidFireLesson?.isPremium,
          isHard: true,
        };
      }),
    };
  }

  private async syncOverallHardWordCount(
    userId: string,
    jlptLevel: JlptLevel,
  ): Promise<number> {
    const totalHardCount = await this.databaseService.hardWord.count({
      where: {
        userId,
        rapidFireWord: { rapidFireLesson: { jlptLevel } },
      },
    });

    await this.databaseService.rapidFireOverallStat.upsert({
      where: { userId_jlptLevel: { userId, jlptLevel } },
      create: { userId, jlptLevel, totalHardWords: totalHardCount },
      update: { totalHardWords: totalHardCount },
    });

    await this.cache.delete(this.cacheKey(userId, jlptLevel));
    return totalHardCount;
  }

  async toggleHardWord(
    userId: string,
    wordId: string,
  ): Promise<ToggleHardWordResponseDto> {
    const word = await this.databaseService.rapidFireWord.findUnique({
      where: { id: wordId },
      include: { rapidFireLesson: { select: { jlptLevel: true } } },
    });

    if (!word) {
      throw new NotFoundException(`Word with id '${wordId}' not found`);
    }

    const existing = await this.databaseService.hardWord.findUnique({
      where: { userId_rapidFireWordId: { userId, rapidFireWordId: wordId } },
    });

    let isHard: boolean;
    if (existing) {
      await this.databaseService.hardWord.delete({
        where: { id: existing.id },
      });
      isHard = false;
    } else {
      await this.databaseService.hardWord.create({
        data: { userId, rapidFireWordId: wordId },
      });
      isHard = true;
    }

    const jlptLevel = word.rapidFireLesson?.jlptLevel || JlptLevel.N5;
    const totalHardWords = await this.syncOverallHardWordCount(
      userId,
      jlptLevel,
    );

    return { wordId, isHard, totalHardWords };
  }

  async markHardWord(
    userId: string,
    wordId: string,
  ): Promise<ToggleHardWordResponseDto> {
    const word = await this.databaseService.rapidFireWord.findUnique({
      where: { id: wordId },
      include: { rapidFireLesson: { select: { jlptLevel: true } } },
    });

    if (!word) {
      throw new NotFoundException(`Word with id '${wordId}' not found`);
    }

    const existing = await this.databaseService.hardWord.findUnique({
      where: { userId_rapidFireWordId: { userId, rapidFireWordId: wordId } },
    });

    if (!existing) {
      await this.databaseService.hardWord.create({
        data: { userId, rapidFireWordId: wordId },
      });
    }

    const jlptLevel = word.rapidFireLesson?.jlptLevel || JlptLevel.N5;
    const totalHardWords = await this.syncOverallHardWordCount(
      userId,
      jlptLevel,
    );

    return { wordId, isHard: true, totalHardWords };
  }

  async unmarkHardWord(
    userId: string,
    wordId: string,
  ): Promise<ToggleHardWordResponseDto> {
    const word = await this.databaseService.rapidFireWord.findUnique({
      where: { id: wordId },
      include: { rapidFireLesson: { select: { jlptLevel: true } } },
    });

    if (!word) {
      throw new NotFoundException(`Word with id '${wordId}' not found`);
    }

    const existing = await this.databaseService.hardWord.findUnique({
      where: { userId_rapidFireWordId: { userId, rapidFireWordId: wordId } },
    });

    if (existing) {
      await this.databaseService.hardWord.delete({
        where: { id: existing.id },
      });
    }

    const jlptLevel = word.rapidFireLesson?.jlptLevel || JlptLevel.N5;
    const totalHardWords = await this.syncOverallHardWordCount(
      userId,
      jlptLevel,
    );

    return { wordId, isHard: false, totalHardWords };
  }

  /* ------------------------------------------------------------------ */
  /* Submit Rapid-Fire Round (Atomic & Non-Destructive)                 */
  /* ------------------------------------------------------------------ */

  async submitAnswers(
    userId: string,
    lessonId: string,
    dto: SubmitRapidFireAnswersDto,
    user?: any,
  ): Promise<SubmitRapidFireAnswersResponseDto> {
    if (!dto.answers || dto.answers.length === 0) {
      throw new BadRequestException("At least one answer is required");
    }

    const submittedIds = dto.answers.map((a) => a.wordId);
    if (new Set(submittedIds).size !== submittedIds.length) {
      throw new BadRequestException("Duplicate wordId in answers");
    }

    const rapidFireLesson =
      await this.databaseService.rapidFireLesson.findUnique({
        where: { id: lessonId },
        include: { words: { select: { id: true } } },
      });

    if (!rapidFireLesson) {
      throw new NotFoundException(
        `Rapid-fire lesson for id '${lessonId}' not found`,
      );
    }

    await this.assertUserLessonAccess(rapidFireLesson, userId, user, "practice");

    const validWordIds = new Set(rapidFireLesson.words.map((w) => w.id));
    const invalidAnswer = dto.answers.find((a) => !validWordIds.has(a.wordId));
    if (invalidAnswer) {
      throw new NotFoundException(
        `Rapid-fire word '${invalidAnswer.wordId}' does not belong to lesson '${lessonId}'`,
      );
    }

    const overallStat = await this.getOrCreateOverallStat(
      userId,
      rapidFireLesson.jlptLevel,
    );
    const lessonStat = await this.getOrCreateLessonStat(
      overallStat.id,
      overallStat.userId,
      rapidFireLesson.id,
      rapidFireLesson.lessonNumber,
      rapidFireLesson.words.length,
    );

    const totalAnswers = dto.answers.length;
    const totalCorrect = dto.answers.filter((a) => a.isCorrect).length;

    const toCreate = dto.answers
      .filter((a) => a.isHard)
      .map((a) => ({ userId, rapidFireWordId: a.wordId }));

    // Sync hard words for seen words by default (unmarks seen words submitted with isHard=false,
    // while leaving unseen words untouched if the user stops early)
    const shouldSyncHardWords = dto.syncHardWords !== false;
    const unmarkWordIds = shouldSyncHardWords
      ? dto.answers.filter((a) => !a.isHard).map((a) => a.wordId)
      : [];

    const updatedLessonTotalAnswers = lessonStat.totalAnswers + totalAnswers;
    const updatedLessonTotalCorrect = lessonStat.totalCorrect + totalCorrect;
    const updatedLessonMasteryRate =
      updatedLessonTotalAnswers > 0
        ? Math.round(
          (updatedLessonTotalCorrect / updatedLessonTotalAnswers) * 100,
        )
        : 0;

    const existingLessonIds = (overallStat.lessonsPracticed ?? []).map(
      (l: any) => l.id,
    );
    const shouldConnect = !existingLessonIds.includes(rapidFireLesson.id);

    const updatedOverallTotalAnswers = overallStat.totalAnswers + totalAnswers;
    const updatedOverallTotalCorrect = overallStat.totalCorrect + totalCorrect;
    const updatedOverallMasteryRate =
      updatedOverallTotalAnswers > 0
        ? Math.round(
          (updatedOverallTotalCorrect / updatedOverallTotalAnswers) * 100,
        )
        : 0;

    const [updatedLessonStat, updatedOverallStat] =
      await this.databaseService.$transaction([
        this.databaseService.rapidFireLessonStat.update({
          where: {
            overallStatId_rapidFireLessonId: {
              overallStatId: overallStat.id,
              rapidFireLessonId: rapidFireLesson.id,
            },
          },
          data: {
            totalWords: rapidFireLesson.words.length,
            totalAnswers: { increment: totalAnswers },
            totalCorrect: { increment: totalCorrect },
            masteryRate: updatedLessonMasteryRate,
            lastPracticed: new Date(),
          },
        }),
        this.databaseService.rapidFireOverallStat.update({
          where: {
            userId_jlptLevel: {
              userId: overallStat.userId,
              jlptLevel: overallStat.jlptLevel,
            },
          },
          data: {
            ...(shouldConnect
              ? { lessonsPracticed: { connect: { id: rapidFireLesson.id } } }
              : {}),
            totalAnswers: { increment: totalAnswers },
            totalCorrect: { increment: totalCorrect },
            masteryRate: updatedOverallMasteryRate,
          },
          // Crucial: include lessonsPracticed so frontend LessonMap never resets!
          include: { lessonsPracticed: true },
        }),
        ...(toCreate.length
          ? [
            this.databaseService.hardWord.createMany({
              data: toCreate,
              skipDuplicates: true,
            }),
          ]
          : []),
        ...(unmarkWordIds.length
          ? [
            this.databaseService.hardWord.deleteMany({
              where: {
                userId,
                rapidFireWordId: { in: unmarkWordIds },
              },
            }),
          ]
          : []),
      ]);

    // Recompute exact hard word counts (eliminates drift/races)
    const [exactTotalHardWords, updatedLessonHardMarks] = await Promise.all([
      this.syncOverallHardWordCount(userId, rapidFireLesson.jlptLevel),
      this.databaseService.hardWord.findMany({
        where: {
          userId,
          rapidFireWord: { rapidFireLessonId: rapidFireLesson.id },
        },
        select: { rapidFireWordId: true },
      }),
    ]);

    const updatedHardWordIds = updatedLessonHardMarks.map(
      (h) => h.rapidFireWordId,
    );

    return {
      updatedLesson: this.mapLessonStatToDto(
        { ...updatedLessonStat, rapidFireLesson },
        updatedHardWordIds.length,
        updatedHardWordIds,
      ),
      updatedOverall: this.mapOverallStatToDto({
        ...updatedOverallStat,
        totalHardWords: exactTotalHardWords,
      }),
    };
  }

  async clearLessonProgress(
    userId: string,
    lessonId: string,
  ): Promise<SubmitRapidFireAnswersResponseDto> {
    const rapidFireLesson =
      await this.databaseService.rapidFireLesson.findUnique({
        where: { id: lessonId },
        include: { words: { select: { id: true } } },
      });

    if (!rapidFireLesson) {
      throw new NotFoundException(
        `Rapid-fire lesson for id '${lessonId}' not found`,
      );
    }

    const overallStat = await this.getOrCreateOverallStat(
      userId,
      rapidFireLesson.jlptLevel,
    );

    const wordIds = rapidFireLesson.words.map((w) => w.id);

    // 1. Delete hard words for this lesson & reset lesson stat if it exists
    await this.databaseService.$transaction([
      ...(wordIds.length > 0
        ? [
          this.databaseService.hardWord.deleteMany({
            where: {
              userId,
              rapidFireWordId: { in: wordIds },
            },
          }),
        ]
        : []),
      this.databaseService.rapidFireLessonStat.upsert({
        where: {
          overallStatId_rapidFireLessonId: {
            overallStatId: overallStat.id,
            rapidFireLessonId: rapidFireLesson.id,
          },
        },
        create: {
          overallStatId: overallStat.id,
          rapidFireLessonId: rapidFireLesson.id,
          userId,
          lessonNumber: rapidFireLesson.lessonNumber,
          totalWords: rapidFireLesson.words.length,
          masteryRate: 0,
          totalAnswers: 0,
          totalCorrect: 0,
          lastPracticed: null,
        },
        update: {
          totalWords: rapidFireLesson.words.length,
          masteryRate: 0,
          totalAnswers: 0,
          totalCorrect: 0,
          lastPracticed: null,
        },
      }),
    ]);

    // 2. Recalculate overall stats from remaining lesson stats & hard words
    const [remainingLessonStats, exactTotalHardWords, totalLessonsInLevel] =
      await Promise.all([
        this.databaseService.rapidFireLessonStat.findMany({
          where: { overallStatId: overallStat.id },
        }),
        this.databaseService.hardWord.count({
          where: {
            userId,
            rapidFireWord: {
              rapidFireLesson: { jlptLevel: rapidFireLesson.jlptLevel },
            },
          },
        }),
        this.databaseService.rapidFireLesson.count({
          where: { jlptLevel: rapidFireLesson.jlptLevel },
        }),
      ]);

    const totalAnswers = remainingLessonStats.reduce(
      (sum, s) => sum + s.totalAnswers,
      0,
    );
    const totalCorrect = remainingLessonStats.reduce(
      (sum, s) => sum + s.totalCorrect,
      0,
    );
    const overallMasteryRate =
      totalAnswers > 0 ? Math.round((totalCorrect / totalAnswers) * 100) : 0;

    const wasConnected = (overallStat.lessonsPracticed ?? []).some(
      (l: any) => l.id === rapidFireLesson.id,
    );

    const updatedOverallStat =
      await this.databaseService.rapidFireOverallStat.update({
        where: {
          userId_jlptLevel: {
            userId,
            jlptLevel: rapidFireLesson.jlptLevel,
          },
        },
        data: {
          ...(wasConnected
            ? {
              lessonsPracticed: { disconnect: { id: rapidFireLesson.id } },
            }
            : {}),
          totalHardWords: exactTotalHardWords,
          totalLessons: totalLessonsInLevel || overallStat.totalLessons,
          totalAnswers,
          totalCorrect,
          masteryRate: overallMasteryRate,
        },
        include: { lessonsPracticed: true },
      });

    await this.cache.delete(this.cacheKey(userId, rapidFireLesson.jlptLevel));

    return {
      updatedLesson: this.mapLessonStatToDto(
        {
          rapidFireLessonId: rapidFireLesson.id,
          rapidFireLesson,
          lessonNumber: rapidFireLesson.lessonNumber,
          totalWords: rapidFireLesson.words.length,
          masteryRate: 0,
          totalAnswers: 0,
          totalCorrect: 0,
          lastPracticed: null,
        },
        0,
        [],
      ),
      updatedOverall: this.mapOverallStatToDto(updatedOverallStat),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Private Upsert & DTO Mappers                                       */
  /* ------------------------------------------------------------------ */

  private async getOrCreateOverallStat(userId: string, jlptLevel: JlptLevel) {
    return this.databaseService.rapidFireOverallStat.upsert({
      where: { userId_jlptLevel: { userId, jlptLevel } },
      update: {},
      create: {
        userId,
        jlptLevel,
        masteryRate: 0,
        totalHardWords: 0,
        totalLessons: 25,
        totalAnswers: 0,
        totalCorrect: 0,
      },
      include: { lessonsPracticed: true },
    });
  }

  private async getOrCreateLessonStat(
    overallStatId: string,
    userId: string,
    rapidFireLessonId: string,
    lessonNumber: number,
    totalWords: number,
  ) {
    return this.databaseService.rapidFireLessonStat.upsert({
      where: {
        overallStatId_rapidFireLessonId: { overallStatId, rapidFireLessonId },
      },
      update: {},
      create: {
        overallStatId,
        rapidFireLessonId,
        userId,
        lessonNumber,
        totalWords,
        masteryRate: 0,
        totalAnswers: 0,
        totalCorrect: 0,
      },
    });
  }

  private mapOverallStatToDto(
    overallStat: any,
    lessonDtos?: RapidFireLessonStatDto[],
  ): OverallStatsDto {
    const practicedFromRelation: number[] = (
      overallStat.lessonsPracticed ?? []
    ).map((l: any) => l.lessonNumber);

    const practicedFromLessons: number[] = (lessonDtos ?? [])
      .filter((l) => l.totalAnswers > 0 || !!l.lastPracticed)
      .map((l) => l.lessonNumber);

    const practicedLessonNumbers = Array.from(
      new Set([...practicedFromRelation, ...practicedFromLessons]),
    ).sort((a, b) => a - b);

    return {
      jlptLevel: overallStat.jlptLevel,
      practicedLessonNumbers,
      lessonsPracticed: (overallStat.lessonsPracticed ?? []).map((l: any) => ({
        id: l.id,
        title: l.title,
        lessonNumber: l.lessonNumber,
        jlptLevel: l.jlptLevel,
      })),
      masteryRate: overallStat.masteryRate,
      totalHardWords: overallStat.totalHardWords,
      totalLessons: overallStat.totalLessons,
      totalAnswers: overallStat.totalAnswers,
      totalCorrect: overallStat.totalCorrect,
    };
  }

  private mapLessonStatToDto(
    stat: any,
    hardWordCount?: number,
    hardWordIds?: string[],
  ): RapidFireLessonStatDto {
    return {
      lessonId: stat.rapidFireLesson?.id ?? stat.rapidFireLessonId ?? stat.id,
      lessonNumber: stat.lessonNumber,
      lessonTitle: stat.rapidFireLesson?.title ?? stat.title,
      isPremium: stat.rapidFireLesson?.isPremium ?? stat.isPremium,
      totalWords: stat.totalWords,
      masteryRate: stat.masteryRate,
      hardWordCount: hardWordCount ?? stat.hardWordCount ?? 0,
      ...(hardWordIds ? { hardWordIds } : {}),
      totalAnswers: stat.totalAnswers,
      totalCorrect: stat.totalCorrect,
      lastPracticed: stat.lastPracticed
        ? stat.lastPracticed.toISOString()
        : undefined,
    };
  }

  private mapWordToDto(word: any, isHard?: boolean): RapidFireWordDto {
    return {
      id: word.id,
      word: word.word,
      reading: word.reading,
      romaji: word.romaji,
      meaning: word.meaning,
      rapidFireLessonId: word.rapidFireLessonId,
      isHard: !!isHard,
    };
  }
}
