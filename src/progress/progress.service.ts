import { BadRequestException, Injectable } from "@nestjs/common";
import { CategoryType, JlptLevel, UserAttemptStatus } from "@prisma/client";
import { DatabaseService } from "src/database/database.service";

/** Best normalized score (0-100) at which a module counts as mastered. */
export const MASTERY_THRESHOLD = 70;

export type ModuleProgressStatus = "NOT_STARTED" | "IN_PROGRESS" | "MASTERED";

const DAY_MS = 24 * 60 * 60 * 1000;
const dayKey = (d: Date) => Math.floor(d.getTime() / DAY_MS);
const round = (n: number, p = 1) => Number(n.toFixed(p));

@Injectable()
export class ProgressService {
  constructor(private readonly db: DatabaseService) {}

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

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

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
    const attempts = await this.db.userAttempt.findMany({
      where: {
        userId,
        status: UserAttemptStatus.COMPLETED,
        quiz: { jlptLevel: level },
      },
      select: { submittedAt: true, normalizedScore: true },
      orderBy: { submittedAt: "desc" },
    });

    const days = new Set<number>();
    let scoreSum = 0;
    for (const a of attempts) {
      if (a.submittedAt) days.add(dayKey(a.submittedAt));
      scoreSum += a.normalizedScore ?? 0;
    }

    // Streak: consecutive days ending today (or yesterday, so it isn't lost
    // until a full day is missed).
    const today = dayKey(new Date());
    let cursor = days.has(today) ? today : today - 1;
    let currentStreak = 0;
    while (days.has(cursor)) {
      currentStreak++;
      cursor--;
    }

    const sorted = [...days].sort((a, b) => a - b);
    let longest = 0;
    let run = 0;
    for (let i = 0; i < sorted.length; i++) {
      run = i > 0 && sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
      longest = Math.max(longest, run);
    }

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

    return {
      quizzesCompleted: attempts.length,
      averageScore: attempts.length ? round(scoreSum / attempts.length) : 0,
      currentStreak,
      longestStreak: longest,
      activeToday: days.has(today),
      lastActivityAt: attempts[0]?.submittedAt ?? null,
      last7Days,
    };
  }
}
