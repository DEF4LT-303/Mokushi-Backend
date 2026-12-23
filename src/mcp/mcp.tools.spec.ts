import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ApiKeyScope } from "src/api-keys/api-key-scopes";
import { registerTools } from "./mcp.tools";

const MODULE_ID = "11111111-1111-4111-8111-111111111111";
const LESSON_ID = "22222222-2222-4222-8222-222222222222";
const QUIZ_CONFIG_ID = "33333333-3333-4333-8333-333333333333";
const QUESTION_ID = "44444444-4444-4444-8444-444444444444";

async function connect(scopes: ApiKeyScope[]) {
  const questions = {
    create: jest.fn().mockResolvedValue({ id: QUESTION_ID }),
    findOne: jest.fn(),
    update: jest.fn(),
    remove: jest.fn().mockResolvedValue({ id: QUESTION_ID }),
    findMany: jest.fn().mockResolvedValue({ count: 0, data: [] }),
  };
  const modules = {
    createQuizConfig: jest.fn().mockResolvedValue({
      id: QUIZ_CONFIG_ID,
      name: "10 Questions",
      numQuestions: 10,
      durationSec: 300,
      moduleId: MODULE_ID,
    }),
    updateQuizConfig: jest.fn().mockResolvedValue({
      id: QUIZ_CONFIG_ID,
      name: "20 Questions",
      numQuestions: 20,
      durationSec: 600,
      moduleId: MODULE_ID,
    }),
    deleteQuizConfig: jest
      .fn()
      .mockResolvedValue({ id: QUIZ_CONFIG_ID, name: "10 Questions" }),
    remove: jest
      .fn()
      .mockResolvedValue({ id: MODULE_ID, slug: "test-module", name: "Test" }),
  };
  const db = {
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    quizConfig: {
      findUnique: jest.fn().mockResolvedValue({
        id: QUIZ_CONFIG_ID,
        name: "10 Questions",
        numQuestions: 10,
        durationSec: 300,
      }),
    },
    lesson: {
      findUnique: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: string } }) => {
          if (where.id === LESSON_ID) {
            return Promise.resolve({ id: LESSON_ID, moduleId: MODULE_ID });
          }
          return Promise.resolve(null);
        }),
    },
  };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, {
    user: { id: "admin1", email: "a@b.c" },
    apiKey: { id: "key1", scopes },
    modules: modules as never,
    questions: questions as never,
    db: db as never,
  });
  const client = new Client({ name: "c", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return { client, questions, modules, db };
}

const text = (r: any) => r.content[0].text as string;

const goodQuestion = {
  content: "「たべる」の意味は？",
  options: ["to eat", "to drink", "to go", "to see"],
  correctAnswer: "to eat",
  questionType: "VOCABULARY",
  moduleId: MODULE_ID,
};

describe("MCP tools", () => {
  it("lists all v1 tools", async () => {
    const { client } = await connect([]);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "create_module",
        "create_question",
        "create_questions_bulk",
        "create_quiz_config",
        "delete_module",
        "delete_question",
        "delete_quiz_config",
        "get_module",
        "get_question",
        "list_modules",
        "list_questions",
        "list_rules",
        "update_module",
        "update_question",
        "update_quiz_config",
      ].sort(),
    );
  });

  it("creates a question and writes an audit log", async () => {
    const { client, questions, db } = await connect(["questions:write"]);
    const res = await client.callTool({
      name: "create_question",
      arguments: goodQuestion,
    });
    expect(res.isError).toBeFalsy();
    expect(questions.create).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      adminId: "admin1",
      action: "mcp.create_question",
      targetId: QUESTION_ID,
    });
  });

  it("enforces scopes", async () => {
    const { client, questions } = await connect(["questions:read"]);
    const res = await client.callTool({
      name: "create_question",
      arguments: goodQuestion,
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("questions:write");
    expect(questions.create).not.toHaveBeenCalled();
  });

  it("rejects a correctAnswer that is not one of the options", async () => {
    const { client, questions } = await connect(["questions:write"]);
    const res = await client.callTool({
      name: "create_question",
      arguments: { ...goodQuestion, correctAnswer: "to run" },
    });
    expect(res.isError).toBe(true);
    expect(questions.create).not.toHaveBeenCalled();
  });

  it("bulk create reports per-item failures", async () => {
    const { client, questions } = await connect(["questions:write"]);
    const res = await client.callTool({
      name: "create_questions_bulk",
      arguments: {
        questions: [goodQuestion, { ...goodQuestion, correctAnswer: "nope" }],
      },
    });
    const body = JSON.parse(text(res));
    expect(body.createdCount).toBe(1);
    expect(body.failedCount).toBe(1);
    expect(body.failed[0].index).toBe(1);
    expect(questions.create).toHaveBeenCalledTimes(1);
  });

  it("creates a question given a lessonId by resolving its moduleId", async () => {
    const { client, questions, db } = await connect(["questions:write"]);
    const { moduleId: _, ...questionWithLesson } = {
      ...goodQuestion,
      lessonId: LESSON_ID,
    };
    const res = await client.callTool({
      name: "create_question",
      arguments: questionWithLesson,
    });
    expect(res.isError).toBeFalsy();
    expect(db.lesson.findUnique).toHaveBeenCalledWith({
      where: { id: LESSON_ID },
      select: { moduleId: true },
    });
    expect(questions.create).toHaveBeenCalledTimes(1);
    expect(questions.create).toHaveBeenCalledWith(
      expect.objectContaining({ moduleId: MODULE_ID }),
    );
  });

  it("fails to create question if neither moduleId nor lessonId is provided", async () => {
    const { client, questions } = await connect(["questions:write"]);
    const { moduleId: _, ...invalidQuestion } = goodQuestion;
    const res = await client.callTool({
      name: "create_question",
      arguments: invalidQuestion,
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("Either moduleId or lessonId must be provided");
    expect(questions.create).not.toHaveBeenCalled();
  });

  it("lists questions filtered by lessonId", async () => {
    const { client, questions } = await connect(["questions:read"]);
    const res = await client.callTool({
      name: "list_questions",
      arguments: { lessonId: LESSON_ID },
    });
    expect(res.isError).toBeFalsy();
    expect(questions.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ lessonId: LESSON_ID }),
    );
  });

  it("creates a quiz config and writes an audit log", async () => {
    const { client, modules, db } = await connect(["modules:write"]);
    const res = await client.callTool({
      name: "create_quiz_config",
      arguments: {
        moduleId: MODULE_ID,
        name: "10 Questions",
        numQuestions: 10,
        durationSec: 300,
      },
    });
    expect(res.isError).toBeFalsy();
    expect(modules.createQuizConfig).toHaveBeenCalledWith(
      MODULE_ID,
      expect.objectContaining({
        name: "10 Questions",
        numQuestions: 10,
        durationSec: 300,
      }),
    );
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "mcp.create_quiz_config" }),
      }),
    );
  });

  it("updates a quiz config", async () => {
    const { client, modules } = await connect(["modules:write"]);
    const res = await client.callTool({
      name: "update_quiz_config",
      arguments: {
        id: QUIZ_CONFIG_ID,
        numQuestions: 20,
        durationSec: 600,
      },
    });
    expect(res.isError).toBeFalsy();
    expect(modules.updateQuizConfig).toHaveBeenCalledWith(
      QUIZ_CONFIG_ID,
      expect.objectContaining({ numQuestions: 20, durationSec: 600 }),
    );
  });

  it("deletes a quiz config", async () => {
    const { client, modules } = await connect(["modules:write"]);
    const res = await client.callTool({
      name: "delete_quiz_config",
      arguments: { id: QUIZ_CONFIG_ID },
    });
    expect(res.isError).toBeFalsy();
    expect(modules.deleteQuizConfig).toHaveBeenCalledWith(QUIZ_CONFIG_ID);
  });

  it("deletes a module", async () => {
    const { client, modules } = await connect(["modules:write"]);
    const res = await client.callTool({
      name: "delete_module",
      arguments: { id: MODULE_ID },
    });
    expect(res.isError).toBeFalsy();
    expect(modules.remove).toHaveBeenCalledWith(MODULE_ID);
  });

  it("deletes a question", async () => {
    const { client, questions } = await connect(["questions:write"]);
    const res = await client.callTool({
      name: "delete_question",
      arguments: { id: QUESTION_ID },
    });
    expect(res.isError).toBeFalsy();
    expect(questions.remove).toHaveBeenCalledWith(QUESTION_ID);
  });
});
