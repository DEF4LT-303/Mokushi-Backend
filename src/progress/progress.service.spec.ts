import { BadRequestException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { CategoryType, JlptLevel } from "@prisma/client";
import { DatabaseService } from "src/database/database.service";
import {
  buildPacingAnalytics,
  calculateDynamicLevel,
  calculateStreaks,
  classifyPaceStatus,
  ProgressService,
} from "./progress.service";

describe("ProgressService", () => {
  let service: ProgressService;
  let db: any;

  beforeEach(async () => {
    db = {
      module: {
        findMany: jest.fn(),
      },
      userAttempt: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      userAnswer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      rapidFireLesson: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      rapidFireOverallStat: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      rapidFireLessonStat: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      hardWord: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProgressService,
        {
          provide: DatabaseService,
          useValue: db,
        },
      ],
    }).compile();

    service = module.get<ProgressService>(ProgressService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("calculateDynamicLevel", () => {
    it("should return 0 when count or maxCount is 0", () => {
      expect(calculateDynamicLevel(0, 10)).toBe(0);
      expect(calculateDynamicLevel(5, 0)).toBe(0);
      expect(calculateDynamicLevel(-1, 10)).toBe(0);
    });

    it("should calculate correct quartiles when maxCount = 4", () => {
      expect(calculateDynamicLevel(1, 4)).toBe(1);
      expect(calculateDynamicLevel(2, 4)).toBe(2);
      expect(calculateDynamicLevel(3, 4)).toBe(3);
      expect(calculateDynamicLevel(4, 4)).toBe(4);
    });

    it("should calculate correct quartiles when maxCount = 20", () => {
      // step = Math.ceil(20 / 4) = 5
      expect(calculateDynamicLevel(1, 20)).toBe(1);
      expect(calculateDynamicLevel(5, 20)).toBe(1);
      expect(calculateDynamicLevel(6, 20)).toBe(2);
      expect(calculateDynamicLevel(10, 20)).toBe(2);
      expect(calculateDynamicLevel(11, 20)).toBe(3);
      expect(calculateDynamicLevel(15, 20)).toBe(3);
      expect(calculateDynamicLevel(16, 20)).toBe(4);
      expect(calculateDynamicLevel(20, 20)).toBe(4);
    });

    it("should calculate correct quartiles for uneven maxCount = 10", () => {
      // step = Math.ceil(10 / 4) = 3
      expect(calculateDynamicLevel(1, 10)).toBe(1);
      expect(calculateDynamicLevel(3, 10)).toBe(1);
      expect(calculateDynamicLevel(4, 10)).toBe(2);
      expect(calculateDynamicLevel(6, 10)).toBe(2);
      expect(calculateDynamicLevel(7, 10)).toBe(3);
      expect(calculateDynamicLevel(9, 10)).toBe(3);
      expect(calculateDynamicLevel(10, 10)).toBe(4);
    });
  });

  describe("calculateStreaks", () => {
    const ref = new Date("2026-06-15T12:00:00.000Z");
    const todayKey = Math.floor(ref.getTime() / (24 * 60 * 60 * 1000));

    it("should return 0 for empty active days", () => {
      expect(calculateStreaks(new Set(), ref)).toEqual({
        currentStreak: 0,
        longestStreak: 0,
      });
    });

    it("should calculate current streak ending today", () => {
      const active = new Set([todayKey, todayKey - 1, todayKey - 2]);
      expect(calculateStreaks(active, ref)).toEqual({
        currentStreak: 3,
        longestStreak: 3,
      });
    });

    it("should maintain current streak if active yesterday but not yet today", () => {
      const active = new Set([todayKey - 1, todayKey - 2]);
      expect(calculateStreaks(active, ref)).toEqual({
        currentStreak: 2,
        longestStreak: 2,
      });
    });

    it("should reset current streak to 0 if last active was 2 days ago", () => {
      const active = new Set([todayKey - 2, todayKey - 3]);
      expect(calculateStreaks(active, ref)).toEqual({
        currentStreak: 0,
        longestStreak: 2,
      });
    });

    it("should track longest streak across multiple runs", () => {
      const active = new Set([
        todayKey - 10,
        todayKey - 9,
        todayKey - 8,
        todayKey - 7, // run of 4
        todayKey - 2,
        todayKey - 1,
        todayKey, // run of 3 (current)
      ]);
      expect(calculateStreaks(active, ref)).toEqual({
        currentStreak: 3,
        longestStreak: 4,
      });
    });
  });

  describe("getOverview", () => {
    it("should count rapid-fire activity towards current streak in overview", async () => {
      db.module.findMany.mockResolvedValue([]);
      db.userAttempt.findMany.mockResolvedValue([]);

      const today = new Date();
      db.rapidFireLessonStat.findMany.mockResolvedValue([
        { lastPracticed: today },
      ]);

      const overview = await service.getOverview("user-1", JlptLevel.N5);

      expect(overview.activity.currentStreak).toBe(1);
      expect(overview.activity.activeToday).toBe(true);
      expect(overview.activity.lastActivityAt).toEqual(today);
    });
  });

  describe("parseOptionalLevel", () => {
    it("should return undefined if raw is empty or undefined", () => {
      expect(service.parseOptionalLevel(undefined)).toBeUndefined();
      expect(service.parseOptionalLevel("")).toBeUndefined();
    });

    it("should parse valid JLPT levels regardless of case", () => {
      expect(service.parseOptionalLevel("n5")).toBe(JlptLevel.N5);
      expect(service.parseOptionalLevel("N4")).toBe(JlptLevel.N4);
    });

    it("should throw BadRequestException on invalid level", () => {
      expect(() => service.parseOptionalLevel("N1")).toThrow(
        BadRequestException,
      );
    });
  });

  describe("parseYear", () => {
    it("should return undefined if raw is empty or undefined", () => {
      expect(service.parseYear(undefined)).toBeUndefined();
      expect(service.parseYear("")).toBeUndefined();
    });

    it("should parse valid year string", () => {
      expect(service.parseYear("2026")).toBe(2026);
    });

    it("should throw BadRequestException for invalid or out of range years", () => {
      expect(() => service.parseYear("abcd")).toThrow(BadRequestException);
      expect(() => service.parseYear("1990")).toThrow(BadRequestException);
      expect(() => service.parseYear("2150")).toThrow(BadRequestException);
    });
  });

  describe("getActivityGrid", () => {
    it("should generate a complete calendar year grid with default zeros", async () => {
      const result = await service.getActivityGrid("user-1", 2026);

      expect(result.startDate).toBe("2026-01-01");
      expect(result.endDate).toBe("2026-12-31");
      expect(result.activities).toHaveLength(365);
      expect(result.totalActivities).toBe(0);
      expect(result.totalQuizzes).toBe(0);
      expect(result.totalRapidFire).toBe(0);
      expect(result.totalHardWords).toBe(0);
      expect(result.activeDays).toBe(0);

      const firstDay = result.activities[0];
      expect(firstDay.date).toBe("2026-01-01");
      expect(firstDay.count).toBe(0);
      expect(firstDay.level).toBe(0);
      expect(firstDay.hardWordsCount).toBe(0);
      expect(firstDay.details).toEqual({
        quizzes: 0,
        rapidFire: 0,
        hardWords: 0,
      });
    });

    it("should correctly aggregate quizzes, rapid-fire, and hard words across dates", async () => {
      db.userAttempt.findMany.mockResolvedValue([
        { submittedAt: new Date("2026-03-10T10:00:00.000Z") },
        { submittedAt: new Date("2026-03-10T14:30:00.000Z") },
        { submittedAt: new Date("2026-03-11T09:00:00.000Z") },
      ]);

      db.rapidFireLessonStat.findMany.mockResolvedValue([
        { lastPracticed: new Date("2026-03-10T12:00:00.000Z") },
        { lastPracticed: new Date("2026-03-12T16:00:00.000Z") },
      ]);

      db.hardWord.findMany.mockResolvedValue([
        { createdAt: new Date("2026-03-10T12:05:00.000Z") },
        { createdAt: new Date("2026-03-10T12:06:00.000Z") },
        { createdAt: new Date("2026-03-15T08:00:00.000Z") },
      ]);

      const result = await service.getActivityGrid("user-1", 2026);

      expect(result.totalQuizzes).toBe(3);
      expect(result.totalRapidFire).toBe(2);
      expect(result.totalActivities).toBe(5);
      expect(result.totalHardWords).toBe(3);
      expect(result.activeDays).toBe(3); // 2026-03-10, 2026-03-11, 2026-03-12

      // Check March 10: 2 quizzes + 1 rapidFire = count 3. 2 hardWords.
      const march10 = result.activities.find((a) => a.date === "2026-03-10");
      expect(march10).toBeDefined();
      expect(march10?.count).toBe(3);
      expect(march10?.hardWordsCount).toBe(2);
      expect(march10?.details).toEqual({
        quizzes: 2,
        rapidFire: 1,
        hardWords: 2,
      });

      // March 10 is max count (3), so level should be 3 (step = Math.ceil(3/4) = 1)
      expect(march10?.level).toBe(3);

      // Check March 11: 1 quiz + 0 rapidFire = count 1. 0 hardWords.
      const march11 = result.activities.find((a) => a.date === "2026-03-11");
      expect(march11?.count).toBe(1);
      expect(march11?.hardWordsCount).toBe(0);
      expect(march11?.details).toEqual({
        quizzes: 1,
        rapidFire: 0,
        hardWords: 0,
      });

      // Check March 12: 0 quizzes + 1 rapidFire = count 1
      const march12 = result.activities.find((a) => a.date === "2026-03-12");
      expect(march12?.count).toBe(1);

      // Longest streak: 3 days (March 10, 11, 12)
      expect(result.longestStreak).toBe(3);
    });

    it("should filter queries by jlptLevel when provided", async () => {
      await service.getActivityGrid("user-1", 2026, JlptLevel.N5);

      expect(db.userAttempt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: "user-1",
            quiz: { jlptLevel: JlptLevel.N5 },
          }),
        }),
      );

      expect(db.rapidFireLessonStat.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: "user-1",
            rapidFireLesson: { jlptLevel: JlptLevel.N5 },
          }),
        }),
      );

      expect(db.hardWord.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: "user-1",
            rapidFireWord: { rapidFireLesson: { jlptLevel: JlptLevel.N5 } },
          }),
        }),
      );
    });
  });

  describe("classifyPaceStatus", () => {
    it("should classify pacing thresholds accurately", () => {
      expect(classifyPaceStatus(null)).toBe("NO_DATA");
      expect(classifyPaceStatus(20)).toBe("RUSHING");
      expect(classifyPaceStatus(55)).toBe("BALANCED");
      expect(classifyPaceStatus(92)).toBe("THOROUGH");
    });
  });

  describe("buildPacingAnalytics (dynamic quiz configs)", () => {
    it("should normalize pacing across quizzes with different question counts and time limits", () => {
      const start1 = new Date("2026-04-01T10:00:00.000Z");
      const end1 = new Date("2026-04-01T10:02:30.000Z"); // 150s for 10 questions (15s/q), limit 300s (50%)

      const start2 = new Date("2026-04-02T10:00:00.000Z");
      const end2 = new Date("2026-04-02T10:06:00.000Z"); // 360s for 20 questions (18s/q), limit 400s (90%)

      const start3 = new Date("2026-04-03T10:00:00.000Z");
      const end3 = new Date("2026-04-03T10:01:00.000Z"); // 60s for 5 questions (12s/q), untimed (null)

      const result = buildPacingAnalytics([
        {
          attemptId: "a1",
          date: end1.toISOString(),
          quizTitle: "Grammar 10Q",
          categoryType: CategoryType.GRAMMAR,
          numQuestions: 10,
          startedAt: start1,
          submittedAt: end1,
          durationSec: 300,
          normalizedScore: 80,
        },
        {
          attemptId: "a2",
          date: end2.toISOString(),
          quizTitle: "Vocab 20Q",
          categoryType: CategoryType.VOCABULARY,
          numQuestions: 20,
          startedAt: start2,
          submittedAt: end2,
          durationSec: 400,
          normalizedScore: 90,
        },
        {
          attemptId: "a3",
          date: end3.toISOString(),
          quizTitle: "Untimed 5Q",
          categoryType: CategoryType.GRAMMAR,
          numQuestions: 5,
          startedAt: start3,
          submittedAt: end3,
          durationSec: null,
          normalizedScore: 70,
        },
      ]);

      expect(result.summary.measuredAttempts).toBe(3);
      // avgSecPerQuestion = (15 + 18 + 12) / 3 = 15
      expect(result.summary.avgSecPerQuestion).toBe(15);
      // avgAllottedSecPerQuestion = (30 + 20) / 2 = 25
      expect(result.summary.avgAllottedSecPerQuestion).toBe(25);
      // avgTimeUtilizationPercent = (50 + 90) / 2 = 70
      expect(result.summary.avgTimeUtilizationPercent).toBe(70);
      expect(result.summary.fastestSecPerQuestion).toBe(12);
      expect(result.summary.slowestSecPerQuestion).toBe(18);
      expect(result.summary.paceStatus).toBe("BALANCED");

      // Utilization histogram: 50% -> bucket 50-75% (index 2), 90% -> bucket 75-100% (index 3)
      expect(result.utilizationHistogram[2].count).toBe(1);
      expect(result.utilizationHistogram[2].avgScore).toBe(80);
      expect(result.utilizationHistogram[3].count).toBe(1);
      expect(result.utilizationHistogram[3].avgScore).toBe(90);

      // Sec/Q histogram: all 3 attempts (15s, 18s, 12s) fall in 10-20s (index 1)
      expect(result.secPerQuestionHistogram[1].count).toBe(3);
      expect(result.secPerQuestionHistogram[1].avgScore).toBe(80);

      // Untimed attempt has null durationSec and timeUtilizationPercent but valid secPerQuestion
      expect(result.recentPacing[2].durationSec).toBeNull();
      expect(result.recentPacing[2].timeUtilizationPercent).toBeNull();
      expect(result.recentPacing[2].secPerQuestion).toBe(12);
    });
  });

  describe("parseLimit", () => {
    it("should parse valid limits and reject out-of-range values", () => {
      expect(service.parseLimit(undefined)).toBe(20);
      expect(service.parseLimit("15")).toBe(15);
      expect(() => service.parseLimit("2")).toThrow(BadRequestException);
      expect(() => service.parseLimit("100")).toThrow(BadRequestException);
    });
  });
});
