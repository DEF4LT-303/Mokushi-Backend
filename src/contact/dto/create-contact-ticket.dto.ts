import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { TicketTopic } from "@prisma/client";
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateContactTicketDto {
  @ApiProperty({
    description: "Full name of the person contacting support",
    example: "Tanaka Taro",
    maxLength: 100,
  })
  @IsString()
  @IsNotEmpty({ message: "Please enter your name" })
  @MaxLength(100)
  name!: string;

  @ApiProperty({
    description: "Contact email address",
    example: "tanaka@example.com",
    maxLength: 255,
  })
  @IsEmail({}, { message: "Please enter a valid email" })
  @MaxLength(255)
  email!: string;

  @ApiProperty({
    description: "Category/topic of the inquiry",
    enum: TicketTopic,
    example: TicketTopic.PAYMENT,
  })
  @IsEnum(TicketTopic, {
    message: "Topic must be one of: PAYMENT, ACCOUNT, CONTENT, FEEDBACK, OTHER",
  })
  topic!: TicketTopic;

  @ApiPropertyOptional({
    description: "SSLCommerz or gateway transaction ID (optional, provided for PAYMENT topic)",
    example: "MK_1792591875425_1568",
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  tranId?: string;

  @ApiProperty({
    description: "Support or feedback message details",
    example: "I completed my payment but the N5 plan is still not active on my account.",
    minLength: 10,
    maxLength: 5000,
  })
  @IsString()
  @MinLength(10, { message: "Message must be at least 10 characters long" })
  @MaxLength(5000, { message: "Message cannot exceed 5000 characters" })
  message!: string;
}
