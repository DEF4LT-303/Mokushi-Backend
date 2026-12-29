import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import {
  CategoryType,
  JlptLevel,
  QuestionType,
  UserAttemptStatus,
} from "@prisma/client";
import { DatabaseService } from "src/database/database.service";
import { LeaderboardService } from "src/leaderboard/leaderboard.service";
import {
  ActivityDayDto,
  ActivityGridResponseDto,
} from "./dto/activity-grid.dto";
import {
  AnalyticsLeaderboardResponseDto,
  AnalyticsOverviewResponseDto,
  AnalyticsPacingDto,
  AnalyticsRapidFireResponseDto,
  AnalyticsTrendsResponseDto,
  PacingAttemptPointDto,
} from "./dto/analytics.dto";

/** Best normalized score (0-100) at which a module counts as mastered. */
export const MASTERY_THRESHOLD = 70;

export type ModuleProgressStatus = "NOT_STARTED" | "IN_PROGRESS" | "MASTERED";

const DAY_MS = 24 * 60 * 60 * 1000;
const dayKey = (d: Date) => Math.floor(d.getTime() / DAY_MS);
const round = (n: number, p = 1) => Number(n.toFixed(p));

/**
 * Calculates GitHub-style quartile level (0-4) dynamically based on the user's
 * maximum daily activity count in the period.
 */
export function calculateDynamicLevel(count: number, maxCount: number): number {
  if (count <= 0 || maxCount <= 0) return 0;
  const step = Math.ceil(maxCount / 4);
  if (count <= step) return 1;
  if (count <= step * 2) return 2;
  if (count <= step * 3) return 3;
  return 4;
}

/**
 * Calculates current streak and longest streak from a set of active day keys (dayKey(Date)).
 * A streak remains active if the user was active today or yesterday.
 */
export function calculateStreaks(
  activeDays: Set<number>,
  referenceDate = new Date(),
): { currentStreak: number; longestStreak: number } {
  const today = dayKey(referenceDate);
  let cursor = activeDays.has(today) ? today : today - 1;
  let currentStreak = 0;
  while (activeDays.has(cursor)) {
    currentStreak++;
    cursor--;
  }

  const sorted = [...activeDays].sort((a, b) => a - b);
  let longestStreak = 0;
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run =
      i > 0 && sorted[i] === sorted[i - 1] + 1
        ? run + 1
        : 1;
    longestStreak = Math.max(longestStreak, run);
  }

  return { currentStreak, longestStreak };
}

/**
 * Classifies user quiz pacing based on average % of allotted duration used.
 */
export function classifyPaceStatus(
  avgTimeUtilizationPercent: number | null,
): "RUSHING" | "BALANCED" | "THOROUGH" | "NO_DATA" {
  if (avgTimeUtilizationPercent === null) return "NO_DATA";
  if (avgTimeUtilizationPercent < 35) return "RUSHING";
  if (avgTimeUtilizationPercent <= 85) return "BALANCED";
  return "THOROUGH";
}

/**
 * Builds normalized pacing analytics & histograms across attempts that may
 * have dynamic question counts (`numQuestions`) and time limits (`durationSec`).
 */
export function buildPacingAnalytics(
  attempts: Array<{
    attemptId: string;
    date: string;
    quizTitle: string;
    categoryType: CategoryType | null;
    numQuestions: number;
    startedAt: Date;
    submittedAt: Date | null;
    durationSec: number | null;
    normalizedScore: number;
  }>,
): AnalyticsPacingDto {
  const utilizationDefs = [
    { label: "0-25%", minPercent: 0, maxPercent: 25 as number | null },
    { label: "25-50%", minPercent: 25, maxPercent: 50 as number | null },
    { label: "50-75%", minPercent: 50, maxPercent: 75 as number | null },
    { label: "75-100%", minPercent: 75, maxPercent: 100 as number | null },
    { label: ">100%", minPercent: 100, maxPercent: null as number | null },
  ];

  const spqDefs = [
    { label: "0-10s", minSec: 0, maxSec: 10 as number | null },
    { label: "10-20s", minSec: 10, maxSec: 20 as number | null },
    { label: "20-35s", minSec: 20, maxSec: 35 as number | null },
    { label: "35-60s", minSec: 35, maxSec: 60 as number | null },
    { label: "60s+", minSec: 60, maxSec: null as number | null },
  ];

  const utilAccum = utilizationDefs.map(() => ({ count: 0, scoreSum: 0 }));
  const spqAccum = spqDefs.map(() => ({ count: 0, scoreSum: 0 }));

  const recentPacing: PacingAttemptPointDto[] = [];
  let spqSum = 0;
  let spqCount = 0;
  let allottedSpqSum = 0;
  let allottedSpqCount = 0;
  let utilSum = 0;
  let utilCount = 0;
  let fastestSpq: number | null = null;
  let slowestSpq: number | null = null;

  for (const a of attempts) {
    if (!a.submittedAt) continue;
    const rawElapsedMs = a.submittedAt.getTime() - a.startedAt.getTime();
    if (rawElapsedMs < 0) continue;

    // Guard against stale abandoned-then-submitted sessions (> 4 hours) skewing averages
    const elapsedSec = Math.round(rawElapsedMs / 1000);
    if (elapsedSec > 4 * 60 * 60) continue;

    const numQ = a.numQuestions > 0 ? a.numQuestions : 0;
    const dur = a.durationSec && a.durationSec > 0 ? a.durationSec : null;

    const secPerQuestion = numQ > 0 ? round(elapsedSec / numQ, 1) : null;
    const allottedSecPerQuestion =
      dur !== null && numQ > 0 ? round(dur / numQ, 1) : null;
    const timeUtilizationPercent =
      dur !== null ? round((elapsedSec / dur) * 100, 1) : null;

    recentPacing.push({
      attemptId: a.attemptId,
      date: a.date,
      quizTitle: a.quizTitle,
      categoryType: a.categoryType,
      numQuestions: numQ,
      elapsedSec,
      durationSec: dur,
      secPerQuestion,
      allottedSecPerQuestion,
      timeUtilizationPercent,
      normalizedScore: round(a.normalizedScore, 1),
    });

    if (secPerQuestion !== null) {
      spqSum += secPerQuestion;
      spqCount++;
      fastestSpq =
        fastestSpq === null
          ? secPerQuestion
          : Math.min(fastestSpq, secPerQuestion);
      slowestSpq =
        slowestSpq === null
          ? secPerQuestion
          : Math.max(slowestSpq, secPerQuestion);

      const idx =
        secPerQuestion < 10
          ? 0
          : secPerQuestion < 20
            ? 1
            : secPerQuestion < 35
              ? 2
              : secPerQuestion < 60
                ? 3
                : 4;
      spqAccum[idx].count++;
      spqAccum[idx].scoreSum += a.normalizedScore;
    }

    if (allottedSecPerQuestion !== null) {
      allottedSpqSum += allottedSecPerQuestion;
      allottedSpqCount++;
    }

    if (timeUtilizationPercent !== null) {
      utilSum += timeUtilizationPercent;
      utilCount++;

      const idx =
        timeUtilizationPercent < 25
          ? 0
          : timeUtilizationPercent < 50
            ? 1
            : timeUtilizationPercent < 75
              ? 2
              : timeUtilizationPercent <= 100
                ? 3
                : 4;
      utilAccum[idx].count++;
      utilAccum[idx].scoreSum += a.normalizedScore;
    }
  }

  const avgTimeUtilizationPercent =
    utilCount > 0 ? round(utilSum / utilCount, 1) : null;

  return {
    summary: {
      measuredAttempts: recentPacing.length,
      avgSecPerQuestion: spqCount > 0 ? round(spqSum / spqCount, 1) : null,
      avgAllottedSecPerQuestion:
        allottedSpqCount > 0
          ? round(allottedSpqSum / allottedSpqCount, 1)
          : null,
      avgTimeUtilizationPercent,
      fastestSecPerQuestion: fastestSpq,
      slowestSecPerQuestion: slowestSpq,
      paceStatus: classifyPaceStatus(avgTimeUtilizationPercent),
    },
    utilizationHistogram: utilizationDefs.map((def, i) => ({
      ...def,
      count: utilAccum[i].count,
      avgScore:
        utilAccum[i].count > 0
          ? round(utilAccum[i].scoreSum / utilAccum[i].count, 1)
          : null,
    })),
    secPerQuestionHistogram: spqDefs.map((def, i) => ({
      ...def,
      count: spqAccum[i].count,
      avgScore:
        spqAccum[i].count > 0
          ? round(spqAccum[i].scoreSum / spqAccum[i].count, 1)
          : null,
    })),
    recentPacing,
  };
}

@Injectable()
export class ProgressService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly leaderboard?: LeaderboardService,
  ) {}

  /* ------------------------------------------------------------------ */
  /* Public API                                                         */
  /* ------------------------------------------------------------------ */

  async getOverview(userId: string, level: JlptLevel = JlptLevel.N5) {
    const [grammar, vocabulary, listening, rapidFire, activity] =
      await Promise.all([
        this.buildCategory(userId, level, CategoryType.GRAMMAR, false),
        this.buildCategory(userId, level, CategoryType.VOCABULARY, false),
        this.buildCategory(userId, level, CategoryType.LISTENING, false),
        this.getRapidFireSummary(userId, level),
        this.getActivity(userId, level),
      ]);

    // Overall = average of categories that actually have content.
    const active = [grammar, vocabulary, listening].filter(
      (c) => c.status !== "COMING_SOON",
    );
    const parts = active.map((c) => c.progressPercent);
    if (rapidFire.totalLessons > 0) parts.push(rapidFire.progressPercent);
    const overallPercent = parts.length
      ? round(parts.reduce((a, b) => a + b, 0) / parts.length)
      : 0;

    return {
      jlptLevel: level,
      overallPercent,
      categories: { grammar, vocabulary, listening },
      rapidFire,
      activity,
    };
  }

  async getCategoryProgress(
    userId: string,
    level: JlptLevel,
    category: CategoryType,
  ) {
    return this.buildCategory(userId, level, category, true);
  }

  async getActivityGrid(
    userId: string,
    year?: number,
    level?: JlptLevel,
  ): Promise<ActivityGridResponseDto> {
    let startDate: Date;
    let endDate: Date;

    if (year) {
      startDate = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
      endDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
    } else {
      const now = new Date();
      endDate = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate(),
          23,
          59,
          59,
          999,
        ),
      );
      startDate = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate() - 364,
          0,
          0,
          0,
          0,
        ),
      );
    }

    const attemptWhere: any = {
      userId,
      status: UserAttemptStatus.COMPLETED,
      submittedAt: {
        gte: startDate,
        lte: endDate,
      },
    };
    if (level) {
      attemptWhere.quiz = { jlptLevel: level };
    }

    const rfWhere: any = {
      userId,
      lastPracticed: {
        gte: startDate,
        lte: endDate,
      },
    };
    if (level) {
      rfWhere.rapidFireLesson = { jlptLevel: level };
    }

    const hwWhere: any = {
      userId,
      createdAt: {
        gte: startDate,
        lte: endDate,
      },
    };
    if (level) {
      hwWhere.rapidFireWord = { rapidFireLesson: { jlptLevel: level } };
    }

    const [attempts, rapidFireStats, hardWords] = await Promise.all([
      this.db.userAttempt.findMany({
        where: attemptWhere,
        select: { submittedAt: true },
      }),
      this.db.rapidFireLessonStat.findMany({
        where: rfWhere,
        select: { lastPracticed: true },
      }),
      this.db.hardWord.findMany({
        where: hwWhere,
        select: { createdAt: true },
      }),
    ]);

    // Build map for each day in range (YYYY-MM-DD)
    const dayMap = new Map<
      string,
      { quizzes: number; rapidFire: number; hardWords: number }
    >();

    const cursor = new Date(
      Date.UTC(
        startDate.getUTCFullYear(),
        startDate.getUTCMonth(),
        startDate.getUTCDate(),
      ),
    );
    const endCursor = new Date(
      Date.UTC(
        endDate.getUTCFullYear(),
        endDate.getUTCMonth(),
        endDate.getUTCDate(),
      ),
    );

    while (cursor <= endCursor) {
      const key = cursor.toISOString().slice(0, 10);
      dayMap.set(key, { quizzes: 0, rapidFire: 0, hardWords: 0 });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    for (const a of attempts) {
      if (a.submittedAt) {
        const key = a.submittedAt.toISOString().slice(0, 10);
        const entry = dayMap.get(key);
        if (entry) entry.quizzes++;
      }
    }

    for (const rf of rapidFireStats) {
      if (rf.lastPracticed) {
        const key = rf.lastPracticed.toISOString().slice(0, 10);
        const entry = dayMap.get(key);
        if (entry) entry.rapidFire++;
      }
    }

    for (const hw of hardWords) {
      if (hw.createdAt) {
        const key = hw.createdAt.toISOString().slice(0, 10);
        const entry = dayMap.get(key);
        if (entry) entry.hardWords++;
      }
    }

    let maxCount = 0;
    let totalQuizzes = 0;
    let totalRapidFire = 0;
    let totalHardWords = 0;
    let activeDays = 0;

    const activeDaysSet = new Set<number>();

    for (const [dateStr, entry] of dayMap.entries()) {
      const count = entry.quizzes + entry.rapidFire;
      if (count > maxCount) {
        maxCount = count;
      }
      totalQuizzes += entry.quizzes;
      totalRapidFire += entry.rapidFire;
      totalHardWords += entry.hardWords;
      if (count > 0) {
        activeDays++;
        activeDaysSet.add(dayKey(new Date(dateStr + "T00:00:00.000Z")));
      }
    }

    // Calculate streaks
    const { currentStreak, longestStreak } = calculateStreaks(activeDaysSet);

    const activities: ActivityDayDto[] = [];
    for (const [dateStr, entry] of dayMap.entries()) {
      const count = entry.quizzes + entry.rapidFire;
      const levelVal = calculateDynamicLevel(count, maxCount);
      activities.push({
        date: dateStr,
        count,
        level: levelVal,
        hardWordsCount: entry.hardWords,
        details: {
          quizzes: entry.quizzes,
          rapidFire: entry.rapidFire,
          hardWords: entry.hardWords,
        },
      });
    }

    return {
      totalActivities: totalQuizzes + totalRapidFire,
      totalQuizzes,
      totalRapidFire,
      totalHardWords,
      activeDays,
      currentStreak,
      longestStreak,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      activities,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Deep Profile Analytics API                                         */
  /* ------------------------------------------------------------------ */

  async getAnalyticsOverview(
    userId: string,
    level: JlptLevel = JlptLevel.N5,
  ): Promise<AnalyticsOverviewResponseDto> {
    const [grammar, vocabulary, listening, rapidFire, attempts, answers] =
      await Promise.all([
        this.buildCategory(userId, level, CategoryType.GRAMMAR, true),
        this.buildCategory(userId, level, CategoryType.VOCABULARY, true),
        this.buildCategory(userId, level, CategoryType.LISTENING, true),
        this.getRapidFireSummary(userId, level),
        this.db.userAttempt.findMany({
          where: {
            userId,
            status: UserAttemptStatus.COMPLETED,
            quiz: { jlptLevel: level },
          },
          select: { normalizedScore: true },
        }),
        this.db.userAnswer.findMany({
          where: {
            userTestAttempt: {
              userId,
              status: UserAttemptStatus.COMPLETED,
              quiz: { jlptLevel: level },
            },
          },
          select: {
            correct: true,
            quizQuestion: {
              select: {
                question: { select: { questionType: true } },
              },
            },
          },
        }),
      ]);

    const categoryList = [grammar, vocabulary, listening];
    const active = categoryList.filter((c) => c.status !== "COMING_SOON");
    const readinessParts = active.map((c) => c.progressPercent);
    if (rapidFire.totalLessons > 0) {
      readinessParts.push(rapidFire.masteryRate);
    }
    const readinessScore = readinessParts.length
      ? round(readinessParts.reduce((a, b) => a + b, 0) / readinessParts.length)
      : 0;

    // Question-type accuracy breakdown
    const qTypeMap = new Map<
      QuestionType,
      { totalAnswered: number; totalCorrect: number }
    >([
      [QuestionType.GRAMMAR, { totalAnswered: 0, totalCorrect: 0 }],
      [QuestionType.VOCABULARY, { totalAnswered: 0, totalCorrect: 0 }],
      [QuestionType.KANJI, { totalAnswered: 0, totalCorrect: 0 }],
    ]);

    let totalCorrectAnswers = 0;
    for (const ans of answers) {
      const qt = ans.quizQuestion?.question?.questionType;
      if (ans.correct) totalCorrectAnswers++;
      if (qt && qTypeMap.has(qt)) {
        const entry = qTypeMap.get(qt)!;
        entry.totalAnswered++;
        if (ans.correct) entry.totalCorrect++;
      }
    }

    const totalQuestionsAnswered = answers.length;
    const overallAccuracy =
      totalQuestionsAnswered > 0
        ? round((totalCorrectAnswers / totalQuestionsAnswered) * 100)
        : 0;

    const avgScoreSum = attempts.reduce(
      (sum, a) => sum + (a.normalizedScore ?? 0),
      0,
    );
    const averageScore = attempts.length
      ? round(avgScoreSum / attempts.length)
      : 0;

    const questionTypeBreakdown = Array.from(qTypeMap.entries()).map(
      ([questionType, stats]) => ({
        questionType,
        totalAnswered: stats.totalAnswered,
        totalCorrect: stats.totalCorrect,
        accuracy:
          stats.totalAnswered > 0
            ? round((stats.totalCorrect / stats.totalAnswered) * 100)
            : 0,
      }),
    );

    const categoryBreakdown = categoryList.map((c) => ({
      categoryType: c.categoryType,
      status: c.status,
      progressPercent: c.progressPercent,
      completionPercent: c.completionPercent,
      averageBestScore: c.averageBestScore,
      totalModules: c.totalModules,
      startedModules: c.startedModules,
      masteredModules: c.masteredModules,
      quizzesCompleted: c.quizzesCompleted,
    }));

    // Collect attempted modules across all categories for Focus Areas
    const attemptedModules = categoryList.flatMap((c) =>
      ((c as any).modules ?? [])
        .filter((m: any) => m.attemptsCompleted > 0)
        .map((m: any) => ({
          moduleId: m.moduleId,
          slug: m.slug,
          name: m.name,
          categoryType: c.categoryType,
          bestScore: m.bestScore,
          averageScore: m.averageScore,
          attemptsCompleted: m.attemptsCompleted,
          status: m.status,
        })),
    );

    const weakestModules = [...attemptedModules]
      .sort((a, b) => a.bestScore - b.bestScore)
      .slice(0, 4);

    const strongestModules = [...attemptedModules]
      .sort((a, b) => b.bestScore - a.bestScore)
      .slice(0, 4);

    return {
      jlptLevel: level,
      readinessScore,
      quizSummary: {
        totalAttempts: attempts.length,
        totalQuestionsAnswered,
        totalCorrectAnswers,
        overallAccuracy,
        averageScore,
      },
      questionTypeBreakdown,
      categoryBreakdown,
      moduleFocus: {
        weakestModules,
        strongestModules,
      },
    };
  }

  async getAnalyticsTrends(
    userId: string,
    level: JlptLevel = JlptLevel.N5,
    limit = 20,
    days?: number,
  ): Promise<AnalyticsTrendsResponseDto> {
    const safeLimit = days ? 200 : Math.min(Math.max(limit || 20, 5), 50);
    const where: any = {
      userId,
      status: UserAttemptStatus.COMPLETED,
      submittedAt: { not: null },
      quiz: { jlptLevel: level },
    };

    if (days) {
      const since = new Date(Date.now() - days * DAY_MS);
      where.submittedAt = { gte: since };
    }

    const recentAttemptsDesc = await this.db.userAttempt.findMany({
      where,
      orderBy: { submittedAt: "desc" },
      take: safeLimit,
      select: {
        id: true,
        score: true,
        normalizedScore: true,
        startedAt: true,
        submittedAt: true,
        quiz: {
          select: {
            title: true,
            module: { select: { name: true, categoryType: true } },
            quizConfig: { select: { numQuestions: true, durationSec: true } },
            _count: { select: { questions: true } },
          },
        },
      },
    });

    // Reverse to chronological order (oldest -> newest)
    const chronological = [...recentAttemptsDesc].reverse();

    const scoreTrend = chronological.map((a) => {
      const totalQuestions =
        a.quiz.quizConfig?.numQuestions ?? a.quiz._count.questions;
      const normalizedScore =
        a.normalizedScore ??
        (totalQuestions > 0 ? (a.score / totalQuestions) * 100 : 0);

      return {
        attemptId: a.id,
        date: (a.submittedAt ?? a.startedAt).toISOString(),
        quizTitle: a.quiz.title,
        moduleName: a.quiz.module?.name ?? null,
        categoryType: a.quiz.module?.categoryType ?? null,
        score: a.score,
        totalQuestions,
        normalizedScore: round(normalizedScore, 1),
      };
    });

    const pacing = buildPacingAnalytics(
      chronological.map((a) => {
        const numQuestions =
          a.quiz.quizConfig?.numQuestions ?? a.quiz._count.questions;
        const normalizedScore =
          a.normalizedScore ??
          (numQuestions > 0 ? (a.score / numQuestions) * 100 : 0);
        return {
          attemptId: a.id,
          date: (a.submittedAt ?? a.startedAt).toISOString(),
          quizTitle: a.quiz.module?.name ?? a.quiz.title,
          categoryType: a.quiz.module?.categoryType ?? null,
          numQuestions,
          startedAt: a.startedAt,
          submittedAt: a.submittedAt,
          durationSec: a.quiz.quizConfig?.durationSec ?? null,
          normalizedScore,
        };
      }),
    );

    return {
      jlptLevel: level,
      scoreTrend,
      pacing,
    };
  }

  async getAnalyticsRapidFire(
    userId: string,
    level: JlptLevel = JlptLevel.N5,
  ): Promise<AnalyticsRapidFireResponseDto> {
    const [lessons, overall, hardWords] = await Promise.all([
      this.db.rapidFireLesson.findMany({
        where: { jlptLevel: level },
        orderBy: { lessonNumber: "asc" },
        select: {
          id: true,
          lessonNumber: true,
          title: true,
          isPremium: true,
          _count: { select: { words: true } },
        },
      }),
      this.db.rapidFireOverallStat.findUnique({
        where: { userId_jlptLevel: { userId, jlptLevel: level } },
        include: { lessonStats: true },
      }),
      this.db.hardWord.findMany({
        where: {
          userId,
          rapidFireWord: { rapidFireLesson: { jlptLevel: level } },
        },
        select: {
          rapidFireWord: { select: { rapidFireLessonId: true } },
        },
      }),
    ]);

    const statByLesson = new Map(
      (overall?.lessonStats ?? []).map((s) => [s.rapidFireLessonId, s]),
    );

    const hardWordsByLesson = new Map<string, number>();
    for (const hw of hardWords) {
      const lid = hw.rapidFireWord.rapidFireLessonId;
      hardWordsByLesson.set(lid, (hardWordsByLesson.get(lid) ?? 0) + 1);
    }

    const hardWordDistribution = {
      clean: 0,
      fewHard: 0,
      manyHard: 0,
      notPracticed: 0,
    };

    let lessonsPracticed = 0;
    let totalWords = 0;

    const lessonBreakdown = lessons.map((lesson) => {
      const stat = statByLesson.get(lesson.id);
      const totalAnswers = stat?.totalAnswers ?? 0;
      const wordsInLesson = lesson._count.words;
      totalWords += wordsInLesson;
      const hardWordsCount = hardWordsByLesson.get(lesson.id) ?? 0;
      const hardWordPercent =
        wordsInLesson > 0 ? round((hardWordsCount / wordsInLesson) * 100) : 0;

      if (totalAnswers > 0) lessonsPracticed++;

      let hardWordTier: "CLEAN" | "FEW_HARD" | "MANY_HARD" | "NOT_PRACTICED" =
        "NOT_PRACTICED";
      if (hardWordsCount >= 4) {
        hardWordTier = "MANY_HARD";
        hardWordDistribution.manyHard++;
      } else if (hardWordsCount >= 1) {
        hardWordTier = "FEW_HARD";
        hardWordDistribution.fewHard++;
      } else if (totalAnswers > 0) {
        hardWordTier = "CLEAN";
        hardWordDistribution.clean++;
      } else {
        hardWordDistribution.notPracticed++;
      }

      return {
        lessonId: lesson.id,
        lessonNumber: lesson.lessonNumber,
        title: lesson.title,
        isPremium: lesson.isPremium,
        totalWords: wordsInLesson,
        totalAnswers,
        hardWordsCount,
        hardWordPercent,
        hardWordTier,
        lastPracticed: stat?.lastPracticed
          ? stat.lastPracticed.toISOString()
          : null,
      };
    });

    const totalLessons = lessons.length;
    const totalAnswers = overall?.totalAnswers ?? 0;

    const hardWordHotspots = lessonBreakdown
      .filter((l) => l.hardWordsCount > 0)
      .sort((a, b) => b.hardWordsCount - a.hardWordsCount)
      .slice(0, 5)
      .map((l) => ({
        lessonId: l.lessonId,
        lessonNumber: l.lessonNumber,
        title: l.title,
        hardWordsCount: l.hardWordsCount,
        totalWords: l.totalWords,
        hardWordPercent: l.hardWordPercent,
      }));

    return {
      jlptLevel: level,
      summary: {
        totalLessons,
        lessonsPracticed,
        coveragePercent:
          totalLessons > 0 ? round((lessonsPracticed / totalLessons) * 100) : 0,
        totalWords,
        totalAnswers,
        totalHardWords: hardWords.length,
        hardWordRate:
          totalWords > 0 ? round((hardWords.length / totalWords) * 100) : 0,
      },
      hardWordDistribution,
      lessonBreakdown,
      hardWordHotspots,
    };
  }

  async getAnalyticsLeaderboard(
    userId: string,
    level?: JlptLevel,
  ): Promise<AnalyticsLeaderboardResponseDto> {
    if (!this.leaderboard) {
      return {
        jlptLevel: level ?? "ALL",
        categories: [],
        scoreDistribution: [],
      };
    }
    return this.leaderboard.getUserLeaderboardAnalytics(userId, level);
  }

  parseLimit(raw?: string, defaultVal = 20): number {
    if (!raw) return defaultVal;
    const parsed = parseInt(raw, 10);
    if (isNaN(parsed) || parsed < 5 || parsed > 50) {
      throw new BadRequestException(
        `Invalid limit '${raw}'. Limit must be between 5 and 50.`,
      );
    }
    return parsed;
  }

  parseDays(raw?: string): number | undefined {
    if (!raw) return undefined;
    const parsed = parseInt(raw, 10);
    if (isNaN(parsed) || parsed < 1 || parsed > 365) {
      throw new BadRequestException(
        `Invalid days '${raw}'. Days must be between 1 and 365.`,
      );
    }
    return parsed;
  }

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  parseOptionalLevel(raw?: string): JlptLevel | undefined {
    if (!raw) return undefined;
    const v = raw.toUpperCase();
    if (!(v in JlptLevel)) {
      throw new BadRequestException(`Invalid jlptLevel '${raw}'`);
    }
    return v as JlptLevel;
  }

  parseYear(raw?: string): number | undefined {
    if (!raw) return undefined;
    const year = parseInt(raw, 10);
    if (isNaN(year) || year < 2000 || year > 2100) {
      throw new BadRequestException(
        `Invalid year '${raw}'. Year must be between 2000 and 2100.`,
      );
    }
    return year;
  }

  parseLevel(raw?: string): JlptLevel {
    if (!raw) return JlptLevel.N5;
    const v = raw.toUpperCase();
    if (!(v in JlptLevel)) {
      throw new BadRequestException(`Invalid jlptLevel '${raw}'`);
    }
    return v as JlptLevel;
  }

  parseCategory(raw: string): CategoryType {
    const v = raw?.toUpperCase();
    if (!v || !(v in CategoryType)) {
      throw new BadRequestException(`Invalid categoryType '${raw}'`);
    }
    return v as CategoryType;
  }

  private async buildCategory(
    userId: string,
    level: JlptLevel,
    category: CategoryType,
    includeModules: boolean,
  ) {
    const modules = await this.db.module.findMany({
      where: { jlptLevel: level, categoryType: category },
      select: { id: true, slug: true, name: true, isPremium: true },
      orderBy: { createdAt: "asc" },
    });

    const empty = {
      categoryType: category,
      status: "COMING_SOON" as const,
      progressPercent: 0,
      completionPercent: 0,
      averageBestScore: 0,
      totalModules: 0,
      startedModules: 0,
      masteredModules: 0,
      quizzesCompleted: 0,
      lastActivityAt: null as Date | null,
      ...(includeModules ? { modules: [] as any[] } : {}),
    };
    if (modules.length === 0) return empty;

    const attempts = await this.db.userAttempt.findMany({
      where: {
        userId,
        quiz: { moduleId: { in: modules.map((m) => m.id) } },
        status: { in: [UserAttemptStatus.COMPLETED, UserAttemptStatus.ONGOING] },
      },
      select: {
        status: true,
        normalizedScore: true,
        submittedAt: true,
        startedAt: true,
        quiz: { select: { moduleId: true } },
      },
    });

    type Agg = {
      best: number;
      completed: number;
      ongoing: boolean;
      last: Date | null;
      scoreSum: number;
    };
    const byModule = new Map<string, Agg>();
    let lastActivityAt: Date | null = null;
    let quizzesCompleted = 0;

    for (const a of attempts) {
      const id = a.quiz.moduleId!;
      const agg =
        byModule.get(id) ??
        { best: 0, completed: 0, ongoing: false, last: null, scoreSum: 0 };
      const when = a.submittedAt ?? a.startedAt;
      if (!agg.last || when > agg.last) agg.last = when;
      if (!lastActivityAt || when > lastActivityAt) lastActivityAt = when;

      if (a.status === UserAttemptStatus.COMPLETED) {
        const s = a.normalizedScore ?? 0;
        agg.completed++;
        agg.scoreSum += s;
        agg.best = Math.max(agg.best, s);
        quizzesCompleted++;
      } else {
        agg.ongoing = true;
      }
      byModule.set(id, agg);
    }

    let started = 0;
    let mastered = 0;
    let bestSum = 0;

    const moduleItems = modules.map((m) => {
      const agg = byModule.get(m.id);
      const hasCompleted = !!agg && agg.completed > 0;
      let status: ModuleProgressStatus = "NOT_STARTED";
      if (agg && agg.best >= MASTERY_THRESHOLD) status = "MASTERED";
      else if (agg) status = "IN_PROGRESS";

      if (hasCompleted) {
        started++;
        bestSum += agg!.best;
      } else if (agg) {
        started++; // ongoing attempt only
      }
      if (status === "MASTERED") mastered++;

      return {
        moduleId: m.id,
        slug: m.slug,
        name: m.name,
        isPremium: m.isPremium,
        status,
        bestScore: round(agg?.best ?? 0),
        averageScore: agg?.completed ? round(agg.scoreSum / agg.completed) : 0,
        attemptsCompleted: agg?.completed ?? 0,
        hasOngoingAttempt: agg?.ongoing ?? false,
        lastAttemptAt: agg?.last ?? null,
      };
    });

    const total = modules.length;
    const averageBestScore = round(bestSum / total);

    return {
      categoryType: category,
      status: (started === 0
        ? "NOT_STARTED"
        : mastered === total
          ? "COMPLETED"
          : "IN_PROGRESS") as string,
      // Main bar value: avg of best scores across ALL modules (untouched = 0).
      progressPercent: averageBestScore,
      completionPercent: round((mastered / total) * 100),
      averageBestScore,
      totalModules: total,
      startedModules: started,
      masteredModules: mastered,
      quizzesCompleted,
      lastActivityAt,
      ...(includeModules ? { modules: moduleItems } : {}),
    };
  }

  private async getRapidFireSummary(userId: string, level: JlptLevel) {
    const [totalLessons, overall, hardWords] = await Promise.all([
      this.db.rapidFireLesson.count({ where: { jlptLevel: level } }),
      this.db.rapidFireOverallStat.findUnique({
        where: { userId_jlptLevel: { userId, jlptLevel: level } },
        include: { lessonStats: true },
      }),
      this.db.hardWord.count({
        where: {
          userId,
          rapidFireWord: { rapidFireLesson: { jlptLevel: level } },
        },
      }),
    ]);

    const practiced = (overall?.lessonStats ?? []).filter(
      (s) => s.totalAnswers > 0,
    );
    const lastPracticedAt = practiced.reduce<Date | null>(
      (acc, s) =>
        s.lastPracticed && (!acc || s.lastPracticed > acc)
          ? s.lastPracticed
          : acc,
      null,
    );
    const lessonsPracticed = practiced.length;

    return {
      status:
        totalLessons === 0
          ? "COMING_SOON"
          : lessonsPracticed === 0
            ? "NOT_STARTED"
            : lessonsPracticed >= totalLessons
              ? "COMPLETED"
              : "IN_PROGRESS",
      progressPercent: totalLessons
        ? round((lessonsPracticed / totalLessons) * 100)
        : 0,
      masteryRate: overall?.masteryRate ?? 0,
      totalLessons,
      lessonsPracticed,
      hardWords,
      totalAnswers: overall?.totalAnswers ?? 0,
      totalCorrect: overall?.totalCorrect ?? 0,
      lastPracticedAt,
    };
  }

  private async getActivity(userId: string, level: JlptLevel) {
    const [attempts, rapidFireStats] = await Promise.all([
      this.db.userAttempt.findMany({
        where: {
          userId,
          status: UserAttemptStatus.COMPLETED,
          quiz: { jlptLevel: level },
        },
        select: { submittedAt: true, normalizedScore: true },
        orderBy: { submittedAt: "desc" },
      }),
      this.db.rapidFireLessonStat.findMany({
        where: {
          userId,
          rapidFireLesson: { jlptLevel: level },
          lastPracticed: { not: null },
        },
        select: { lastPracticed: true },
        orderBy: { lastPracticed: "desc" },
      }),
    ]);

    const days = new Set<number>();
    let scoreSum = 0;
    for (const a of attempts) {
      if (a.submittedAt) days.add(dayKey(a.submittedAt));
      scoreSum += a.normalizedScore ?? 0;
    }
    for (const rf of rapidFireStats) {
      if (rf.lastPracticed) days.add(dayKey(rf.lastPracticed));
    }

    // Calculate streaks
    const { currentStreak, longestStreak } = calculateStreaks(days);

    const today = dayKey(new Date());
    const weekAgo = today - 6;
    const last7Days = Array.from({ length: 7 }, (_, i) => {
      const k = weekAgo + i;
      return {
        date: new Date(k * DAY_MS).toISOString().slice(0, 10),
        quizzes: attempts.filter(
          (a) => a.submittedAt && dayKey(a.submittedAt) === k,
        ).length,
      };
    });

    const latestAttemptDate = attempts[0]?.submittedAt ?? null;
    const latestRfDate = rapidFireStats[0]?.lastPracticed ?? null;
    const lastActivityAt =
      latestAttemptDate && latestRfDate
        ? latestAttemptDate > latestRfDate
          ? latestAttemptDate
          : latestRfDate
        : latestAttemptDate ?? latestRfDate ?? null;

    return {
      quizzesCompleted: attempts.length,
      averageScore: attempts.length ? round(scoreSum / attempts.length) : 0,
      currentStreak,
      longestStreak,
      activeToday: days.has(today),
      lastActivityAt,
      last7Days,
    };
  }
}
