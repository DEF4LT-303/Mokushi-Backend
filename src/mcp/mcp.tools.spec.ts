import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ApiKeyScope } from "src/api-keys/api-key-scopes";
import { registerTools } from "./mcp.tools";

const MODULE_ID = "11111111-1111-4111-8111-111111111111";

async function connect(scopes: ApiKeyScope[]) {
  const questions = {
    create: jest.fn().mockResolvedValue({ id: "q1" }),
    findOne: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn().mockResolvedValue({ count: 0, data: [] }),
  };
  const db = { auditLog: { create: jest.fn().mockResolvedValue({}) } };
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
});
