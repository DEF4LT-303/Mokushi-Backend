import { ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Min,
} from "class-validator";

export class UpdateTeamMemberDto {
  @ApiPropertyOptional({
    description: "Display name of the team member",
    example: "Rafiul Islam",
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional({
    description: "Role or title",
    example: "Co-founder",
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  role?: string;

  @ApiPropertyOptional({
    description: "Primary focus area shown under the name",
    example: "Product and engineering",
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  focus?: string;

  @ApiPropertyOptional({
    description: "Short bio / description",
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  description?: string;

  @ApiPropertyOptional({
    description: "Optional profile image URL (pass null to clear)",
    nullable: true,
  })
  @IsOptional()
  @IsUrl()
  avatarUrl?: string | null;

  @ApiPropertyOptional({
    description: "Sort order (ascending)",
    example: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @ApiPropertyOptional({
    description: "Whether the member is visible on the public team page",
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
