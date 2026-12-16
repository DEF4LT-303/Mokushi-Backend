import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from "class-validator";

export class CreateUserDto {
  @ApiProperty({
    description: "User email address",
    example: "user@example.com",
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    description: "User password",
    example: "password123",
    minLength: 6,
  })
  @MinLength(6)
  password!: string;

  @ApiProperty({
    description: "User full name",
    example: "John Doe",
  })
  @IsNotEmpty()
  @IsString()
  fullName!: string;

  @ApiPropertyOptional({
    description: "User first name (optional)",
    example: "John",
  })
  @IsOptional()
  @IsString()
  firstName?: string;

  @ApiPropertyOptional({
    description: "User last name (optional)",
    example: "Doe",
  })
  @IsOptional()
  @IsString()
  lastName?: string;
}
