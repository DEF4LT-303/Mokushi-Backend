import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { PlanType, Prisma, Role } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { SafeUser } from "prisma/safe-user.select";
import { DatabaseService } from "src/database/database.service";
import { EmailService } from "src/email/email.service";
import { UsersService } from "src/users/users.service";
import { AuthService } from "./auth.service";

describe("AuthService", () => {
  let service: AuthService;
  let databaseService: any;
  let jwtService: any;
  let usersService: any;
  let emailService: any;

  const mockSafeUser: SafeUser = {
    id: "user-uuid-123",
    email: "test@mokushiken.com",
    fullName: "Mokushi Learner",
    firstName: "Mokushi",
    lastName: "Learner",
    picture: "https://example.com/avatar.jpg",
    role: Role.USER,
    isEmailVerified: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    purchases: [
      {
        planType: PlanType.N5,
        purchasedAt: new Date("2026-01-03T00:00:00.000Z"),
      },
      {
        planType: PlanType.RAPID_FIRE_N5,
        purchasedAt: new Date("2026-01-04T00:00:00.000Z"),
      },
    ],
  };

  beforeEach(async () => {
    databaseService = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
      },
      refreshToken: {
        create: jest.fn().mockResolvedValue({ id: "rt-1" }),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      emailVerificationOtp: {
        create: jest.fn().mockResolvedValue({ id: "otp-1" }),
        findFirst: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest
        .fn()
        .mockImplementation((promises) => Promise.all(promises)),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue("mock-token"),
      verify: jest.fn(),
    };

    usersService = {
      findById: jest.fn(),
      findOrCreateGoogleUser: jest.fn(),
      remove: jest.fn(),
    };

    emailService = {
      sendVerificationOtp: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: DatabaseService,
          useValue: databaseService,
        },
        {
          provide: JwtService,
          useValue: jwtService,
        },
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: EmailService,
          useValue: emailService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("generateTokensAndSave", () => {
    it("should generate tokens and return user profile including purchases", async () => {
      usersService.findById.mockResolvedValue(mockSafeUser);

      const result = await service.generateTokensAndSave("user-uuid-123");

      expect(result).toBeDefined();
      expect(result.accessToken).toBe("mock-token");
      expect(result.refreshToken).toBe("mock-token");
      expect(result.user).toEqual(mockSafeUser);
      expect(result.user.purchases).toHaveLength(2);
      expect(result.user.purchases[0].planType).toBe(PlanType.N5);
      expect(databaseService.refreshToken.create).toHaveBeenCalled();
    });

    it("should throw an error if user is not found", async () => {
      usersService.findById.mockResolvedValue(null);

      await expect(
        service.generateTokensAndSave("non-existent-id"),
      ).rejects.toThrow("User not found");
    });
  });

  describe("validateUser", () => {
    const passwordHash = bcrypt.hashSync("Password123!", 10);

    it("should return user if credentials are valid and email is verified", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        password: passwordHash,
        isEmailVerified: true,
      });

      const user = await service.validateUser({
        email: "test@mokushiken.com",
        password: "Password123!",
      });

      expect(user).toBeDefined();
      expect(user?.id).toBe("user-uuid-123");
    });

    it("should throw UnauthorizedException if email is not verified", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        password: passwordHash,
        isEmailVerified: false,
      });

      await expect(
        service.validateUser({
          email: "test@mokushiken.com",
          password: "Password123!",
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("should return null if password does not match", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        password: passwordHash,
        isEmailVerified: true,
      });

      const user = await service.validateUser({
        email: "test@mokushiken.com",
        password: "WrongPassword!",
      });

      expect(user).toBeNull();
    });
  });

  describe("generateAndSendOtp", () => {
    it("should delete old OTPs, save new hashed OTP, and send email", async () => {
      await service.generateAndSendOtp({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        fullName: "Test User",
      });

      expect(
        databaseService.emailVerificationOtp.deleteMany,
      ).toHaveBeenCalledWith({
        where: { userId: "user-uuid-123" },
      });
      expect(databaseService.emailVerificationOtp.create).toHaveBeenCalled();
      expect(emailService.sendVerificationOtp).toHaveBeenCalled();
    });
  });

  describe("verifyEmail", () => {
    const otpHash = bcrypt.hashSync("123456", 10);

    it("should verify email and return tokens when OTP is valid", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        isEmailVerified: false,
      });
      databaseService.emailVerificationOtp.findFirst.mockResolvedValue({
        id: "otp-1",
        userId: "user-uuid-123",
        otpHash,
        expiresAt: new Date(Date.now() + 60000),
      });
      usersService.findById.mockResolvedValue(mockSafeUser);

      const result = await service.verifyEmail({
        email: "test@mokushiken.com",
        otp: "123456",
      });

      expect(result).toBeDefined();
      expect(result.user).toEqual(mockSafeUser);
      expect(databaseService.$transaction).toHaveBeenCalled();
    });

    it("should throw BadRequestException if already verified", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        isEmailVerified: true,
      });

      await expect(
        service.verifyEmail({ email: "test@mokushiken.com", otp: "123456" }),
      ).rejects.toThrow(BadRequestException);
    });

    it("should throw BadRequestException if OTP is invalid", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        isEmailVerified: false,
      });
      databaseService.emailVerificationOtp.findFirst.mockResolvedValue({
        id: "otp-1",
        userId: "user-uuid-123",
        otpHash,
        expiresAt: new Date(Date.now() + 60000),
      });

      await expect(
        service.verifyEmail({ email: "test@mokushiken.com", otp: "999999" }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("resendOtp", () => {
    it("should resend OTP if user exists and is unverified", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        isEmailVerified: false,
      });

      const result = await service.resendOtp({ email: "test@mokushiken.com" });

      expect(result.message).toContain("verification code has been sent");
      expect(emailService.sendVerificationOtp).toHaveBeenCalled();
    });

    it("should throw BadRequestException if user is already verified", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        email: "test@mokushiken.com",
        isEmailVerified: true,
      });

      await expect(
        service.resendOtp({ email: "test@mokushiken.com" }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("getCurrentUser", () => {
    it("should return the safe user with purchases", async () => {
      usersService.findById.mockResolvedValue(mockSafeUser);

      const result = await service.getCurrentUser("user-uuid-123");

      expect(result).toEqual(mockSafeUser);
      expect(result.purchases).toEqual(mockSafeUser.purchases);
    });

    it("should throw an error if userId is missing", async () => {
      await expect(service.getCurrentUser("")).rejects.toThrow(
        "User ID is required",
      );
    });

    it("should throw an error if user is not found", async () => {
      usersService.findById.mockResolvedValue(null);

      await expect(service.getCurrentUser("missing-id")).rejects.toThrow(
        "User not found",
      );
    });
  });

  describe("deleteAccount", () => {
    const passwordHash = bcrypt.hashSync("Password123!", 10);

    it("should delete account when correct password is provided for a local user", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        password: passwordHash,
        provider: "local",
      });
      usersService.remove.mockResolvedValue({ id: "user-uuid-123" });

      const result = await service.deleteAccount(
        "user-uuid-123",
        "Password123!",
      );

      expect(databaseService.user.findUnique).toHaveBeenCalledWith({
        where: { id: "user-uuid-123" },
        select: { id: true, password: true, provider: true },
      });
      expect(usersService.remove).toHaveBeenCalledWith("user-uuid-123");
      expect(result).toEqual({ message: "Account deleted successfully" });
    });

    it("should throw BadRequestException if password is missing for a password-based user", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        password: passwordHash,
        provider: "local",
      });

      await expect(service.deleteAccount("user-uuid-123")).rejects.toThrow(
        new BadRequestException("Password is required to delete your account"),
      );
      expect(usersService.remove).not.toHaveBeenCalled();
    });

    it("should throw BadRequestException if password is incorrect", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        password: passwordHash,
        provider: "local",
      });

      await expect(
        service.deleteAccount("user-uuid-123", "WrongPassword!"),
      ).rejects.toThrow(new BadRequestException("Incorrect password"));
      expect(usersService.remove).not.toHaveBeenCalled();
    });

    it("should allow deleting a Google OAuth user without providing a password", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "google-user-123",
        password: null,
        provider: "google",
      });
      usersService.remove.mockResolvedValue({ id: "google-user-123" });

      const result = await service.deleteAccount("google-user-123");

      expect(usersService.remove).toHaveBeenCalledWith("google-user-123");
      expect(result).toEqual({ message: "Account deleted successfully" });
    });

    it("should throw NotFoundException if target user does not exist", async () => {
      databaseService.user.findUnique.mockResolvedValue(null);

      await expect(
        service.deleteAccount("non-existent-user", "Password123!"),
      ).rejects.toThrow(new NotFoundException("User not found"));
    });

    it("should throw BadRequestException with explanation if foreign key constraint fails", async () => {
      databaseService.user.findUnique.mockResolvedValue({
        id: "user-uuid-123",
        password: passwordHash,
        provider: "local",
      });
      const p2003Error = new Prisma.PrismaClientKnownRequestError(
        "Foreign key constraint failed",
        {
          code: "P2003",
          clientVersion: "6.7.0",
        },
      );
      usersService.remove.mockRejectedValue(p2003Error);

      await expect(
        service.deleteAccount("user-uuid-123", "Password123!"),
      ).rejects.toThrow(
        new BadRequestException(
          "Cannot delete account with existing transaction history. Please contact support.",
        ),
      );
    });
  });
});
