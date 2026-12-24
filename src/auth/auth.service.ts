import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import * as crypto from "crypto";
import { SafeUser } from "prisma/safe-user.select";
import { hashToken, parseExpiryToDate } from "src/common/utils/jwt.helpers";
import { DatabaseService } from "src/database/database.service";
import { EmailService } from "src/email/email.service";
import { UsersService } from "src/users/users.service";
import { AuthPayloadDto } from "./dto/auth.dto";
import { ResendOtpDto, VerifyEmailDto } from "./dto/verify-email.dto";

@Injectable()
export class AuthService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly emailService: EmailService,
  ) {}

  async validateUser(authPayloadDto: AuthPayloadDto) {
    const { email, password } = authPayloadDto;

    const user = await this.databaseService.user.findUnique({
      where: { email },
    });

    if (!user) return null;

    if (!user.password) {
      throw new Error(
        "This account is linked to a third-party provider. Please use the respective OAuth login method.",
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) return null;

    if (!user.isEmailVerified) {
      throw new UnauthorizedException(
        "Your email address is not verified. Please verify your email before logging in.",
      );
    }

    return user;
  }

  async generateAndSendOtp(user: {
    id: string;
    email: string;
    fullName?: string | null;
  }) {
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    // Remove old OTPs for this user
    await this.databaseService.emailVerificationOtp.deleteMany({
      where: { userId: user.id },
    });

    // Save hashed OTP
    await this.databaseService.emailVerificationOtp.create({
      data: {
        userId: user.id,
        otpHash,
        expiresAt,
      },
    });

    // Send email with plain OTP
    await this.emailService.sendVerificationOtp(
      user.email,
      otp,
      user.fullName ?? undefined,
    );
  }

  async verifyEmail(verifyEmailDto: VerifyEmailDto) {
    const email = verifyEmailDto.email.toLowerCase().trim();

    const user = await this.databaseService.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    if (user.isEmailVerified) {
      throw new BadRequestException("Email is already verified");
    }

    const otpRecord = await this.databaseService.emailVerificationOtp.findFirst(
      {
        where: {
          userId: user.id,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
      },
    );

    if (!otpRecord) {
      throw new BadRequestException(
        "Verification code has expired or is invalid. Please request a new code.",
      );
    }

    const isMatch = await bcrypt.compare(verifyEmailDto.otp, otpRecord.otpHash);
    if (!isMatch) {
      throw new BadRequestException("Invalid verification code");
    }

    // Mark as verified and clean up OTPs
    await this.databaseService.$transaction([
      this.databaseService.user.update({
        where: { id: user.id },
        data: { isEmailVerified: true },
      }),
      this.databaseService.emailVerificationOtp.deleteMany({
        where: { userId: user.id },
      }),
    ]);

    // Return session tokens and user
    return this.generateTokensAndSave(user.id);
  }

  async resendOtp(resendOtpDto: ResendOtpDto) {
    const email = resendOtpDto.email.toLowerCase().trim();

    const user = await this.databaseService.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    if (user.isEmailVerified) {
      throw new BadRequestException("Email is already verified");
    }

    await this.generateAndSendOtp(user);

    return {
      message: "A new verification code has been sent to your email address.",
    };
  }

  async generateTokensAndSave(userId: string) {
    const accessToken = this.jwtService.sign(
      { sub: userId },
      { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m" },
    );

    const refreshToken = this.jwtService.sign(
      { sub: userId },
      {
        expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
        secret: process.env.JWT_REFRESH_SECRET,
      },
    );

    const hashedToken = hashToken(refreshToken);

    const expiresAt = parseExpiryToDate(
      process.env.JWT_REFRESH_EXPIRES_IN || "7d",
    );

    await this.databaseService.refreshToken.create({
      data: {
        userId,
        tokenHash: hashedToken,
        expiresAt,
      },
    });

    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new Error("User not found");
    }

    return {
      accessToken,
      refreshToken,
      user,
    };
  }

  async rotateRefreshToken(userId: string, refreshToken: string) {
    const hashedToken = hashToken(refreshToken);

    const storedToken = await this.databaseService.refreshToken.findFirst({
      where: {
        userId,
        tokenHash: hashedToken,
        revoked: false,
        expiresAt: {
          gt: new Date(),
        },
      },
    });

    if (!storedToken) {
      throw new Error("Invalid or expired refresh token");
    }

    // Revoke old token
    await this.databaseService.refreshToken.update({
      where: { id: storedToken.id },
      data: { revoked: true },
    });

    // Issue new tokens
    return this.generateTokensAndSave(userId);
  }

  /**
   * Changes a user's password after verifying the current one.
   * Revokes every existing refresh token (all other sessions) and issues a
   * fresh token pair so the current session stays signed in.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.databaseService.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });
    if (!user) {
      throw new NotFoundException("User not found");
    }
    if (!user.password) {
      throw new BadRequestException(
        "This account signs in with Google and has no password to change.",
      );
    }

    const matches = await bcrypt.compare(currentPassword, user.password);
    if (!matches) {
      throw new BadRequestException("Current password is incorrect");
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      throw new BadRequestException(
        "New password must be different from the current password",
      );
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await this.databaseService.user.update({
      where: { id: userId },
      data: { password: hashed },
    });

    await this.revokeAllTokens(userId);
    return this.generateTokensAndSave(userId);
  }

  async revokeAllTokens(userId: string) {
    await this.databaseService.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true },
    });
  }

  async logout(refreshToken: string) {
    try {
      const payload = this.jwtService.verify(refreshToken, {
        secret: process.env.JWT_REFRESH_SECRET,
      });
      const userId = payload.sub;
      const hashedToken = hashToken(refreshToken);

      await this.databaseService.refreshToken.updateMany({
        where: {
          userId,
          tokenHash: hashedToken,
          revoked: false,
        },
        data: { revoked: true },
      });

      return { message: "Logged out successfully" };
    } catch {
      throw new Error("Invalid refresh token");
    }
  }

  async handleGoogleAuth(googleProfile: {
    email: string;
    firstName: string;
    lastName: string;
    picture: string;
  }) {
    // Find or create user from Google profile
    const user = await this.usersService.findOrCreateGoogleUser(googleProfile);

    // Generate JWT tokens
    return this.generateTokensAndSave(user.id);
  }

  async getCurrentUser(userId: string) {
    try {
      if (!userId) {
        throw new Error("User ID is required");
      }

      const user = await this.usersService.findById(userId);

      if (!user) {
        throw new Error("User not found");
      }

      return user;
    } catch (error) {
      throw new Error(
        error instanceof Error ? error.message : "Failed to retrieve user",
      );
    }
  }

  async deleteAccount(userId: string, password?: string) {
    const user = await this.databaseService.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true, provider: true },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    if (user.password) {
      if (!password) {
        throw new BadRequestException(
          "Password is required to delete your account",
        );
      }

      const matches = await bcrypt.compare(password, user.password);
      if (!matches) {
        throw new BadRequestException("Incorrect password");
      }
    }

    try {
      await this.usersService.remove(userId);
      return { message: "Account deleted successfully" };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new BadRequestException(
          "Cannot delete account with existing transaction history. Please contact support.",
        );
      }
      throw error;
    }
  }
}
