import { Test, TestingModule } from "@nestjs/testing";
import { JpSentencesController } from "./jp-sentences.controller";
import { JpSentencesService } from "./jp-sentences.service";

describe("JpSentencesController", () => {
  let controller: JpSentencesController;
  let service: any;

  beforeEach(async () => {
    service = {
      getAllPrompts: jest.fn().mockResolvedValue([]),
      getPromptsPaginated: jest
        .fn()
        .mockResolvedValue({ prompts: [], total: 0, hasMore: false }),
      bulkInsertPrompts: jest
        .fn()
        .mockResolvedValue({
          ok: true,
          insertedPrompts: 1,
          insertedVariations: 2,
        }),
      deletePrompt: jest
        .fn()
        .mockResolvedValue({ ok: true, deletedPromptId: 1 }),
      deleteVariation: jest
        .fn()
        .mockResolvedValue({ ok: true, deletedVariationId: 2 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [JpSentencesController],
      providers: [
        {
          provide: JpSentencesService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<JpSentencesController>(JpSentencesController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  it("delegates all endpoints to JpSentencesService", async () => {
    await controller.getAllPrompts();
    expect(service.getAllPrompts).toHaveBeenCalled();

    const query = { page: 1, limit: 10, search: "hello" };
    await controller.getPromptsPaginated(query);
    expect(service.getPromptsPaginated).toHaveBeenCalledWith(query);

    const prompts = [{ english: "Hi", variations: [] }];
    await controller.bulkInsertPrompts({ prompts });
    expect(service.bulkInsertPrompts).toHaveBeenCalledWith(prompts);

    await controller.deletePrompt(1);
    expect(service.deletePrompt).toHaveBeenCalledWith(1);

    await controller.deleteVariation(2);
    expect(service.deleteVariation).toHaveBeenCalledWith(2);
  });
});
