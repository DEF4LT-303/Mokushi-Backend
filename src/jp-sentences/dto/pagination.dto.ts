import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class PaginationDto {
  @ApiPropertyOptional({
    description: "1-based page number",
    minimum: 1,
    maximum: 1000000,
    default: 1,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  page: number = 1;

  @ApiPropertyOptional({
    description: "Number of prompts per page",
    minimum: 1,
    maximum: 100,
    default: 10,
    example: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 10;

  @ApiPropertyOptional({
    description:
      "Optional search filter matched against English, Japanese, romaji, and meaning",
    maxLength: 255,
    default: "",
    example: "hello",
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search: string = "";
}
