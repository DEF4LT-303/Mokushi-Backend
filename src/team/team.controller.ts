import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { Roles } from "src/auth/decorators/roles.decorator";
import { JwtGuard } from "src/auth/guards/jwt.guard";
import { RolesGuard } from "src/auth/guards/roles.guard";
import { CreateTeamMemberDto } from "./dto/create-team-member.dto";
import { UpdateTeamMemberDto } from "./dto/update-team-member.dto";
import { TeamService } from "./team.service";

@ApiTags("Team")
@Controller("team")
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @Get()
  @ApiOperation({
    summary: "Get all team members ordered by displayOrder",
  })
  @ApiQuery({
    name: "includeInactive",
    required: false,
    type: Boolean,
    description: "Include inactive team members (defaults to false)",
  })
  @ApiOkResponse({ description: "List of team members" })
  findAll(@Query("includeInactive") includeInactive?: string) {
    return this.teamService.findAll(includeInactive === "true");
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a single team member by ID" })
  @ApiOkResponse({ description: "Team member fetched successfully" })
  @ApiNotFoundResponse({ description: "Team member not found" })
  findOne(@Param("id") id: string) {
    return this.teamService.findOne(id);
  }

  @Post()
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Add a new team member (Admin only)" })
  @ApiBody({ type: CreateTeamMemberDto })
  @ApiCreatedResponse({ description: "Team member created successfully" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden" })
  create(@Body() dto: CreateTeamMemberDto) {
    return this.teamService.create(dto);
  }

  @Patch(":id")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Update a team member (Admin only)" })
  @ApiBody({ type: UpdateTeamMemberDto })
  @ApiOkResponse({ description: "Team member updated successfully" })
  @ApiNotFoundResponse({ description: "Team member not found" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden" })
  update(@Param("id") id: string, @Body() dto: UpdateTeamMemberDto) {
    return this.teamService.update(id, dto);
  }

  @Delete(":id")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Delete a team member (Admin only)" })
  @ApiOkResponse({ description: "Team member deleted successfully" })
  @ApiNotFoundResponse({ description: "Team member not found" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden" })
  remove(@Param("id") id: string) {
    return this.teamService.remove(id);
  }
}
