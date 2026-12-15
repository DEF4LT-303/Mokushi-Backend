import {
  Controller,
  Delete,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { ApiKeyGuard } from "src/api-keys/api-key.guard";
import { DatabaseService } from "src/database/database.service";
import { ModuleService } from "src/module/module.service";
import { QuestionsService } from "src/questions/questions.service";
import { McpContext, registerTools } from "./mcp.tools";

const methodNotAllowed = (res: Response) =>
  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed." },
    id: null,
  });

/**
 * Stateless streamable-HTTP MCP endpoint. A fresh server + transport is created
 * per request, so no session state is kept between calls.
 */
@ApiExcludeController()
@Controller("mcp")
export class McpController {
  constructor(
    private readonly modules: ModuleService,
    private readonly questions: QuestionsService,
    private readonly db: DatabaseService,
  ) {}

  @Post()
  @UseGuards(ApiKeyGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async handle(@Req() req: Request, @Res() res: Response) {
    const { user, apiKey } = req as Request & {
      user: McpContext["user"];
      apiKey: McpContext["apiKey"];
    };

    const server = new McpServer({ name: "mokushi", version: "1.0.0" });
    registerTools(server, {
      user,
      apiKey,
      ip: req.ip,
      modules: this.modules,
      questions: this.questions,
      db: this.db,
    });

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  }

  @Get()
  get(@Res() res: Response) {
    return methodNotAllowed(res);
  }

  @Delete()
  remove(@Res() res: Response) {
    return methodNotAllowed(res);
  }
}
