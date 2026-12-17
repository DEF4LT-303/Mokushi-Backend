import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString } from "class-validator";

export class DeleteAccountDto {
  @ApiPropertyOptional({
    description:
      "The user's current password. Required for password-based accounts; optional for Google OAuth accounts.",
    example: "password123",
  })
  @IsOptional()
  @IsString()
  password?: string;
}
