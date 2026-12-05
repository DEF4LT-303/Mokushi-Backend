import { ApiPropertyOptional } from "@nestjs/swagger";
import { TicketPriority, TicketStatus } from "@prisma/client";
import { IsEnum, IsOptional, IsString, MaxLength } from "class-validator";

export class UpdateTicketDto {
  @ApiPropertyOptional({
    enum: TicketStatus,
    description: "Update ticket status",
  })
  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @ApiPropertyOptional({
    enum: TicketPriority,
    description: "Update ticket priority",
  })
  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  @ApiPropertyOptional({
    description: "Assign ticket to admin user ID (or pass null/empty string to unassign)",
    nullable: true,
  })
  @IsOptional()
  @IsString()
  assignedToId?: string | null;

  @ApiPropertyOptional({
    description: "Internal admin notes on the ticket",
    maxLength: 5000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  adminNotes?: string;
}
