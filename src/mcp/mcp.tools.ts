import { HttpException } from "@nestjs/common";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Prisma } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { z } from "zod";
import { ApiKeyScope } from "src/api-keys/api-key-scopes";
import { DatabaseService } from "src/database/database.service";
import { CreateModuleDto } from "src/module/dto/create-module.dto";
import { CreateQuizConfigDto } from "src/module/dto/create-quiz-config.dto";
import { UpdateModuleDto } from "src/module/dto/update-module.dto";
import { ModuleService } from "src/module/module.service";
import { CreateQuestionDto } from "src/questions/dto/create-question.dto";
import { UpdateQuestionDto } from "src/questions/dto/update-question.dto";
import { QuestionsService } from "src/questions/questions.service";

export interface McpContext {
  user: { id: string; email: string };
  apiKey: { id: string; scopes: ApiKeyScope[] };
  ip?: string;
  modules: ModuleService;
  questions: QuestionsService;
  db: DatabaseService;
}

const MAX_BULK = 50;
const MAX_PAGE = 100;

const jlptLevel = z.enum(["N4", "N5"]);
const categoryType = z.enum(["GRAMMAR", "VOCABULARY", "LISTENING"]);
const questionType = z.enum(["GRAMMAR", "VOCABULARY", "KANJI"]);

const quizConfigInput = z.object({
  name: z.string().min(1),
  numQuestions: z.number().int().min(1),
  durationSec: z.number().int().min(1),
});

const questionFields = {
  content: z.string().min(1).describe("The question text"),
  options: z
    .array(z.string().min(1))
    .min(2)
    .describe("Answer options; correctAnswer must exactly match one of them"),
  correctAnswer: z.string().min(1),
  explanation: z.string().optional(),
  questionType,
  moduleId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "ID of the module (see list_modules); required if lessonId is omitted",
    ),
  lessonId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "ID of the lesson; if moduleId is omitted, resolves to the lesson's module",
    ),
};
const questionShape = z.object(questionFields);

const moduleFields = {
  slug: z.string().min(1).describe("Unique URL slug, e.g. n5-verbs-1"),
  name: z.string().min(1),
  description: z.string().min(1),
  learningObjectives: z.array(z.string()),
  instructions: z.array(z.string()),
  motivationalQuote: z.string(),
  jlptLevel,
  categoryType,
  isPremium: z.boolean().optional(),
  ruleId: z.string().optional().describe("Optional rule id (see list_rules)"),
};

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

const ok = (data: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

function describeError(err: unknown): string {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002")
      return "A record with that unique value (e.g. slug) already exists.";
    if (err.code === "P2003" || err.code === "P2025")
      return "A referenced record (e.g. moduleId or ruleId) does not exist.";
  }
  if (err instanceof HttpException) return err.message;
  return err instanceof Error ? err.message : "Unexpected error";
}

async function validateDto<T extends object>(
  cls: new () => T,
  input: unknown,
): Promise<T> {
  const instance = plainToInstance(cls, input);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length > 0) {
    throw new Error(
      errors.flatMap((e) => Object.values(e.constraints ?? {})).join("; "),
    );
  }
  return instance;
}

function assertAnswerInOptions(options: string[], correctAnswer: string) {
  if (!options.includes(correctAnswer)) {
    throw new Error("correctAnswer must exactly match one of the options");
  }
}

async function resolveModuleId(
  db: DatabaseService,
  moduleId?: string,
  lessonId?: string,
): Promise<string> {
  if (moduleId) return moduleId;
  if (lessonId) {
    const lesson = await db.lesson.findUnique({
      where: { id: lessonId },
      select: { moduleId: true },
    });
    if (!lesson) {
      throw new Error(`Lesson with id '${lessonId}' not found`);
    }
    return lesson.moduleId;
  }
  throw new Error("Either moduleId or lessonId must be provided");
}

export function registerTools(server: McpServer, ctx: McpContext) {
  /**
   * Wraps a tool body: enforces the key's scope, converts errors to tool errors,
   * and writes an audit log entry for successful mutations.
   */
  const tool = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    scope: ApiKeyScope,
    shape: S,
    run: (args: z.infer<z.ZodObject<S>>) => Promise<{
      result: unknown;
      audit?: { targetId?: string; details?: Prisma.InputJsonValue };
    }>,
  ) => {
    server.registerTool(name, { description, inputSchema: shape }, (async (
      args: z.infer<z.ZodObject<S>>,
    ) => {
      if (!ctx.apiKey.scopes.includes(scope)) {
        return fail(`This API key lacks the required scope: ${scope}`);
      }
      try {
        const { result, audit } = await run(args);
        if (audit) {
          await ctx.db.auditLog
            .create({
              data: {
                adminId: ctx.user.id,
                action: `mcp.${name}`,
                targetId: audit.targetId,
                details: {
                  apiKeyId: ctx.apiKey.id,
                  ...(audit.details as object),
                },
                ipAddress: ctx.ip,
              },
            })
            .catch(() => undefined);
        }
        return ok(result);
      } catch (err) {
        return fail(describeError(err));
      }
    }) as never);
  };

  // ---------------------------------------------------------------- read
  tool(
    "list_modules",
    "List modules (summary view). Filter by JLPT level or category.",
    "modules:read",
    {
      jlptLevel: jlptLevel.optional(),
      categoryType: categoryType.optional(),
      skip: z.number().int().min(0).optional(),
      take: z.number().int().min(1).max(MAX_PAGE).optional(),
    },
    async (a) => {
      const { count, data } = await ctx.modules.findMany({
        jlptLevel: a.jlptLevel,
        categoryType: a.categoryType,
        skip: a.skip,
        take: a.take ?? 25,
      });
      return {
        result: {
          count,
          modules: data.map((m) => ({
            id: m.id,
            slug: m.slug,
            name: m.name,
            jlptLevel: m.jlptLevel,
            categoryType: m.categoryType,
            isPremium: m.isPremium,
            lessonCount: m.lessons.length,
            quizConfigs: m.quizConfigs.map((q) => ({
              name: q.name,
              numQuestions: q.numQuestions,
              durationSec: q.durationSec,
            })),
          })),
        },
      };
    },
  );

  tool(
    "get_module",
    "Get one module in full, including lessons, grammar rules and quiz configs.",
    "modules:read",
    { id: z.string().uuid() },
    async (a) => ({ result: await ctx.modules.findOne(a.id) }),
  );

  tool(
    "list_rules",
    "List the rule sets a module can reference through ruleId.",
    "modules:read",
    {},
    async () => ({ result: await ctx.modules.fetchAllModuleRules() }),
  );

  tool(
    "list_questions",
    "List questions, optionally filtered by module, lesson or type.",
    "questions:read",
    {
      moduleId: z.string().uuid().optional(),
      lessonId: z
        .string()
        .uuid()
        .optional()
        .describe("Optional lesson ID; resolves to the lesson's module"),
      questionType: questionType.optional(),
      skip: z.number().int().min(0).optional(),
      take: z.number().int().min(1).max(MAX_PAGE).optional(),
    },
    async (a) => ({
      result: await ctx.questions.findMany({
        moduleId: a.moduleId,
        lessonId: a.lessonId,
        questionType: a.questionType,
        skip: a.skip,
        take: a.take ?? 25,
      }),
    }),
  );

  tool(
    "get_question",
    "Get one question by id.",
    "questions:read",
    { id: z.string().uuid() },
    async (a) => ({ result: await ctx.questions.findOne(a.id) }),
  );

  // -------------------------------------------------------------- create
  tool(
    "create_module",
    "Create a module. It goes live immediately. Optionally create quiz configs with it.",
    "modules:write",
    { ...moduleFields, quizConfigs: z.array(quizConfigInput).optional() },
    async (a) => {
      const dto = await validateDto(CreateModuleDto, a);
      const created = await ctx.modules.create(dto);
      return {
        result: { id: created.id, slug: created.slug, name: created.name },
        audit: { targetId: created.id, details: { slug: created.slug } },
      };
    },
  );

  tool(
    "create_question",
    "Create one multiple-choice question in a module or lesson. It goes live immediately.",
    "questions:write",
    questionFields,
    async (a) => {
      assertAnswerInOptions(a.options, a.correctAnswer);
      const moduleId = await resolveModuleId(ctx.db, a.moduleId, a.lessonId);
      const dto = await validateDto(CreateQuestionDto, { ...a, moduleId });
      const created = await ctx.questions.create(dto);
      return {
        result: { id: created.id },
        audit: {
          targetId: created.id,
          details: {
            moduleId,
            ...(a.lessonId ? { lessonId: a.lessonId } : {}),
          },
        },
      };
    },
  );

  tool(
    "create_questions_bulk",
    `Create up to ${MAX_BULK} questions at once. Each item is validated independently; the result lists which succeeded and which failed (with the reason).`,
    "questions:write",
    { questions: z.array(questionShape).min(1).max(MAX_BULK) },
    async (a) => {
      const created: { index: number; id: string }[] = [];
      const failed: { index: number; error: string }[] = [];

      for (const [index, q] of a.questions.entries()) {
        try {
          assertAnswerInOptions(q.options, q.correctAnswer);
          const moduleId = await resolveModuleId(
            ctx.db,
            q.moduleId,
            q.lessonId,
          );
          const dto = await validateDto(CreateQuestionDto, { ...q, moduleId });
          const row = await ctx.questions.create(dto);
          created.push({ index, id: row.id });
        } catch (err) {
          failed.push({ index, error: describeError(err) });
        }
      }

      return {
        result: {
          createdCount: created.length,
          failedCount: failed.length,
          created,
          failed,
        },
        audit: created.length
          ? {
              details: {
                createdIds: created.map((c) => c.id),
                failedCount: failed.length,
              },
            }
          : undefined,
      };
    },
  );

  // -------------------------------------------------------------- update
  tool(
    "update_module",
    "Update fields of a module. Only send the fields you want to change.",
    "modules:write",
    {
      id: z.string().uuid(),
      ...Object.fromEntries(
        Object.entries(moduleFields).map(([k, v]) => [k, v.optional()]),
      ),
      quizConfigs: z.array(quizConfigInput).optional(),
    } as {
      id: z.ZodString;
      quizConfigs?: z.ZodOptional<z.ZodArray<typeof quizConfigInput>>;
    } & {
      [K in keyof typeof moduleFields]: z.ZodOptional<(typeof moduleFields)[K]>;
    },
    async ({ id, ...changes }) => {
      const dto = await validateDto(UpdateModuleDto, changes);
      const updated = await ctx.modules.update(id, dto);
      return {
        result: { id: updated.id, slug: updated.slug, name: updated.name },
        audit: { targetId: id, details: { fields: Object.keys(changes) } },
      };
    },
  );

  tool(
    "create_quiz_config",
    "Create a quiz configuration for a module. It goes live immediately.",
    "modules:write",
    {
      moduleId: z
        .string()
        .uuid()
        .describe("ID of the module (see list_modules)"),
      name: z.string().min(1).describe("Name of the quiz configuration"),
      numQuestions: z.number().int().min(1).describe("Number of questions"),
      durationSec: z.number().int().min(1).describe("Duration in seconds"),
    },
    async (a) => {
      const dto = await validateDto(CreateQuizConfigDto, {
        name: a.name,
        numQuestions: a.numQuestions,
        durationSec: a.durationSec,
      });
      const created = await ctx.modules.createQuizConfig(a.moduleId, dto);
      return {
        result: {
          id: created.id,
          name: created.name,
          numQuestions: created.numQuestions,
          durationSec: created.durationSec,
          moduleId: created.moduleId,
        },
        audit: {
          targetId: created.id,
          details: { moduleId: a.moduleId, name: created.name },
        },
      };
    },
  );

  tool(
    "update_quiz_config",
    "Update fields of a quiz configuration.",
    "modules:write",
    {
      id: z.string().uuid().describe("ID of the quiz config to update"),
      name: z.string().min(1).optional(),
      numQuestions: z.number().int().min(1).optional(),
      durationSec: z.number().int().min(1).optional(),
    },
    async ({ id, ...changes }) => {
      const existing = await ctx.db.quizConfig.findUnique({ where: { id } });
      if (!existing) {
        throw new Error(`Quiz config with id '${id}' not found`);
      }
      const dto = await validateDto(CreateQuizConfigDto, {
        name: changes.name ?? existing.name,
        numQuestions: changes.numQuestions ?? existing.numQuestions,
        durationSec: changes.durationSec ?? existing.durationSec,
      });
      const updated = await ctx.modules.updateQuizConfig(id, dto);
      return {
        result: {
          id: updated.id,
          name: updated.name,
          numQuestions: updated.numQuestions,
          durationSec: updated.durationSec,
        },
        audit: { targetId: id, details: { fields: Object.keys(changes) } },
      };
    },
  );

  tool(
    "delete_quiz_config",
    "Delete a quiz configuration by ID.",
    "modules:write",
    {
      id: z.string().uuid().describe("ID of the quiz config to delete"),
    },
    async ({ id }) => {
      const deleted = await ctx.modules.deleteQuizConfig(id);
      return {
        result: { id: deleted.id, name: deleted.name },
        audit: { targetId: id, details: { name: deleted.name } },
      };
    },
  );

  tool(
    "update_question",
    "Update fields of a question. Only send the fields you want to change.",
    "questions:write",
    {
      id: z.string().uuid(),
      content: questionFields.content.optional(),
      options: questionFields.options.optional(),
      correctAnswer: questionFields.correctAnswer.optional(),
      explanation: questionFields.explanation,
      questionType: questionType.optional(),
      moduleId: questionFields.moduleId,
      lessonId: questionFields.lessonId,
    },
    async ({ id, ...changes }) => {
      if (changes.options || changes.correctAnswer) {
        const existing = await ctx.questions.findOne(id);
        const options =
          changes.options ?? (existing.options as string[] | null) ?? [];
        assertAnswerInOptions(
          options,
          changes.correctAnswer ?? existing.correctAnswer,
        );
      }
      let moduleId = changes.moduleId;
      if (!moduleId && changes.lessonId) {
        moduleId = await resolveModuleId(ctx.db, undefined, changes.lessonId);
      }
      const dto = await validateDto(UpdateQuestionDto, {
        ...changes,
        ...(moduleId ? { moduleId } : {}),
      });
      const updated = await ctx.questions.update(id, dto);
      return {
        result: { id: updated.id },
        audit: { targetId: id, details: { fields: Object.keys(changes) } },
      };
    },
  );

  // -------------------------------------------------------------- delete
  tool(
    "delete_module",
    "Delete a module by ID (cascades to its quiz configs and questions).",
    "modules:write",
    {
      id: z.string().uuid().describe("ID of the module to delete"),
    },
    async ({ id }) => {
      const deleted = await ctx.modules.remove(id);
      return {
        result: { id: deleted.id, slug: deleted.slug, name: deleted.name },
        audit: { targetId: id, details: { slug: deleted.slug } },
      };
    },
  );

  tool(
    "delete_question",
    "Delete a question by ID.",
    "questions:write",
    {
      id: z.string().uuid().describe("ID of the question to delete"),
    },
    async ({ id }) => {
      const deleted = await ctx.questions.remove(id);
      return {
        result: { id: deleted.id },
        audit: { targetId: id },
      };
    },
  );
}
