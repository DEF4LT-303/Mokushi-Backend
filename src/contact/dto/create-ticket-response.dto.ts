import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

export class CreateTicketResponseDto {
  @ApiProperty({
    description: "Message body of the reply or internal note",
    example: "Investigated transaction MK_1792591875425_1568; manual validation required.",
  })
  @IsString()
  @IsNotEmpty({ message: "Response message cannot be empty" })
  @MaxLength(5000)
  message!: string;

  @ApiPropertyOptional({
    description: "Whether this message is an internal admin note (true) or user-facing response (false)",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isInternal?: boolean = false;
}
