import { Test, TestingModule } from "@nestjs/testing";
import { ModuleController } from "./module.controller";
import { ModuleService } from "./module.service";
import { DatabaseService } from "src/database/database.service";
import { UserAttemptsService } from "src/user-attempts/user-attempts.service";

describe("ModuleController", () => {
  let controller: ModuleController;
  let userAttemptsService: any;
  let moduleService: any;

  beforeEach(async () => {
    moduleService = {};
    userAttemptsService = {
      cancelAttempt: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ModuleController],
      providers: [
        {
          provide: ModuleService,
          useValue: moduleService,
        },
        {
          provide: DatabaseService,
          useValue: {},
        },
        {
          provide: UserAttemptsService,
          useValue: userAttemptsService,
        },
      ],
    }).compile();

    controller = module.get<ModuleController>(ModuleController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("getModuleQuiz", () => {
    it("should resume an attempt and report only the seconds left", async () => {
      userAttemptsService.findResumableAttempt = jest.fn().mockResolvedValue({
        id: "att-1",
        quizId: "quiz-1",
        startedAt: new Date(Date.now() - 100_000),
      });
      userAttemptsService.createAttempt = jest.fn();
      userAttemptsService.getDeadline = (start: Date, sec: number) =>
        new Date(start.getTime() + sec * 1000);
      moduleService.getQuizByModule = jest
        .fn()
        .mockResolvedValue({ quiz: { id: "quiz-1", durationSec: 600 } });

      const result = await controller.getModuleQuiz(
        "mod-1",
        { id: "user-1" },
        "cfg-1",
      );

      expect(moduleService.getQuizByModule).toHaveBeenCalledWith(
        "mod-1",
        "cfg-1",
        { id: "user-1" },
        "quiz-1",
      );
      expect(userAttemptsService.createAttempt).not.toHaveBeenCalled();
      expect(result).toMatchObject({ userAttemptId: "att-1", resumed: true });
      expect(result.durationSec).toBeGreaterThan(490);
      expect(result.durationSec).toBeLessThanOrEqual(500);
    });
  });

  describe("cancelQuiz", () => {
    it("should call userAttemptsService.cancelAttempt and return the result", async () => {
      const mockUser = { id: "user-1" };
      const dto = { userAttemptId: "att-1" };
      const expectedResult = {
        success: true,
        message: "Quiz attempt cancelled successfully",
      };

      userAttemptsService.cancelAttempt.mockResolvedValue(expectedResult);

      const result = await controller.cancelQuiz(mockUser, dto);

      expect(userAttemptsService.cancelAttempt).toHaveBeenCalledWith(
        "att-1",
        "user-1",
      );
      expect(result).toEqual(expectedResult);
    });
  });
});
