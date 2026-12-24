import { ApiProperty } from "@nestjs/swagger";
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Length,
  Matches,
} from "class-validator";

export class VerifyEmailDto {
  @ApiProperty({
    description: "User email address",
    example: "user@example.com",
  })
  @IsEmail()
  @IsNotEmpty()
  email!: string;

  @ApiProperty({
    description: "6-digit verification OTP code",
    example: "123456",
  })
  @IsString()
  @IsNotEmpty()
  @Length(6, 6, { message: "OTP must be exactly 6 digits" })
  @Matches(/^\d{6}$/, { message: "OTP must contain only numbers" })
  otp!: string;
}

export class ResendOtpDto {
  @ApiProperty({
    description: "User email address to resend OTP to",
    example: "user@example.com",
  })
  @IsEmail()
  @IsNotEmpty()
  email!: string;
}
