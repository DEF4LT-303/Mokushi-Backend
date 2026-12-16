import { Injectable, NotFoundException } from "@nestjs/common";
import { JlptLevel, UserAttemptStatus } from "@prisma/client";
import { DatabaseService } from "src/database/database.service";
import { LeaderboardService } from "src/leaderboard/leaderboard.service";
import { ProgressService } from "src/progress/progress.service";

const RECENT_ATTEMPTS = 5;
const HARD_WORDS_PREVIEW = 12;

const round = (n: number, p = 1) => Number(n.toFixed(p));

function performanceOf(percent: number): "EXCELLENT" | "GOOD" | "POOR" {
  if (percent >= 70) return "EXCELLENT";
  if (percent >= 40) return "GOOD";
  return "POOR";
}

@Injectable()
export class ProfileService {
  constructor(
    private readonly db: DatabaseService,
    private readonly progress: ProgressService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  async getProfile(userId: string, level: JlptLevel = JlptLevel.N5) {
    const [user, overview, quizAgg, recent, hardMarks, lessons, lessonStats, board] =
      await Promise.all([
        this.db.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            fullName: true,
            firstName: true,
            lastName: true,
            email: true,
            picture: true,
            role: true,
            provider: true,
            password: true,
            createdAt: true,
            purchases: {
              select: { planType: true, purchasedAt: true },
              orderBy: { purchasedAt: "asc" },
            },
          },
        }),
        this.progress.getOverview(userId, level),
        this.db.userAttempt.aggregate({
          where: {
            userId,
            status: UserAttemptStatus.COMPLETED,
            normalizedScore: { not: null },
          },
          _avg: { normalizedScore: true },
          _count: { _all: true },
        }),
        this.db.userAttempt.findMany({
          where: { userId, status: UserAttemptStatus.COMPLETED },
          orderBy: { submittedAt: "desc" },
          take: RECENT_ATTEMPTS,
          select: {
            id: true,
            score: true,
            normalizedScore: true,
            submittedAt: true,
            quiz: {
              select: {
                id: true,
                title: true,
                jlptLevel: true,
                module: { select: { id: true, name: true, categoryType: true } },
                _count: { select: { questions: true } },
              },
            },
          },
        }),
        this.db.hardWord.findMany({
          where: { userId, rapidFireWord: { rapidFireLesson: { jlptLevel: level } } },
          orderBy: { createdAt: "desc" },
          select: {
            rapidFireWord: {
              select: {
                id: true,
                word: true,
                reading: true,
                romaji: true,
                meaning: true,
                rapidFireLessonId: true,
              },
            },
          },
        }),
        this.db.rapidFireLesson.findMany({
          where: { jlptLevel: level },
          orderBy: { lessonNumber: "asc" },
          select: { id: true, lessonNumber: true, title: true, isPremium: true },
        }),
        this.db.rapidFireLessonStat.findMany({
          where: { userId, rapidFireLesson: { jlptLevel: level } },
          select: { rapidFireLessonId: true, totalAnswers: true },
        }),
        this.leaderboard.getGlobalLeaderboard(userId).catch(() => null),
      ]);

    if (!user) throw new NotFoundException("User not found");

    // ---- lesson map -------------------------------------------------
    const practiced = new Set(
      lessonStats.filter((s) => s.totalAnswers > 0).map((s) => s.rapidFireLessonId),
    );
    const hardPerLesson = new Map<string, number>();
    for (const h of hardMarks) {
      const id = h.rapidFireWord.rapidFireLessonId;
      hardPerLesson.set(id, (hardPerLesson.get(id) ?? 0) + 1);
    }
    const lessonMap = lessons.map((l) => {
      const hard = hardPerLesson.get(l.id) ?? 0;
      const isPracticed = practiced.has(l.id);
      return {
        lessonId: l.id,
        lessonNumber: l.lessonNumber,
        title: l.title,
        isPremium: l.isPremium,
        hardWordCount: hard,
        state: !isPracticed
          ? "NOT_STARTED"
          : hard > 0
            ? "HAS_HARD_WORDS"
            : "PRACTICED",
      };
    });

    // ---- recent attempts -------------------------------------------
    const recentAttempts = recent.map((a) => {
      const total = a.quiz._count.questions;
      const percent =
        a.normalizedScore ?? (total > 0 ? (a.score / total) * 100 : 0);
      return {
        attemptId: a.id,
        quizId: a.quiz.id,
        name: a.quiz.module?.name ?? a.quiz.title,
        categoryType: a.quiz.module?.categoryType ?? null,
        jlptLevel: a.quiz.jlptLevel,
        score: `${a.score}/${total}`,
        scoreValue: a.score,
        totalQuestions: total,
        percent: round(percent),
        performance: performanceOf(percent),
        completedAt: a.submittedAt,
      };
    });

    const rank = board?.currentUserRank ?? null;

    return {
      user: {
        id: user.id,
        name:
          user.fullName ||
          [user.firstName, user.lastName].filter(Boolean).join(" ") ||
          user.email.split("@")[0],
        email: user.email,
        picture: user.picture,
        role: user.role,
        provider: user.provider,
        /** false for Google-only accounts: the change-password form should be hidden. */
        hasPassword: !!user.password,
        memberSince: user.createdAt,
        ownedPlans: user.purchases.map((p) => p.planType),
      },
      stats: {
        quizzesTaken: quizAgg._count._all,
        averageScore: round(quizAgg._avg.normalizedScore ?? 0),
        rapidFireMastery: overview.rapidFire.masteryRate,
        leaderboardRank: rank?.rank ?? null,
        leaderboardTotalUsers: board?.totalUsers ?? 0,
        currentStreak: overview.activity.currentStreak,
      },
      progress: {
        jlptLevel: level,
        grammar: overview.categories.grammar.progressPercent,
        vocabulary: overview.categories.vocabulary.progressPercent,
        listening: overview.categories.listening.progressPercent,
        rapidFire: overview.rapidFire.masteryRate,
        rapidFireCoverage: overview.rapidFire.progressPercent,
        overall: overview.overallPercent,
      },
      recentAttempts,
      hardWords: {
        total: hardMarks.length,
        items: hardMarks.slice(0, HARD_WORDS_PREVIEW).map((h) => h.rapidFireWord),
      },
      lessonMap,
    };
  }
}
