import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Min,
} from "class-validator";

export class CreateTeamMemberDto {
  @ApiProperty({
    description: "Display name of the team member",
    example: "Rafiul Islam",
  })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({
    description: "Role or title",
    example: "Co-founder",
  })
  @IsString()
  @IsNotEmpty()
  role!: string;

  @ApiProperty({
    description: "Primary focus area shown under the name",
    example: "Product and engineering",
  })
  @IsString()
  @IsNotEmpty()
  focus!: string;

  @ApiProperty({
    description: "Short bio / description",
    example:
      "Building the tools that make focused practice, useful feedback, and steady progress easier.",
  })
  @IsString()
  @IsNotEmpty()
  description!: string;

  @ApiPropertyOptional({
    description: "Optional profile image URL",
    example: "https://cdn.mokushiken.com/team/rafiul.jpg",
  })
  @IsOptional()
  @IsUrl()
  avatarUrl?: string;

  @ApiPropertyOptional({
    description: "Sort order (ascending)",
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @ApiPropertyOptional({
    description: "Whether the member is visible on the public team page",
    example: true,
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
