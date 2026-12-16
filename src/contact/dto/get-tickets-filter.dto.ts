import { ApiPropertyOptional } from "@nestjs/swagger";
import { TicketPriority, TicketStatus, TicketTopic } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";

export class GetTicketsFilterDto {
  @ApiPropertyOptional({
    enum: TicketStatus,
    description: "Filter by ticket status",
  })
  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @ApiPropertyOptional({
    enum: TicketTopic,
    description: "Filter by ticket topic",
  })
  @IsOptional()
  @IsEnum(TicketTopic)
  topic?: TicketTopic;

  @ApiPropertyOptional({
    enum: TicketPriority,
    description: "Filter by ticket priority",
  })
  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  @ApiPropertyOptional({
    description: "Filter by assigned admin user ID",
  })
  @IsOptional()
  @IsString()
  assignedToId?: string;

  @ApiPropertyOptional({
    description: "Search keyword matching ticketNumber, email, name, tranId, or message",
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description: "Number of records to skip for pagination",
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip: number = 0;

  @ApiPropertyOptional({
    description: "Number of records to return (max 100)",
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  take: number = 20;
}
