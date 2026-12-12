import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength, MinLength } from "class-validator";

export class ChangePasswordDto {
  @ApiProperty({ description: "The user's current password" })
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @ApiProperty({
    description: "The new password (min 6 chars, same as registration)",
    minLength: 6,
    maxLength: 72, // bcrypt only uses the first 72 bytes
  })
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  newPassword!: string;
}
