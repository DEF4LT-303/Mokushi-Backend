import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { CurrentUser } from "src/auth/decorators/current-user.decorator";
import { JwtGuard } from "src/auth/guards/jwt.guard";
import { ActivityGridResponseDto } from "./dto/activity-grid.dto";
import { ProgressService } from "./progress.service";

@ApiTags("Progress")
@ApiBearerAuth()
@UseGuards(JwtGuard)
@Controller("progress")
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Get("overview")
  @ApiOperation({
    summary:
      "Dynamic progress overview for a JLPT level: grammar, vocabulary, listening, rapid-fire and activity/streak",
  })
  @ApiQuery({ name: "jlptLevel", required: false, enum: ["N5", "N4"] })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({ description: "Progress overview" })
  getOverview(@CurrentUser() user: any, @Query("jlptLevel") jlptLevel?: string) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getOverview(
      userId,
      this.progressService.parseLevel(jlptLevel),
    );
  }

  @Get("activity-grid")
  @ApiOperation({
    summary:
      "User activity grid (GitHub-style heatmap) with dynamic quartile levels and hard words",
  })
  @ApiQuery({
    name: "year",
    required: false,
    type: Number,
    description:
      "Target calendar year (e.g. 2026). Defaults to the trailing 365 days if omitted.",
  })
  @ApiQuery({
    name: "jlptLevel",
    required: false,
    enum: ["N5", "N4"],
    description: "Optional filter by JLPT level (N5 or N4)",
  })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({
    type: ActivityGridResponseDto,
    description: "Activity grid data for calendar heatmap visualization",
  })
  getActivityGrid(
    @CurrentUser() user: any,
    @Query("year") year?: string,
    @Query("jlptLevel") jlptLevel?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getActivityGrid(
      userId,
      this.progressService.parseYear(year),
      this.progressService.parseOptionalLevel(jlptLevel),
    );
  }

  @Get("category/:categoryType")
  @ApiOperation({
    summary:
      "Detailed progress for one category (GRAMMAR | VOCABULARY | LISTENING) with per-module breakdown",
  })
  @ApiQuery({ name: "jlptLevel", required: false, enum: ["N5", "N4"] })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({ description: "Category progress" })
  getCategory(
    @CurrentUser() user: any,
    @Param("categoryType") categoryType: string,
    @Query("jlptLevel") jlptLevel?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getCategoryProgress(
      userId,
      this.progressService.parseLevel(jlptLevel),
      this.progressService.parseCategory(categoryType),
    );
  }
}
