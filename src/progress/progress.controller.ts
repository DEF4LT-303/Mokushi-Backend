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
import {
  AnalyticsLeaderboardResponseDto,
  AnalyticsOverviewResponseDto,
  AnalyticsRapidFireResponseDto,
  AnalyticsTrendsResponseDto,
} from "./dto/analytics.dto";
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

  @Get("analytics/overview")
  @ApiOperation({
    summary:
      "Deep profile analytics overview: JLPT readiness, question-type accuracy (Grammar/Vocab/Kanji), category breakdown, and module focus areas",
  })
  @ApiQuery({
    name: "jlptLevel",
    required: false,
    enum: ["N5", "N4"],
    description: "Target JLPT level (defaults to N5)",
  })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({
    type: AnalyticsOverviewResponseDto,
    description: "Deep profile analytics overview",
  })
  getAnalyticsOverview(
    @CurrentUser() user: any,
    @Query("jlptLevel") jlptLevel?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getAnalyticsOverview(
      userId,
      this.progressService.parseLevel(jlptLevel),
    );
  }

  @Get("analytics/trends")
  @ApiOperation({
    summary:
      "Score progression trend and dynamic quiz pacing analytics (normalized seconds/question & time-utilization histograms)",
  })
  @ApiQuery({
    name: "jlptLevel",
    required: false,
    enum: ["N5", "N4"],
    description: "Target JLPT level (defaults to N5)",
  })
  @ApiQuery({
    name: "limit",
    required: false,
    type: Number,
    description:
      "Number of recent completed attempts to analyze when days is omitted (5-50, default 20)",
  })
  @ApiQuery({
    name: "days",
    required: false,
    type: Number,
    description:
      "Optional trailing date range in days (e.g. 7, 30, 90; 1-365). Overrides limit when provided.",
  })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({
    type: AnalyticsTrendsResponseDto,
    description: "Score trends and dynamic quiz pacing histograms",
  })
  getAnalyticsTrends(
    @CurrentUser() user: any,
    @Query("jlptLevel") jlptLevel?: string,
    @Query("limit") limit?: string,
    @Query("days") days?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getAnalyticsTrends(
      userId,
      this.progressService.parseLevel(jlptLevel),
      this.progressService.parseLimit(limit),
      this.progressService.parseDays(days),
    );
  }

  @Get("analytics/rapid-fire")
  @ApiOperation({
    summary:
      "Rapid-fire analytics: hard-word distribution across lessons, per-lesson hard-word counts, and hotspots",
  })
  @ApiQuery({
    name: "jlptLevel",
    required: false,
    enum: ["N5", "N4"],
    description: "Target JLPT level (defaults to N5)",
  })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({
    type: AnalyticsRapidFireResponseDto,
    description: "Rapid-fire hard-word distribution and hotspots",
  })
  getAnalyticsRapidFire(
    @CurrentUser() user: any,
    @Query("jlptLevel") jlptLevel?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getAnalyticsRapidFire(
      userId,
      this.progressService.parseLevel(jlptLevel),
    );
  }

  @Get("analytics/leaderboard")
  @ApiOperation({
    summary:
      "Personal leaderboard analytics: category ranks, percentiles, You vs Platform Avg vs Top 10, and score distribution histogram",
  })
  @ApiQuery({
    name: "jlptLevel",
    required: false,
    enum: ["N5", "N4"],
    description: "Optional JLPT level filter (defaults to all levels)",
  })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiOkResponse({
    type: AnalyticsLeaderboardResponseDto,
    description: "Personal leaderboard standing and distribution analytics",
  })
  getAnalyticsLeaderboard(
    @CurrentUser() user: any,
    @Query("jlptLevel") jlptLevel?: string,
  ) {
    const userId = user?.id || user?.userId || user?.sub;
    return this.progressService.getAnalyticsLeaderboard(
      userId,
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
