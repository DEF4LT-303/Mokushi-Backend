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
