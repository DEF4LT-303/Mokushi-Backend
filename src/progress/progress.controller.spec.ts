import { Test, TestingModule } from "@nestjs/testing";
import { JlptLevel } from "@prisma/client";
import { ProgressController } from "./progress.controller";
import { ProgressService } from "./progress.service";

describe("ProgressController", () => {
  let controller: ProgressController;
  let service: any;

  beforeEach(async () => {
    service = {
      parseLevel: jest.fn().mockReturnValue(JlptLevel.N5),
      parseOptionalLevel: jest.fn().mockReturnValue(undefined),
      parseYear: jest.fn().mockReturnValue(2026),
      parseCategory: jest.fn().mockReturnValue("GRAMMAR"),
      parseLimit: jest.fn().mockReturnValue(20),
      parseDays: jest.fn().mockReturnValue(undefined),
      getOverview: jest.fn().mockResolvedValue({}),
      getActivityGrid: jest.fn().mockResolvedValue({
        totalActivities: 10,
        activities: [],
      }),
      getCategoryProgress: jest.fn().mockResolvedValue({}),
      getAnalyticsOverview: jest.fn().mockResolvedValue({ readinessScore: 72 }),
      getAnalyticsTrends: jest.fn().mockResolvedValue({ scoreTrend: [], pacing: {} }),
      getAnalyticsRapidFire: jest.fn().mockResolvedValue({ summary: {} }),
      getAnalyticsLeaderboard: jest.fn().mockResolvedValue({ categories: [] }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProgressController],
      providers: [
        {
          provide: ProgressService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<ProgressController>(ProgressController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("getActivityGrid", () => {
    it("should call service.getActivityGrid with parsed year and optional level", async () => {
      const user = { id: "user-123" };
      service.parseYear.mockReturnValue(2026);
      service.parseOptionalLevel.mockReturnValue(JlptLevel.N5);

      const result = await controller.getActivityGrid(user, "2026", "N5");

      expect(service.parseYear).toHaveBeenCalledWith("2026");
      expect(service.parseOptionalLevel).toHaveBeenCalledWith("N5");
      expect(service.getActivityGrid).toHaveBeenCalledWith(
        "user-123",
        2026,
        JlptLevel.N5,
      );
      expect(result).toEqual({ totalActivities: 10, activities: [] });
    });
  });

  describe("analytics endpoints", () => {
    it("should delegate getAnalyticsOverview, Trends, RapidFire, and Leaderboard to service", async () => {
      const user = { id: "user-123" };

      await controller.getAnalyticsOverview(user, "N5");
      expect(service.getAnalyticsOverview).toHaveBeenCalledWith(
        "user-123",
        JlptLevel.N5,
      );

      await controller.getAnalyticsTrends(user, "N5", "20", "30");
      expect(service.getAnalyticsTrends).toHaveBeenCalledWith(
        "user-123",
        JlptLevel.N5,
        20,
        undefined,
      );

      await controller.getAnalyticsRapidFire(user, "N5");
      expect(service.getAnalyticsRapidFire).toHaveBeenCalledWith(
        "user-123",
        JlptLevel.N5,
      );

      await controller.getAnalyticsLeaderboard(user, "N5");
      expect(service.getAnalyticsLeaderboard).toHaveBeenCalledWith(
        "user-123",
        undefined,
      );
    });
  });
});
