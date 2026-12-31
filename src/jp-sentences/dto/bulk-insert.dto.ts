import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";

export class VariationDto {
  @ApiPropertyOptional({
    description: "JLPT or difficulty level label",
    maxLength: 10,
    example: "N5",
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  level?: string;

  @ApiPropertyOptional({
    description: "Politeness or speech style",
    maxLength: 50,
    example: "Polite",
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  style?: string;

  @ApiProperty({
    description: "Japanese sentence text",
    maxLength: 255,
    example: "お元気ですか？",
  })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  japanese!: string;

  @ApiPropertyOptional({
    description: "Romaji reading",
    maxLength: 255,
    example: "Ogenki desu ka?",
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  romaji?: string;

  @ApiPropertyOptional({
    description: "Usage explanation or nuance notes",
    maxLength: 10000,
    example: "Polite way to ask someone how they are doing.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  meaning?: string;
}

export class PromptDto {
  @ApiProperty({
    description: "English prompt sentence (unique)",
    maxLength: 255,
    example: "How are you?",
  })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  english!: string;

  @ApiProperty({
    description: "Japanese variations for this prompt (max 100)",
    type: [VariationDto],
    maxItems: 100,
  })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => VariationDto)
  variations!: VariationDto[];
}

export class BulkInsertDto {
  @ApiProperty({
    description: "Batch of prompts to import (1-100)",
    type: [PromptDto],
    minItems: 1,
    maxItems: 100,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PromptDto)
  prompts!: PromptDto[];
}
