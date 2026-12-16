import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { API_KEY_SCOPES, ApiKeyScope } from "../api-key-scopes";

export class CreateApiKeyDto {
  @ApiProperty({ description: 'Label for the key, e.g. "Priya - laptop CLI"' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiProperty({ enum: API_KEY_SCOPES, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(API_KEY_SCOPES, { each: true })
  scopes!: ApiKeyScope[];

  @ApiPropertyOptional({ description: "ISO date after which the key stops working" })
  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}
