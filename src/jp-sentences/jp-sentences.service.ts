import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/jp-sentences-client";

import { JpDatabaseService } from "./jp-database.service";
import { PaginationDto } from "./dto/pagination.dto";
import { PromptDto } from "./dto/bulk-insert.dto";

@Injectable()
export class JpSentencesService {
  constructor(private readonly db: JpDatabaseService) {}

  private readonly promptSelect = {
    id: true,
    english: true,
    created_at: true,

    variations: {
      orderBy: [
        { sort_order: "asc" },
        { id: "asc" },
      ],

      select: {
        id: true,
        level: true,
        style: true,
        japanese: true,
        romaji: true,
        meaning: true,
      },
    },
  } satisfies Prisma.promptsSelect;

  private validateId(id: number) {
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
      throw new BadRequestException("ID must be a valid positive integer");
    }
  }

  async deletePrompt(id: number) {
    this.validateId(id);
    // The foreign key cascades this deletion to the prompt's variations.
    const result = await this.db.prompts.deleteMany({ where: { id } });
    if (result.count === 0) {
      throw new NotFoundException(`Prompt with ID ${id} not found`);
    }

    return {
      ok: true,
      message: "Prompt and its variations deleted successfully",
      deletedPromptId: id,
    };
  }

  async deleteVariation(id: number) {
    this.validateId(id);
    const result = await this.db.variations.deleteMany({ where: { id } });
    if (result.count === 0) {
      throw new NotFoundException(`Variation with ID ${id} not found`);
    }

    return {
      ok: true,
      message: "Variation deleted successfully",
      deletedVariationId: id,
    };
  }

  async getAllPrompts() {
    const prompts = await this.db.prompts.findMany({
      orderBy: {
        id: "desc",
      },
      select: this.promptSelect,
    });

    return prompts.map((prompt) => ({
      ...prompt,
      created_at: prompt.created_at?.toISOString() ?? "",
    }));
  }

  async getPromptsPaginated(query: PaginationDto) {
    const { page, limit } = query;
    const search = query.search.trim();

    const skip = (page - 1) * limit;

    const where: Prisma.promptsWhereInput = search
      ? {
          OR: [
            {
              english: {
                contains: search,
              },
            },
            {
              variations: {
                some: {
                  OR: [
                    { japanese: { contains: search } },
                    { romaji: { contains: search } },
                    { meaning: { contains: search } },
                  ],
                },
              },
            },
          ],
        }
      : {};

    const [prompts, total] = await this.db.$transaction([
      this.db.prompts.findMany({
        where,
        skip,
        take: limit,
        orderBy: {
          id: "desc",
        },
        select: this.promptSelect,
      }),

      this.db.prompts.count({
        where,
      }),
    ]);

    return {
      prompts: prompts.map((prompt) => ({
        ...prompt,
        created_at: prompt.created_at?.toISOString() ?? "",
      })),
      total,
      hasMore: skip + prompts.length < total,
    };
  }

  async bulkInsertPrompts(prompts: PromptDto[]) {
    return this.db.$transaction(
      async (tx) => {
        let insertedPrompts = 0;
        let insertedVariations = 0;

        for (const item of prompts) {
          const english = item.english.trim();
          const created = await tx.prompts.createMany({
            data: [{ english }],
            skipDuplicates: true,
          });
          insertedPrompts += created.count;

          if (!item.variations.length) continue;

          // Resolve the ID for both new and previously imported prompts.
          const prompt = await tx.prompts.findUniqueOrThrow({
            where: { english },
            select: { id: true },
          });

          const variations = await tx.variations.createMany({
            data: item.variations.map((variation, index) => ({
              prompt_id: prompt.id,
              level: variation.level ?? "",
              style: variation.style ?? "",
              japanese: variation.japanese.trim(),
              romaji: variation.romaji ?? "",
              meaning: variation.meaning ?? "",
              sort_order: index,
            })),
            skipDuplicates: true,
          });
          insertedVariations += variations.count;
        }

        return { ok: true, insertedPrompts, insertedVariations };
      },
      { maxWait: 5000, timeout: 30000 },
    );
  }
}
