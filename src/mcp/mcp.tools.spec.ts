import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ApiKeyScope } from "src/api-keys/api-key-scopes";
import { registerTools } from "./mcp.tools";

const MODULE_ID = "11111111-1111-4111-8111-111111111111";
const LESSON_ID = "22222222-2222-4222-8222-222222222222";

async function connect(scopes: ApiKeyScope[]) {
  const questions = {
    create: jest.fn().mockResolvedValue({ id: "q1" }),
    findOne: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn().mockResolvedValue({ count: 0, data: [] }),
  };
  const db = {
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    lesson: {
      findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) => {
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
    modules: {} as never,
    questions: questions as never,
    db: db as never,
  });
  const client = new Client({ name: "c", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return { client, questions, db };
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
        "get_module",
        "get_question",
        "list_modules",
        "list_questions",
        "list_rules",
        "update_module",
        "update_question",
      ].sort(),
    );
  });

  it("creates a question and writes an audit log", async () => {
    const { client, questions, db } = await connect(["questions:write"]);
    const res = await client.callTool({ name: "create_question", arguments: goodQuestion });
    expect(res.isError).toBeFalsy();
    expect(questions.create).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      adminId: "admin1",
      action: "mcp.create_question",
      targetId: "q1",
    });
  });

  it("enforces scopes", async () => {
    const { client, questions } = await connect(["questions:read"]);
    const res = await client.callTool({ name: "create_question", arguments: goodQuestion });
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
});
