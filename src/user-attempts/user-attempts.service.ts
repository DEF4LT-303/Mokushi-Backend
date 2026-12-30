import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { CategoryType, JlptLevel, UserAttemptStatus } from "@prisma/client";
import { AppLoggerService } from "src/common/logger/app-logger.service";
import { DatabaseService } from "src/database/database.service";
import { LeaderboardService } from "src/leaderboard/leaderboard.service";
import { CreateUserAttemptDto } from "./dto/create-user-attempt.dto";

// How long past its deadline an unsubmitted attempt is left ONGOING
const ABANDONED_BUFFER_MS = 60 * 60 * 1000;
// Time limit assumed for cleanup when an attempt's quiz config was deleted
const UNTIMED_ATTEMPT_LIFETIME_SEC = 24 * 60 * 60;
const ABANDONED_BATCH_SIZE = 500;

@Injectable()
export class UserAttemptsService {
  private readonly logger = new AppLoggerService(UserAttemptsService.name);

  private readonly submissionGracePeriodMs = (() => {
    const envValue = process.env.QUIZ_GRACE_PERIOD;
    if (!envValue) return 10_000;
    const parsed = parseInt(envValue.replace(/_/g, ""), 10);
    return Number.isNaN(parsed) ? 10_000 : parsed;
  })();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly leaderboardService: LeaderboardService,
  ) {}

  private async invalidateLeaderboardCache(
    userId?: string | null,
    moduleId?: string | null,
    jlptLevel?: string,
  ) {
    if (moduleId || jlptLevel) {
      await this.leaderboardService.onAttemptCompleted(
        userId,
        moduleId,
        jlptLevel,
      );
    }
  }

  async createAttempt(dto: CreateUserAttemptDto) {
    return this.databaseService.userAttempt.create({
      data: { ...dto, score: 0, status: "ONGOING" },
    });
  }

  async cancelAttempt(userAttemptId: string, userId: string) {
    const attempt = await this.databaseService.userAttempt.findUnique({
      where: { id: userAttemptId },
    });

    if (!attempt) {
      throw new NotFoundException(
        `User attempt with id '${userAttemptId}' not found`,
      );
    }

    if (attempt.userId !== userId) {
      throw new ForbiddenException(
        `You do not have permission to cancel this attempt`,
      );
    }

    if (attempt.status === "COMPLETED") {
      throw new BadRequestException(`Cannot cancel a completed quiz attempt`);
    }

    if (attempt.status === "CANCELLED") {
      throw new BadRequestException(`Quiz attempt is already cancelled`);
    }

    // Conditional on ONGOING so a cancel cannot overwrite a concurrent submit
    const { count } = await this.databaseService.userAttempt.updateMany({
      where: { id: userAttemptId, status: "ONGOING" },
      data: { status: "CANCELLED", submittedAt: new Date() },
    });

    if (count === 0) {
      throw new BadRequestException(`Quiz attempt is no longer ongoing`);
    }

    return { success: true, message: "Quiz attempt cancelled successfully" };
  }

  /**
   * Latest ONGOING attempt of this user for the module and config whose time
   * has not run out, so that starting the quiz again does not reset the timer.
   */
  async findResumableAttempt(
    userId: string,
    moduleId: string,
    quizConfigId: string,
  ) {
    // Prisma drops undefined filters, which would match other users' attempts
    if (!userId || !moduleId || !quizConfigId) return null;

    const attempt = await this.databaseService.userAttempt.findFirst({
      where: { userId, status: "ONGOING", quiz: { moduleId, quizConfigId } },
      orderBy: { startedAt: "desc" },
      include: { quiz: { include: { quizConfig: true } } },
    });

    const durationSec = attempt?.quiz.quizConfig?.durationSec;
    if (!attempt || !durationSec) return null;

    const deadline = this.getDeadline(attempt.startedAt, durationSec);
    return deadline.getTime() > Date.now() ? attempt : null;
  }

  /**
   * Closes attempts that were never submitted. They are CANCELLED rather than
   * COMPLETED so they do not count as zeros in averages and leaderboards.
   */
  @Cron("0 */15 * * * *")
  async cancelAbandonedAttempts() {
    const cutoff = Date.now() - ABANDONED_BUFFER_MS;

    const candidates = await this.databaseService.userAttempt.findMany({
      where: { status: "ONGOING", startedAt: { lt: new Date(cutoff) } },
      select: {
        id: true,
        startedAt: true,
        quiz: { select: { quizConfig: { select: { durationSec: true } } } },
      },
      orderBy: { startedAt: "asc" },
      take: ABANDONED_BATCH_SIZE,
    });

    let cancelled = 0;
    for (const attempt of candidates) {
      const durationSec = attempt.quiz.quizConfig?.durationSec;
      const deadline = this.getDeadline(
        attempt.startedAt,
        durationSec ?? UNTIMED_ATTEMPT_LIFETIME_SEC,
      );
      if (deadline.getTime() > cutoff) continue;

      const { count } = await this.databaseService.userAttempt.updateMany({
        where: { id: attempt.id, status: "ONGOING" },
        data: {
          status: "CANCELLED",
          // Not "now", so history does not show days of time taken
          submittedAt: durationSec ? deadline : attempt.startedAt,
        },
      });
      cancelled += count;
    }

    if (cancelled > 0) {
      this.logger.log(`Cancelled ${cancelled} abandoned quiz attempt(s)`);
    }

    return cancelled;
  }

  async submitQuizAnswers(
    userAttemptId: string,
    userId: string,
    answers: { quizQuestionId: string; answer: string }[],
  ) {
    const attempt = await this.findAttemptWithConfig(userAttemptId);

    if (attempt.userId !== userId) {
      throw new ForbiddenException(
        `You do not have permission to submit this attempt`,
      );
    }

    if (attempt.status !== "ONGOING") {
      return this.getClosedAttemptSubmission(attempt);
    }

    const quizQuestions = await this.findQuizQuestions(attempt.quizId);
    const submittedAt = new Date();
    const expired = this.isPastGracePeriod(attempt, submittedAt);

    const results = this.buildResults(
      quizQuestions,
      new Map(answers.map((a) => [a.quizQuestionId, a.answer])),
    );

    // Late answers are kept for review but earn nothing
    const score = expired ? 0 : results.filter((r) => r.isCorrect).length;
    const totalQuestions = results.length;
    const normalizedScore =
      totalQuestions > 0
        ? parseFloat(((score / totalQuestions) * 100).toFixed(2))
        : 0;

    const claimed = await this.databaseService.$transaction(async (tx) => {
      // Only one request can move the attempt out of ONGOING
      const { count } = await tx.userAttempt.updateMany({
        where: { id: userAttemptId, status: "ONGOING" },
        data: { score, normalizedScore, status: "COMPLETED", submittedAt },
      });
      if (count === 0) return false;

      await tx.userAnswer.deleteMany({ where: { userAttemptId } });
      await tx.userAnswer.createMany({
        data: results.map((r) => ({
          userAttemptId,
          quizQuestionId: r.quizQuestionId,
          answer: r.userAnswer,
          correct: r.isCorrect,
        })),
      });
      return true;
    });

    if (!claimed) {
      return this.getClosedAttemptSubmission(
        await this.findAttemptWithConfig(userAttemptId),
      );
    }

    await this.invalidateLeaderboardCache(
      attempt.userId,
      attempt.quiz.moduleId,
      attempt.quiz.jlptLevel,
    );

    return {
      expired,
      score,
      totalQuestions,
      timeTaken: this.getTimeTakenSeconds(attempt.startedAt, submittedAt),
      results,
    };
  }

  getDeadline(startedAt: Date, durationSec: number): Date {
    return new Date(startedAt.getTime() + durationSec * 1000);
  }

  private isPastGracePeriod(
    attempt: {
      startedAt: Date;
      quiz: { quizConfig: { durationSec: number } | null };
    },
    at: Date,
  ): boolean {
    const durationSec = attempt.quiz.quizConfig?.durationSec;
    if (!durationSec) return false;

    const deadline = this.getDeadline(attempt.startedAt, durationSec);
    return at.getTime() > deadline.getTime() + this.submissionGracePeriodMs;
  }

  private async findAttemptWithConfig(userAttemptId: string) {
    const attempt = await this.databaseService.userAttempt.findUnique({
      where: { id: userAttemptId },
      include: { quiz: { include: { quizConfig: true } } },
    });

    if (!attempt) {
      throw new NotFoundException(
        `User attempt with id '${userAttemptId}' not found`,
      );
    }

    return attempt;
  }

  private findQuizQuestions(quizId: string) {
    return this.databaseService.quizQuestion.findMany({
      where: { quizId },
      include: { question: true },
      orderBy: { order: "asc" },
    });
  }

  private buildResults(
    quizQuestions: Awaited<
      ReturnType<UserAttemptsService["findQuizQuestions"]>
    >,
    answersMap: Map<string, string | null>,
  ) {
    return quizQuestions.map((qq) => {
      const userAnswer = answersMap.get(qq.id) || null;

      return {
        quizQuestionId: qq.id,
        question: {
          id: qq.question.id,
          content: qq.question.content,
          options: qq.question.options,
          correctAnswer: qq.question.correctAnswer,
          explanation: qq.question.explanation,
          questionType: qq.question.questionType,
        },
        userAnswer,
        correctAnswer: qq.question.correctAnswer,
        isCorrect: userAnswer === qq.question.correctAnswer,
      };
    });
  }

  /** Response for a submit that reaches an attempt which is already closed. */
  private async getClosedAttemptSubmission(
    attempt: Awaited<ReturnType<UserAttemptsService["findAttemptWithConfig"]>>,
  ) {
    const timeTaken = this.getTimeTakenSeconds(
      attempt.startedAt,
      attempt.submittedAt,
    );

    if (attempt.status === "CANCELLED") {
      // After the deadline this is normally the cleanup job having got there
      // first. Succeed with a zero score so the client can finish the quiz.
      if (!this.isPastGracePeriod(attempt, new Date())) {
        throw new BadRequestException(
          "Cannot submit answers for a cancelled quiz attempt",
        );
      }

      return {
        expired: true,
        score: 0,
        totalQuestions: await this.databaseService.quizQuestion.count({
          where: { quizId: attempt.quizId },
        }),
        timeTaken,
        results: [],
      };
    }

    const [quizQuestions, savedAnswers] = await Promise.all([
      this.findQuizQuestions(attempt.quizId),
      this.databaseService.userAnswer.findMany({
        where: { userAttemptId: attempt.id },
      }),
    ]);

    return {
      alreadySubmitted: true,
      expired: this.isPastGracePeriod(
        attempt,
        attempt.submittedAt ?? attempt.startedAt,
      ),
      score: attempt.score,
      totalQuestions: quizQuestions.length,
      timeTaken,
      results: this.buildResults(
        quizQuestions,
        new Map(savedAnswers.map((a) => [a.quizQuestionId, a.answer])),
      ),
    };
  }

  private getTimeTakenSeconds(
    startedAt: Date,
    submittedAt?: Date | null,
  ): number {
    if (!submittedAt) {
      return 0;
    }

    return Math.round((submittedAt.getTime() - startedAt.getTime()) / 1000);
  }

  private getPerformanceLabel(score: number, totalQuestions: number): string {
    if (totalQuestions === 0) return "N/A";
    const pct = (score / totalQuestions) * 100;
    if (pct >= 70) return "EXCELLENT";
    if (pct >= 40) return "GOOD";
    return "POOR";
  }

  async getQuizHistory(
    userId: string,
    limit?: number,
    offset?: number,
    categoryType?: string,
    status?: UserAttemptStatus,
    jlptLevel?: string,
  ) {
    const whereClause: any = {
      userId,
      status: status ? status : { in: ["COMPLETED", "CANCELLED"] },
    };

    const quizWhere: any = {};

    if (categoryType) {
      const normalizedCategory = categoryType.toUpperCase() as CategoryType;
      if (!Object.values(CategoryType).includes(normalizedCategory)) {
        throw new BadRequestException(`Invalid categoryType '${categoryType}'`);
      }
      quizWhere.module = {
        categoryType: normalizedCategory,
      };
    }

    if (jlptLevel) {
      const normalizedJlpt = jlptLevel.toUpperCase() as JlptLevel;
      if (!Object.values(JlptLevel).includes(normalizedJlpt)) {
        throw new BadRequestException(`Invalid jlptLevel '${jlptLevel}'`);
      }
      quizWhere.jlptLevel = normalizedJlpt;
    }

    if (Object.keys(quizWhere).length > 0) {
      whereClause.quiz = quizWhere;
    }

    const queryOptions: any = {
      where: whereClause,
      include: {
        quiz: {
          select: {
            id: true,
            jlptLevel: true,
            module: {
              select: { categoryType: true },
            },
          },
        },
      },
      orderBy: { submittedAt: "desc" },
    };

    if (limit !== undefined) {
      queryOptions.take = limit;
    }
    if (offset !== undefined) {
      queryOptions.skip = offset;
    }

    // Get total count
    const totalCount = await this.databaseService.userAttempt.count({
      where: whereClause,
    });

    const attempts = (await this.databaseService.userAttempt.findMany(
      queryOptions,
    )) as any[];

    const quizIds = [...new Set(attempts.map((a) => a.quizId))];

    const questionCounts = await this.databaseService.quizQuestion.groupBy({
      by: ["quizId"],
      where: { quizId: { in: quizIds } },
      _count: { _all: true },
    });

    const countMap = new Map(
      questionCounts.map((q) => [q.quizId, q._count._all]),
    );

    const data = attempts.map((attempt) => {
      const totalQuestions = countMap.get(attempt.quizId) ?? 0;

      return {
        id: attempt.id,
        jlptLevel: attempt.quiz.jlptLevel,
        category: attempt.quiz.module?.categoryType ?? "UNKNOWN",
        status: attempt.status,
        date:
          attempt.submittedAt?.toISOString() ?? attempt.startedAt.toISOString(),
        score: attempt.score,
        totalQuestions,
        timeTaken: this.getTimeTakenSeconds(
          attempt.startedAt,
          attempt.submittedAt,
        ),
        performance:
          attempt.status === "CANCELLED"
            ? "CANCELLED"
            : this.getPerformanceLabel(attempt.score, totalQuestions),
      };
    });

    return {
      total: totalCount,
      data,
    };
  }

  async getQuizHistoryDetail(userAttemptId: string, userId: string) {
    const attempt = await this.databaseService.userAttempt.findUnique({
      where: { id: userAttemptId },
      include: {
        quiz: {
          include: {
            module: true,
            quizConfig: true,
          },
        },
        userAnswers: {
          include: {
            quizQuestion: {
              include: {
                question: true,
              },
            },
          },
        },
      },
    });

    if (!attempt) {
      throw new NotFoundException(
        `User attempt with id '${userAttemptId}' not found`,
      );
    }

    if (attempt.userId !== userId) {
      throw new ForbiddenException(
        `You do not have permission to view this attempt`,
      );
    }

    if (attempt.status === "ONGOING") {
      throw new NotFoundException(
        "This quiz attempt has not been completed or cancelled yet",
      );
    }

    const totalQuestions = await this.databaseService.quizQuestion.count({
      where: { quizId: attempt.quizId },
    });

    // Build results with detailed question info
    const results = attempt.userAnswers.map((ua) => ({
      quizQuestionId: ua.quizQuestionId,
      question: {
        id: ua.quizQuestion.question.id,
        content: ua.quizQuestion.question.content,
        options: ua.quizQuestion.question.options,
        correctAnswer: ua.quizQuestion.question.correctAnswer,
        explanation: ua.quizQuestion.question.explanation,
        questionType: ua.quizQuestion.question.questionType,
      },
      userAnswer: ua.answer || null,
      correctAnswer: ua.quizQuestion.question.correctAnswer,
      isCorrect: ua.correct,
    }));

    return {
      success: true,
      submission: {
        status: attempt.status,
        quizDate: attempt.submittedAt || attempt.startedAt,
        score: attempt.score,
        totalQuestions,
        timeTaken: this.getTimeTakenSeconds(
          attempt.startedAt,
          attempt.submittedAt,
        ),
        results,
      },
    };
  }
}
