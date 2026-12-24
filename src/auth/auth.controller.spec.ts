import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { PlanType, Role } from "@prisma/client";
import { SafeUser } from "prisma/safe-user.select";
import { DatabaseService } from "src/database/database.service";
import { UsersService } from "src/users/users.service";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";

describe("AuthController", () => {
  let controller: AuthController;
  let authService: any;
  let usersService: any;

  const mockSafeUser: SafeUser = {
    id: "user-123",
    email: "test@mokushiken.com",
    fullName: "Test User",
    firstName: "Test",
    lastName: "User",
    picture: null,
    role: Role.USER,
    isEmailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    purchases: [
      {
        planType: PlanType.N5,
        purchasedAt: new Date(),
      },
    ],
  };

  beforeEach(async () => {
    authService = {
      generateTokensAndSave: jest.fn().mockResolvedValue({
        accessToken: "access-token-123",
        refreshToken: "refresh-token-123",
        user: mockSafeUser,
      }),
      generateAndSendOtp: jest.fn().mockResolvedValue(undefined),
      verifyEmail: jest.fn().mockResolvedValue({
        accessToken: "access-token-123",
        refreshToken: "refresh-token-123",
        user: mockSafeUser,
      }),
      resendOtp: jest.fn().mockResolvedValue({
        message: "A new verification code has been sent to your email address.",
      }),
      getCurrentUser: jest.fn().mockResolvedValue(mockSafeUser),
      rotateRefreshToken: jest.fn(),
      logout: jest.fn(),
      deleteAccount: jest.fn(),
    };

    usersService = {
      create: jest.fn().mockResolvedValue({
        id: "user-123",
        email: "new@mokushiken.com",
        fullName: "New User",
      }),
      findById: jest.fn().mockResolvedValue(mockSafeUser),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: authService,
        },
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: DatabaseService,
          useValue: {},
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn(),
            verify: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("login", () => {
    it("should return user with purchases and set auth cookies", async () => {
      const mockReq = { user: { id: "user-123" } } as any;
      const mockRes = { cookie: jest.fn() } as any;

      const response = await controller.login(mockReq, mockRes);

      expect(response.message).toBe("Login successful");
      expect(response.user).toEqual(mockSafeUser);
      expect(response.user.purchases).toHaveLength(1);
      expect(response.user.purchases[0].planType).toBe(PlanType.N5);
      expect(mockRes.cookie).toHaveBeenCalled();
    });
  });

  describe("register", () => {
    it("should register user, trigger OTP sending, and return message without cookies", async () => {
      const createUserDto = {
        email: "new@mokushiken.com",
        password: "Password123!",
        fullName: "New User",
      };

      const response = await controller.register(createUserDto as any);

      expect(response.message).toContain("Registration successful");
      expect(response.email).toBe("new@mokushiken.com");
      expect(response.requiresEmailVerification).toBe(true);
      expect(authService.generateAndSendOtp).toHaveBeenCalled();
    });
  });

  describe("verifyEmail", () => {
    it("should verify email with OTP, set auth cookies, and return user", async () => {
      const verifyEmailDto = {
        email: "new@mokushiken.com",
        otp: "123456",
      };
      const mockRes = { cookie: jest.fn() } as any;

      const response = await controller.verifyEmail(verifyEmailDto, mockRes);

      expect(response.message).toBe("Email verified successfully");
      expect(response.user).toEqual(mockSafeUser);
      expect(authService.verifyEmail).toHaveBeenCalledWith(verifyEmailDto);
      expect(mockRes.cookie).toHaveBeenCalled();
    });
  });

  describe("resendOtp", () => {
    it("should call resendOtp service and return confirmation message", async () => {
      const resendOtpDto = {
        email: "new@mokushiken.com",
      };

      const response = await controller.resendOtp(resendOtpDto);

      expect(response.message).toContain("verification code has been sent");
      expect(authService.resendOtp).toHaveBeenCalledWith(resendOtpDto);
    });
  });

  describe("getCurrentUser", () => {
    it("should return current user with purchases", async () => {
      const mockReq = { user: { id: "user-123" } } as any;

      const response = await controller.getCurrentUser(mockReq);

      expect(response).toEqual(mockSafeUser);
      expect(response.purchases).toEqual(mockSafeUser.purchases);
    });
  });

  describe("deleteAccount", () => {
    it("should call authService.deleteAccount, clear cookies, and return result", async () => {
      authService.deleteAccount.mockResolvedValueOnce({
        message: "Account deleted successfully",
      });

      const mockReq = { user: { id: "user-123" } } as any;
      const mockRes = { clearCookie: jest.fn() } as any;
      const dto = { password: "Password123!" };

      const response = await controller.deleteAccount(mockReq, dto, mockRes);

      expect(authService.deleteAccount).toHaveBeenCalledWith(
        "user-123",
        "Password123!",
      );
      expect(response).toEqual({ message: "Account deleted successfully" });
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        "access_token",
        expect.any(Object),
      );
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        "refresh_token",
        expect.any(Object),
      );
    });
  });
});
