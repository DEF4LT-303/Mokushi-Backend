import { Test, TestingModule } from "@nestjs/testing";
import { UserAttemptsService } from "./user-attempts.service";
import { DatabaseService } from "src/database/database.service";
import { LeaderboardService } from "src/leaderboard/leaderboard.service";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";

describe("UserAttemptsService", () => {
  let service: UserAttemptsService;
  let databaseService: any;
  let leaderboardService: any;

  beforeEach(async () => {
    databaseService = {
      userAttempt: {
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        delete: jest.fn(),
      },
      userAnswer: {
        createMany: jest.fn(),
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      quizQuestion: {
        count: jest.fn(),
        findMany: jest.fn(),
        groupBy: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation((val) => {
        if (typeof val === "function") {
          return val(databaseService);
        }
        return val;
      }),
    };

    leaderboardService = {
      onAttemptCompleted: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserAttemptsService,
        {
          provide: DatabaseService,
          useValue: databaseService,
        },
        {
          provide: LeaderboardService,
          useValue: leaderboardService,
        },
      ],
    }).compile();

    service = module.get<UserAttemptsService>(UserAttemptsService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("createAttempt", () => {
    it("should create a new attempt with score 0 and status ONGOING", async () => {
      const dto: any = { userId: "user-1", quizId: "quiz-1" };
      databaseService.userAttempt.create.mockResolvedValue({
        id: "att-1",
        ...dto,
        score: 0,
        status: "ONGOING",
      });

      const result = await service.createAttempt(dto);
      expect(result.score).toBe(0);
      expect(result.status).toBe("ONGOING");
    });
  });

  describe("submitQuizAnswers", () => {
    it("should throw NotFoundException if attempt is not found", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(null);
      await expect(
        service.submitQuizAnswers("invalid-att", "user-1", []),
      ).rejects.toThrow(NotFoundException);
    });

    const attempt = (overrides: Record<string, unknown> = {}) => ({
      id: "att-1",
      userId: "user-1",
      quizId: "quiz-1",
      status: "ONGOING",
      score: 0,
      startedAt: new Date(Date.now() - 60_000),
      submittedAt: null,
      quiz: {
        moduleId: "mod-1",
        jlptLevel: "N5",
        quizConfig: { durationSec: 600 },
      },
      ...overrides,
    });
    const quizQuestions = ["qq-1", "qq-2"].map((id) => ({
      id,
      question: { id: `q-${id}`, correctAnswer: "a" },
    }));
    const answers = [{ quizQuestionId: "qq-1", answer: "a" }];
    const expiredStart = () => new Date(Date.now() - 700_000);

    beforeEach(() => {
      databaseService.quizQuestion.findMany.mockResolvedValue(quizQuestions);
      databaseService.userAnswer.findMany.mockResolvedValue([]);
    });

    it("should reject a submit for another user's attempt", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(attempt());

      await expect(
        service.submitQuizAnswers("att-1", "user-2", answers),
      ).rejects.toThrow(ForbiddenException);
      expect(databaseService.userAttempt.updateMany).not.toHaveBeenCalled();
    });

    it("should score an in-time submit", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(attempt());

      const result = await service.submitQuizAnswers(
        "att-1",
        "user-1",
        answers,
      );

      expect(result).toMatchObject({ expired: false, score: 1 });
      expect(databaseService.userAttempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "att-1", status: "ONGOING" },
          data: expect.objectContaining({ score: 1, normalizedScore: 50 }),
        }),
      );
    });

    it("should score a late submit 0 but keep the answers", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(
        attempt({ startedAt: expiredStart() }),
      );

      const result = await service.submitQuizAnswers(
        "att-1",
        "user-1",
        answers,
      );

      expect(result).toMatchObject({ expired: true, score: 0 });
      expect(result.results[0]).toMatchObject({
        userAnswer: "a",
        isCorrect: true,
      });
      expect(databaseService.userAttempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ score: 0, normalizedScore: 0 }),
        }),
      );
      expect(databaseService.userAnswer.createMany).toHaveBeenCalled();
    });

    it("should not save twice when a concurrent submit wins", async () => {
      databaseService.userAttempt.findUnique
        .mockResolvedValueOnce(attempt())
        .mockResolvedValueOnce(
          attempt({
            status: "COMPLETED",
            score: 1,
            submittedAt: new Date(),
          }),
        );
      databaseService.userAttempt.updateMany.mockResolvedValue({ count: 0 });

      const result = await service.submitQuizAnswers(
        "att-1",
        "user-1",
        answers,
      );

      expect(result).toMatchObject({ alreadySubmitted: true, score: 1 });
      expect(databaseService.userAnswer.createMany).not.toHaveBeenCalled();
    });

    it("should reject a submit for an attempt cancelled within its time", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(
        attempt({ status: "CANCELLED" }),
      );

      await expect(
        service.submitQuizAnswers("att-1", "user-1", answers),
      ).rejects.toThrow(BadRequestException);
    });

    it("should close out a late submit to a cancelled attempt without answers", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(
        attempt({ status: "CANCELLED", startedAt: expiredStart() }),
      );
      databaseService.quizQuestion.count.mockResolvedValue(2);

      const result = await service.submitQuizAnswers(
        "att-1",
        "user-1",
        answers,
      );

      expect(result).toMatchObject({ expired: true, score: 0, results: [] });
      expect(databaseService.userAttempt.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("findResumableAttempt", () => {
    const stored = (ageMs: number) => ({
      id: "att-1",
      startedAt: new Date(Date.now() - ageMs),
      quiz: { quizConfig: { durationSec: 600 } },
    });

    it("should return an unexpired ongoing attempt", async () => {
      databaseService.userAttempt.findFirst.mockResolvedValue(stored(60_000));

      await expect(
        service.findResumableAttempt("user-1", "mod-1", "cfg-1"),
      ).resolves.toMatchObject({ id: "att-1" });
    });

    it("should not resume an attempt whose time has run out", async () => {
      databaseService.userAttempt.findFirst.mockResolvedValue(stored(601_000));

      await expect(
        service.findResumableAttempt("user-1", "mod-1", "cfg-1"),
      ).resolves.toBeNull();
    });

    it("should not query without a user id", async () => {
      await expect(
        service.findResumableAttempt(undefined as any, "mod-1", "cfg-1"),
      ).resolves.toBeNull();
      expect(databaseService.userAttempt.findFirst).not.toHaveBeenCalled();
    });
  });

  describe("cancelAbandonedAttempts", () => {
    it("should cancel only attempts well past their deadline", async () => {
      const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
      databaseService.userAttempt.findMany.mockResolvedValue([
        {
          id: "old",
          startedAt: hoursAgo(3),
          quiz: { quizConfig: { durationSec: 600 } },
        },
        {
          id: "long-quiz",
          startedAt: hoursAgo(2),
          quiz: { quizConfig: { durationSec: 5400 } },
        },
        { id: "untimed", startedAt: hoursAgo(2), quiz: { quizConfig: null } },
      ]);

      await expect(service.cancelAbandonedAttempts()).resolves.toBe(1);
      expect(databaseService.userAttempt.updateMany).toHaveBeenCalledTimes(1);
      expect(databaseService.userAttempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "old", status: "ONGOING" },
          data: expect.objectContaining({ status: "CANCELLED" }),
        }),
      );
    });
  });

  describe("cancelAttempt", () => {
    it("should throw NotFoundException if attempt is not found", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(null);
      await expect(
        service.cancelAttempt("invalid-att", "user-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("should throw ForbiddenException if user is not the owner of the attempt", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue({
        id: "att-1",
        userId: "user-2",
        status: "ONGOING",
      });
      await expect(service.cancelAttempt("att-1", "user-1")).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("should throw BadRequestException if attempt is already completed", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue({
        id: "att-1",
        userId: "user-1",
        status: "COMPLETED",
      });
      await expect(service.cancelAttempt("att-1", "user-1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("should throw BadRequestException if attempt is already cancelled", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue({
        id: "att-1",
        userId: "user-1",
        status: "CANCELLED",
      });
      await expect(service.cancelAttempt("att-1", "user-1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("should update attempt status to CANCELLED if all validations pass", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue({
        id: "att-1",
        userId: "user-1",
        status: "ONGOING",
      });
      const result = await service.cancelAttempt("att-1", "user-1");
      expect(databaseService.userAttempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "att-1", status: "ONGOING" },
          data: expect.objectContaining({ status: "CANCELLED" }),
        }),
      );
      expect(result).toEqual({
        success: true,
        message: "Quiz attempt cancelled successfully",
      });
    });
  });

  describe("getQuizHistory", () => {
    it("should query for COMPLETED and CANCELLED attempts by default and map cancelled quizzes correctly", async () => {
      const mockAttempts = [
        {
          id: "att-1",
          quizId: "quiz-1",
          status: "COMPLETED",
          score: 8,
          startedAt: new Date("2026-01-01T10:00:00Z"),
          submittedAt: new Date("2026-01-01T10:05:00Z"),
          quiz: {
            module: { categoryType: "GRAMMAR" },
          },
        },
        {
          id: "att-2",
          quizId: "quiz-1",
          status: "CANCELLED",
          score: 0,
          startedAt: new Date("2026-01-01T11:00:00Z"),
          submittedAt: new Date("2026-01-01T11:01:00Z"),
          quiz: {
            module: { categoryType: "GRAMMAR" },
          },
        },
      ];

      databaseService.userAttempt.count.mockResolvedValue(2);
      databaseService.userAttempt.findMany.mockResolvedValue(mockAttempts);
      databaseService.quizQuestion.groupBy.mockResolvedValue([
        { quizId: "quiz-1", _count: { _all: 10 } },
      ]);

      const result = await service.getQuizHistory("user-1");

      expect(databaseService.userAttempt.count).toHaveBeenCalledWith({
        where: {
          userId: "user-1",
          status: { in: ["COMPLETED", "CANCELLED"] },
        },
      });

      expect(result.total).toBe(2);
      expect(result.data).toHaveLength(2);
      expect(result.data[0]).toMatchObject({
        id: "att-1",
        status: "COMPLETED",
        performance: "EXCELLENT",
      });
      expect(result.data[1]).toMatchObject({
        id: "att-2",
        status: "CANCELLED",
        performance: "CANCELLED",
      });
    });

    it("should allow filtering by a specific status", async () => {
      databaseService.userAttempt.count.mockResolvedValue(0);
      databaseService.userAttempt.findMany.mockResolvedValue([]);
      databaseService.quizQuestion.groupBy.mockResolvedValue([]);

      await service.getQuizHistory(
        "user-1",
        10,
        0,
        undefined,
        "CANCELLED" as any,
      );

      expect(databaseService.userAttempt.count).toHaveBeenCalledWith({
        where: {
          userId: "user-1",
          status: "CANCELLED",
        },
      });
    });

    it("should filter by jlptLevel (case-insensitive) and return jlptLevel in items", async () => {
      const mockAttempts = [
        {
          id: "att-n4",
          quizId: "quiz-n4",
          status: "COMPLETED",
          score: 7,
          startedAt: new Date("2026-01-01T10:00:00Z"),
          submittedAt: new Date("2026-01-01T10:05:00Z"),
          quiz: {
            jlptLevel: "N4",
            module: { categoryType: "VOCABULARY" },
          },
        },
      ];

      databaseService.userAttempt.count.mockResolvedValue(1);
      databaseService.userAttempt.findMany.mockResolvedValue(mockAttempts);
      databaseService.quizQuestion.groupBy.mockResolvedValue([
        { quizId: "quiz-n4", _count: { _all: 10 } },
      ]);

      const result = await service.getQuizHistory(
        "user-1",
        10,
        0,
        undefined,
        undefined,
        "n4",
      );

      expect(databaseService.userAttempt.count).toHaveBeenCalledWith({
        where: {
          userId: "user-1",
          status: { in: ["COMPLETED", "CANCELLED"] },
          quiz: {
            jlptLevel: "N4",
          },
        },
      });
      expect(result.data[0]).toMatchObject({
        id: "att-n4",
        jlptLevel: "N4",
        category: "VOCABULARY",
      });
    });

    it("should combine jlptLevel and categoryType filters", async () => {
      databaseService.userAttempt.count.mockResolvedValue(0);
      databaseService.userAttempt.findMany.mockResolvedValue([]);
      databaseService.quizQuestion.groupBy.mockResolvedValue([]);

      await service.getQuizHistory("user-1", 10, 0, "grammar", undefined, "n5");

      expect(databaseService.userAttempt.count).toHaveBeenCalledWith({
        where: {
          userId: "user-1",
          status: { in: ["COMPLETED", "CANCELLED"] },
          quiz: {
            jlptLevel: "N5",
            module: {
              categoryType: "GRAMMAR",
            },
          },
        },
      });
    });

    it("should throw BadRequestException for an invalid jlptLevel", async () => {
      await expect(
        service.getQuizHistory("user-1", 10, 0, undefined, undefined, "N3"),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("getQuizHistoryDetail", () => {
    it("should throw NotFoundException if attempt is not found", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue(null);
      await expect(
        service.getQuizHistoryDetail("missing-att", "user-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("should throw NotFoundException if attempt is still ONGOING", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue({
        id: "att-ongoing",
        userId: "user-1",
        status: "ONGOING",
      });
      await expect(
        service.getQuizHistoryDetail("att-ongoing", "user-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("should not show another user's attempt", async () => {
      databaseService.userAttempt.findUnique.mockResolvedValue({
        id: "att-1",
        userId: "user-2",
        status: "COMPLETED",
      });
      await expect(
        service.getQuizHistoryDetail("att-1", "user-1"),
      ).rejects.toThrow(ForbiddenException);
    });

    it("should return detailed history for a CANCELLED attempt with status", async () => {
      const mockCancelledAttempt = {
        id: "att-cancelled",
        userId: "user-1",
        quizId: "quiz-1",
        status: "CANCELLED",
        score: 0,
        startedAt: new Date("2026-01-01T10:00:00Z"),
        submittedAt: new Date("2026-01-01T10:01:00Z"),
        quiz: {
          module: { id: "mod-1" },
          quizConfig: null,
        },
        userAnswers: [],
      };

      databaseService.userAttempt.findUnique.mockResolvedValue(
        mockCancelledAttempt,
      );
      databaseService.quizQuestion.count.mockResolvedValue(10);

      const result = await service.getQuizHistoryDetail(
        "att-cancelled",
        "user-1",
      );

      expect(result.success).toBe(true);
      expect(result.submission.status).toBe("CANCELLED");
      expect(result.submission.score).toBe(0);
      expect(result.submission.totalQuestions).toBe(10);
      expect(result.submission.results).toEqual([]);
    });
  });
});
