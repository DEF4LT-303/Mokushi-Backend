import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { CurrentUser } from "src/auth/decorators/current-user.decorator";
import { JwtGuard } from "src/auth/guards/jwt.guard";
import { QuizHistoryDetailedDto } from "./dto/quiz-history-detailed.dto";
import { QuizHistoryTableItemDto } from "./dto/quiz-history-table-item.dto";
import { UserAttemptsService } from "./user-attempts.service";

@ApiTags("UserAttempts")
@Controller("user-attempt")
export class UserAttemptsController {
  constructor(private readonly userAttemptsService: UserAttemptsService) {}

  @Get("history")
  @UseGuards(JwtGuard)
  @ApiOperation({
    summary:
      "Get quiz history for current user with pagination, JLPT level, category, and status filtering",
  })
  @ApiQuery({
    name: "limit",
    required: false,
    type: Number,
    description: "Number of records to fetch",
    example: 20,
  })
  @ApiQuery({
    name: "skip",
    required: false,
    type: Number,
    description: "Number of records to skip for pagination",
    example: 0,
  })
  @ApiQuery({
    name: "jlptLevel",
    required: false,
    enum: ["N5", "N4"],
    description: "Filter by JLPT level (N5 or N4)",
  })
  @ApiQuery({
    name: "categoryType",
    required: false,
    enum: ["GRAMMAR", "VOCABULARY", "LISTENING"],
  })
  @ApiQuery({
    name: "status",
    required: false,
    enum: ["COMPLETED", "CANCELLED"],
    description:
      "Filter by quiz attempt status (defaults to both COMPLETED and CANCELLED)",
  })
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden" })
  @ApiOkResponse({
    type: [QuizHistoryTableItemDto],
    description: "List of quiz attempts",
  })
  async getQuizHistory(
    @CurrentUser() user: any,
    @Query("limit") limit?: string,
    @Query("skip") skip?: string,
    @Query("categoryType") categoryType?: string,
    @Query("status") status?: string,
    @Query("jlptLevel") jlptLevel?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    const limitNum = limit
      ? Math.min(Math.max(parseInt(limit, 10), 1), 100)
      : undefined;
    const offsetNum = skip ? Math.max(parseInt(skip, 10), 0) : undefined;
    const statusEnum = status as any;
    return this.userAttemptsService.getQuizHistory(
      userId,
      limitNum,
      offsetNum,
      categoryType,
      statusEnum,
      jlptLevel,
    );
  }

  @Get(":id/detail")
  @UseGuards(JwtGuard)
  @ApiOperation({ summary: "Get detailed quiz history for a specific attempt" })
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden" })
  @ApiOkResponse({
    type: QuizHistoryDetailedDto,
    description: "Detailed quiz history",
  })
  async getQuizHistoryDetail(
    @CurrentUser() user: any,
    @Param("id") id: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.userAttemptsService.getQuizHistoryDetail(id, userId);
  }
}
