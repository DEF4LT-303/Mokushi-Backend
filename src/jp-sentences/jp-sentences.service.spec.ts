import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { JpDatabaseService } from "./jp-database.service";
import { JpSentencesService } from "./jp-sentences.service";

describe("JpSentencesService", () => {
  let service: JpSentencesService;
  let db: any;

  beforeEach(async () => {
    db = {
      prompts: {
        findMany: jest.fn(),
        count: jest.fn(),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      variations: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      $transaction: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JpSentencesService,
        {
          provide: JpDatabaseService,
          useValue: db,
        },
      ],
    }).compile();

    service = module.get<JpSentencesService>(JpSentencesService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("getAllPrompts", () => {
    it("formats created_at as ISO string and falls back to empty string when null", async () => {
      const date = new Date("2026-05-01T10:00:00.000Z");
      db.prompts.findMany.mockResolvedValue([
        { id: 2, english: "Hello", created_at: date, variations: [] },
        { id: 1, english: "Bye", created_at: null, variations: [] },
      ]);

      const result = await service.getAllPrompts();

      expect(result).toEqual([
        { id: 2, english: "Hello", created_at: date.toISOString(), variations: [] },
        { id: 1, english: "Bye", created_at: "", variations: [] },
      ]);
    });
  });

  describe("getPromptsPaginated", () => {
    it("paginates results without search filter and calculates hasMore", async () => {
      const date = new Date("2026-05-01T10:00:00.000Z");
      db.$transaction.mockResolvedValue([
        [{ id: 3, english: "Thanks", created_at: date, variations: [] }],
        5,
      ]);

      const result = await service.getPromptsPaginated({
        page: 1,
        limit: 1,
        search: "   ",
      });

      expect(db.prompts.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {},
          skip: 0,
          take: 1,
        }),
      );
      expect(result).toEqual({
        prompts: [
          { id: 3, english: "Thanks", created_at: date.toISOString(), variations: [] },
        ],
        total: 5,
        hasMore: true,
      });
    });

    it("applies trimmed search across english, japanese, romaji, and meaning", async () => {
      db.$transaction.mockResolvedValue([[], 0]);

      const result = await service.getPromptsPaginated({
        page: 2,
        limit: 10,
        search: " genki ",
      });

      expect(db.prompts.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 10,
          take: 10,
          where: {
            OR: [
              { english: { contains: "genki" } },
              {
                variations: {
                  some: {
                    OR: [
                      { japanese: { contains: "genki" } },
                      { romaji: { contains: "genki" } },
                      { meaning: { contains: "genki" } },
                    ],
                  },
                },
              },
            ],
          },
        }),
      );
      expect(result.hasMore).toBe(false);
    });
  });

  describe("bulkInsertPrompts", () => {
    it("inserts prompts and variations with skipDuplicates and handles empty variations", async () => {
      const tx = {
        prompts: {
          createMany: jest
            .fn()
            .mockResolvedValueOnce({ count: 1 })
            .mockResolvedValueOnce({ count: 0 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 10 }),
        },
        variations: {
          createMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
      };
      db.$transaction.mockImplementation((cb: any) => cb(tx));

      const result = await service.bulkInsertPrompts([
        {
          english: "  How are you? ",
          variations: [
            {
              level: "N5",
              style: "Polite",
              japanese: " お元気ですか？ ",
              romaji: "Ogenki desu ka?",
              meaning: "Polite greeting",
            },
            {
              japanese: "元気？",
            },
          ],
        },
        {
          english: "Already exists",
          variations: [],
        },
      ]);

      expect(tx.prompts.createMany).toHaveBeenNthCalledWith(1, {
        data: [{ english: "How are you?" }],
        skipDuplicates: true,
      });
      expect(tx.prompts.findUniqueOrThrow).toHaveBeenCalledTimes(1);
      expect(tx.variations.createMany).toHaveBeenCalledWith({
        data: [
          {
            prompt_id: 10,
            level: "N5",
            style: "Polite",
            japanese: "お元気ですか？",
            romaji: "Ogenki desu ka?",
            meaning: "Polite greeting",
            sort_order: 0,
          },
          {
            prompt_id: 10,
            level: "",
            style: "",
            japanese: "元気？",
            romaji: "",
            meaning: "",
            sort_order: 1,
          },
        ],
        skipDuplicates: true,
      });
      expect(result).toEqual({
        ok: true,
        insertedPrompts: 1,
        insertedVariations: 2,
      });
    });
  });

  describe("deletePrompt", () => {
    it("rejects non-positive, non-integer, or out-of-range IDs", async () => {
      await expect(service.deletePrompt(0)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.deletePrompt(-5)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.deletePrompt(1.5)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.deletePrompt(2147483648)).rejects.toThrow(
        BadRequestException,
      );
    });

    it("throws NotFoundException when prompt does not exist", async () => {
      db.prompts.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.deletePrompt(999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it("returns deleted confirmation when prompt exists", async () => {
      db.prompts.deleteMany.mockResolvedValue({ count: 1 });
      const result = await service.deletePrompt(7);

      expect(db.prompts.deleteMany).toHaveBeenCalledWith({ where: { id: 7 } });
      expect(result).toEqual({
        ok: true,
        message: "Prompt and its variations deleted successfully",
        deletedPromptId: 7,
      });
    });
  });

  describe("deleteVariation", () => {
    it("rejects invalid IDs", async () => {
      await expect(service.deleteVariation(0)).rejects.toThrow(
        BadRequestException,
      );
    });

    it("throws NotFoundException when variation does not exist", async () => {
      db.variations.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.deleteVariation(123)).rejects.toThrow(
        NotFoundException,
      );
    });

    it("returns deleted confirmation when variation exists", async () => {
      db.variations.deleteMany.mockResolvedValue({ count: 1 });
      const result = await service.deleteVariation(12);

      expect(db.variations.deleteMany).toHaveBeenCalledWith({
        where: { id: 12 },
      });
      expect(result).toEqual({
        ok: true,
        message: "Variation deleted successfully",
        deletedVariationId: 12,
      });
    });
  });
});
