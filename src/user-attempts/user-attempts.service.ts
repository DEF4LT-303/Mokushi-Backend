import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CategoryType, JlptLevel, UserAttemptStatus } from "@prisma/client";
import { DatabaseService } from "src/database/database.service";
import { LeaderboardService } from "src/leaderboard/leaderboard.service";
import { CreateUserAnswerDto } from "./dto/create-user-answer.dto";
import { CreateUserAttemptDto } from "./dto/create-user-attempt.dto";
import { UpdateUserAttemptDto } from "./dto/update-user-attempt.dto";

@Injectable()
export class UserAttemptsService {
  private readonly submissionGracePeriodMs = (() => {
    const envValue = process.env.QUIZ_GRACE_PERDIOD;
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

    await this.databaseService.userAttempt.update({
      where: { id: userAttemptId },
      data: { status: "CANCELLED", submittedAt: new Date() },
    });

    return { success: true, message: "Quiz attempt cancelled successfully" };
  }

  async updateAttempt(id: string, dto: UpdateUserAttemptDto) {
    const updatedAttempt = await this.databaseService.userAttempt.update({
      where: { id },
      data: dto,
      include: {
        quiz: true,
      },
    });

    // Invalidate leaderboard cache if score or status changed
    if (dto.score !== undefined || dto.status !== undefined) {
      await this.invalidateLeaderboardCache(
        updatedAttempt.userId,
        updatedAttempt.quiz.moduleId,
      );
    }

    return updatedAttempt;
  }

  createUserAnswers(attemptId: string, answers: CreateUserAnswerDto[]) {
    return this.databaseService.userAnswer.createMany({
      data: answers.map((ans) => ({
        userAttemptId: attemptId,
        quizQuestionId: ans.quizQuestionId,
        answer: ans.answer,
        correct: ans.correct,
      })),
    });
  }

  async calculateScore(userAttemptId: string) {
    const answers = await this.databaseService.userAnswer.findMany({
      where: { userAttemptId },
    });
    const score = answers.filter((ans) => ans.correct).length;
    const updatedAttempt = await this.databaseService.userAttempt.update({
      where: { id: userAttemptId },
      data: { score, status: "COMPLETED" },
      include: {
        quiz: true,
      },
    });

    // Invalidate leaderboard cache since score/completed are updated
    await this.invalidateLeaderboardCache(
      updatedAttempt.userId,
      updatedAttempt.quiz.moduleId,
      updatedAttempt.quiz.jlptLevel,
    );

    return score;
  }

  async submitQuizAnswers(
    userAttemptId: string,
    answers: { quizQuestionId: string; answer: string }[],
  ) {
    // Fetch the attempt with quiz and config to check timing
    const attempt = await this.databaseService.userAttempt.findUnique({
      where: { id: userAttemptId },
      include: {
        quiz: {
          include: {
            quizConfig: true,
          },
        },
      },
    });

    if (!attempt) {
      throw new NotFoundException(
        `User attempt with id '${userAttemptId}' not found`,
      );
    }

    if (attempt.status === "COMPLETED") {
      const existingAnswers = await this.databaseService.userAnswer.findMany({
        where: { userAttemptId },
      });
      const completedScore = existingAnswers.filter((a) => a.correct).length;
      const totalQuestions = await this.databaseService.quizQuestion.count({
        where: { quizId: attempt.quizId },
      });

      return {
        alreadySubmitted: true,
        score: completedScore,
        totalQuestions,
        timeTaken: this.getTimeTakenSeconds(
          attempt.startedAt,
          attempt.submittedAt,
        ),
        results: [],
      };
    }

    if (attempt.status === "CANCELLED") {
      throw new BadRequestException(
        "Cannot submit answers for a cancelled quiz attempt",
      );
    }

    // Check if time limit has expired
    if (attempt.quiz.quizConfig) {
      const deadline = new Date(
        attempt.startedAt.getTime() +
          attempt.quiz.quizConfig.durationSec * 1000 +
          this.submissionGracePeriodMs,
      );
      const now = new Date();

      if (now > deadline) {
        // Time expired - mark as completed with current score (if any) and throw error
        const existingAnswers = await this.databaseService.userAnswer.findMany({
          where: { userAttemptId },
        });
        const expiredScore = existingAnswers.filter((a) => a.correct).length;
        const updatedAttempt = await this.databaseService.userAttempt.update({
          where: { id: userAttemptId },
          data: { status: "COMPLETED", score: expiredScore, submittedAt: now },
          include: {
            quiz: true,
          },
        });

        // Invalidate leaderboard cache and broadcast updates
        await this.invalidateLeaderboardCache(
          updatedAttempt.userId,
          updatedAttempt.quiz.moduleId,
          updatedAttempt.quiz.jlptLevel,
        );

        throw new NotFoundException(
          "Quiz time limit has expired. Your attempt has been automatically submitted.",
        );
      }
    }

    // Fetch ALL quiz questions for this quiz
    const quizId = attempt.quizId;
    const allQuizQuestions = await this.databaseService.quizQuestion.findMany({
      where: { quizId },
      include: { question: true },
    });

    // Create a map for quick lookup of submitted answers
    const answersMap = new Map(
      answers.map((a) => [a.quizQuestionId, a.answer]),
    );

    // Validate all questions and create answer records
    const userAnswersToSave = allQuizQuestions.map((qq) => {
      const userAnswer = answersMap.get(qq.id);
      const isCorrect = userAnswer === qq.question.correctAnswer;
      return {
        userAttemptId,
        quizQuestionId: qq.id,
        answer: userAnswer || null,
        correct: isCorrect,
      };
    });

    const score = userAnswersToSave.filter((a) => a.correct).length;
    const submittedAt = new Date();

    // Get total questions from quizConfig or actual quiz questions
    const totalQuestions = allQuizQuestions.length;
    const normalizedScore =
      totalQuestions > 0
        ? parseFloat(((score / totalQuestions) * 100).toFixed(2))
        : 0;

    const updatedAttempt = await this.databaseService.$transaction(
      async (tx) => {
        await tx.userAnswer.deleteMany({ where: { userAttemptId } });
        await tx.userAnswer.createMany({ data: userAnswersToSave });

        return tx.userAttempt.update({
          where: { id: userAttemptId },
          data: { score, normalizedScore, status: "COMPLETED", submittedAt },
          include: { quiz: true },
        });
      },
    );

    await this.invalidateLeaderboardCache(
      updatedAttempt.userId,
      updatedAttempt.quiz.moduleId,
      updatedAttempt.quiz.jlptLevel,
    );

    // Build detailed results with full question data for all questions
    const results = allQuizQuestions.map((qq) => {
      const userAnswer = answersMap.get(qq.id);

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
        userAnswer: userAnswer || null,
        correctAnswer: qq.question.correctAnswer,
        isCorrect: userAnswer === qq.question.correctAnswer,
      };
    });

    return {
      score,
      totalQuestions: results.length,
      timeTaken: this.getTimeTakenSeconds(attempt.startedAt, submittedAt),
      results,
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

  async getQuizHistoryDetail(userAttemptId: string) {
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
