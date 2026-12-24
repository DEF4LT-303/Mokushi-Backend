import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { AuthGuard } from "@nestjs/passport";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { Request, Response } from "express";
import {
  clearAuthCookies,
  setAuthCookies,
} from "src/common/utils/cookie.helpers";
import { CreateUserDto } from "src/users/dto/create-user.dto";
import { UsersService } from "src/users/users.service";
import { AuthService } from "./auth.service";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { DeleteAccountDto } from "./dto/delete-account.dto";
import { ResendOtpDto, VerifyEmailDto } from "./dto/verify-email.dto";
import { JwtGuard } from "./guards/jwt.guard";
import { LocalGuard } from "./guards/local.guard";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly jwtService: JwtService,
  ) {}

  @Post("login")
  @UseGuards(LocalGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "Login user and return JWT token in cookies" })
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        email: { type: "string", example: "admin@mokushi.com" },
        password: { type: "string", example: "admin123" },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "User logged in successfully with cookies set",
  })
  @ApiResponse({ status: 401, description: "Invalid credentials" })
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.generateTokensAndSave(
      (req.user as any).id,
    );

    // Set secure HTTP-only cookies
    const isProduction = process.env.NODE_ENV === "production";
    setAuthCookies(res, result.accessToken, result.refreshToken, isProduction);

    return {
      message: "Login successful",
      user: result.user,
      accessToken: result.accessToken,
    };
  }

  @Post("register")
  @ApiOperation({
    summary: "Register a new user and send verification OTP code",
  })
  @ApiBody({ type: CreateUserDto })
  @ApiResponse({
    status: 201,
    description: "User registered successfully; verification email sent",
  })
  @ApiConflictResponse({ description: "Email already exists" })
  async register(@Body(ValidationPipe) createUserDto: CreateUserDto) {
    try {
      const user = await this.usersService.create(createUserDto);
      await this.authService.generateAndSendOtp(user);

      return {
        message:
          "Registration successful. Please check your email for your 6-digit verification code.",
        email: user.email,
        requiresEmailVerification: true,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          throw new HttpException("Email already exists", HttpStatus.CONFLICT);
        }
      }
      throw error;
    }
  }

  @Post("verify-email")
  @HttpCode(200)
  @ApiOperation({
    summary: "Verify user email using 6-digit OTP code and set session cookies",
  })
  @ApiBody({ type: VerifyEmailDto })
  @ApiResponse({
    status: 200,
    description: "Email verified successfully with cookies set",
  })
  @ApiResponse({ status: 400, description: "Invalid or expired OTP" })
  @ApiResponse({ status: 404, description: "User not found" })
  async verifyEmail(
    @Body(ValidationPipe) verifyEmailDto: VerifyEmailDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyEmail(verifyEmailDto);

    // Set secure HTTP-only cookies
    const isProduction = process.env.NODE_ENV === "production";
    setAuthCookies(res, result.accessToken, result.refreshToken, isProduction);

    return {
      message: "Email verified successfully",
      user: result.user,
      accessToken: result.accessToken,
    };
  }

  @Post("resend-otp")
  @HttpCode(200)
  @ApiOperation({
    summary: "Resend verification OTP code to user email",
  })
  @ApiBody({ type: ResendOtpDto })
  @ApiResponse({
    status: 200,
    description: "Verification code resent successfully",
  })
  @ApiResponse({ status: 400, description: "Email is already verified" })
  @ApiResponse({ status: 404, description: "User not found" })
  async resendOtp(@Body(ValidationPipe) resendOtpDto: ResendOtpDto) {
    return this.authService.resendOtp(resendOtpDto);
  }

  @Post("refresh-token")
  @ApiOperation({
    summary: "Refresh access token using refresh token from cookie",
  })
  @ApiResponse({ status: 201, description: "New tokens returned in cookies" })
  @ApiResponse({ status: 401, description: "Invalid or expired refresh token" })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const refreshToken = req.cookies?.refresh_token;
      if (!refreshToken) {
        throw new HttpException(
          "Refresh token not found",
          HttpStatus.UNAUTHORIZED,
        );
      }

      const payload = this.jwtService.verify(refreshToken, {
        secret: process.env.JWT_REFRESH_SECRET,
      });
      const userId = payload.sub;

      const result = await this.authService.rotateRefreshToken(
        userId,
        refreshToken,
      );

      // Set new secure HTTP-only cookies
      const isProduction = process.env.NODE_ENV === "production";
      setAuthCookies(
        res,
        result.accessToken,
        result.refreshToken,
        isProduction,
      );

      return {
        message: "Tokens refreshed successfully",
        user: result.user,
      };
    } catch {
      throw new HttpException(
        "Invalid or expired refresh token",
        HttpStatus.UNAUTHORIZED,
      );
    }
  }

  @Post("logout")
  @ApiOperation({ summary: "Logout user and revoke refresh tokens" })
  @ApiResponse({
    status: 200,
    description: "Tokens revoked successfully and cookies cleared",
  })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const refreshToken = req.cookies?.refresh_token;
      if (refreshToken) {
        await this.authService.logout(refreshToken);
      }

      // Clear cookies
      clearAuthCookies(res);

      return { message: "Logged out successfully" };
    } catch (error) {
      // Clear cookies even if there's an error
      clearAuthCookies(res);
      throw new HttpException(error.message, HttpStatus.UNAUTHORIZED);
    }
  }

  @Get("google")
  @UseGuards(AuthGuard("google"))
  @ApiOperation({ summary: "Initiate Google OAuth login" })
  async googleAuth() {
    // This route will redirect to Google OAuth
  }

  @Get("google/callback")
  @UseGuards(AuthGuard("google"))
  @ApiOperation({ summary: "Google OAuth callback - handle authentication" })
  @ApiResponse({ status: 200, description: "Google authentication successful" })
  async googleAuthCallback(@Req() req: Request, @Res() res: Response) {
    try {
      const googleProfile = req.user as any;
      const tokens = await this.authService.handleGoogleAuth(googleProfile);

      // Set secure HTTP-only cookies
      const isProduction = process.env.NODE_ENV === "production";
      setAuthCookies(
        res,
        tokens.accessToken,
        tokens.refreshToken,
        isProduction,
      );

      // Redirect to frontend with success message
      const redirectUrl =
        process.env.FRONTEND_REDIRECT_URL ||
        "http://localhost:3000/oauth-callback";
      res.redirect(`${redirectUrl}?success=true`);
    } catch (error) {
      const errorRedirectUrl =
        process.env.FRONTEND_ERROR_REDIRECT_URL ||
        "http://localhost:3000/error";
      res.redirect(errorRedirectUrl);
    }
  }

  @Post("change-password")
  @UseGuards(JwtGuard)
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Change the current user's password. Signs out all other sessions and keeps this one active.",
  })
  @ApiBearerAuth()
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({ status: 200, description: "Password changed" })
  @ApiResponse({
    status: 400,
    description:
      "Wrong current password, same password, validation error, or Google-only account",
  })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  async changePassword(
    @Req() req: any,
    @Body(ValidationPipe) dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const userId = req.user?.id || req.user?.userId || req.user?.sub;
    const result = await this.authService.changePassword(
      userId,
      dto.currentPassword,
      dto.newPassword,
    );

    const isProduction = process.env.NODE_ENV === "production";
    setAuthCookies(res, result.accessToken, result.refreshToken, isProduction);

    return { message: "Password changed successfully" };
  }

  @Get("me")
  @UseGuards(AuthGuard("jwt"))
  @ApiOperation({ summary: "Get current authenticated user profile" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "User profile fetched successfully",
  })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  async getCurrentUser(@Req() req: any) {
    return this.authService.getCurrentUser(req.user.id);
  }

  @Post("delete-account")
  @UseGuards(JwtGuard)
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Delete the current user's account with password confirmation. Revokes all tokens and clears session cookies.",
  })
  @ApiBearerAuth()
  @ApiBody({ type: DeleteAccountDto })
  @ApiResponse({
    status: 200,
    description: "Account deleted successfully and session cookies cleared",
  })
  @ApiResponse({
    status: 400,
    description:
      "Password required for password-based accounts, incorrect password, or existing transaction history",
  })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @ApiResponse({ status: 404, description: "User not found" })
  async deleteAccount(
    @Req() req: any,
    @Body(ValidationPipe) dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const userId = req.user?.id || req.user?.userId || req.user?.sub;
    const result = await this.authService.deleteAccount(userId, dto?.password);

    // Clear auth cookies upon successful account deletion
    clearAuthCookies(res);

    return result;
  }
}
