import { HttpException, HttpStatus } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { Role } from "@prisma/client";
import { SafeUser } from "prisma/safe-user.select";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";

describe("UsersController", () => {
  let controller: UsersController;
  let mockUsersService: any;

  const mockSafeUser: SafeUser = {
    id: "user-123",
    email: "user@example.com",
    fullName: "John Doe",
    firstName: null,
    lastName: null,
    picture: null,
    role: Role.USER,
    createdAt: new Date(),
    updatedAt: new Date(),
    purchases: [],
  };

  const mockAdminUser: SafeUser = {
    id: "admin-456",
    email: "admin@example.com",
    fullName: "Admin User",
    firstName: null,
    lastName: null,
    picture: null,
    role: Role.ADMIN,
    createdAt: new Date(),
    updatedAt: new Date(),
    purchases: [],
  };

  beforeEach(async () => {
    mockUsersService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findById: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("update", () => {
    it("should allow a user to update their own fullName", async () => {
      mockUsersService.findById.mockResolvedValueOnce(mockSafeUser);
      mockUsersService.update.mockResolvedValueOnce({
        ...mockSafeUser,
        fullName: "Jane Smith",
      });

      const result = await controller.update(
        "user-123",
        { fullName: "Jane Smith" },
        mockSafeUser,
      );

      expect(mockUsersService.findById).toHaveBeenCalledWith("user-123");
      expect(mockUsersService.update).toHaveBeenCalledWith("user-123", {
        fullName: "Jane Smith",
      });
      expect(result.fullName).toBe("Jane Smith");
    });

    it("should resolve 'me' as targetId when user passes 'me'", async () => {
      mockUsersService.findById.mockResolvedValueOnce(mockSafeUser);
      mockUsersService.update.mockResolvedValueOnce({
        ...mockSafeUser,
        fullName: "Updated Name",
      });

      const result = await controller.update(
        "me",
        { fullName: "Updated Name" },
        mockSafeUser,
      );

      expect(mockUsersService.findById).toHaveBeenCalledWith("user-123");
      expect(mockUsersService.update).toHaveBeenCalledWith("user-123", {
        fullName: "Updated Name",
      });
      expect(result.fullName).toBe("Updated Name");
    });

    it("should allow an admin to update another user", async () => {
      mockUsersService.findById.mockResolvedValueOnce(mockSafeUser);
      mockUsersService.update.mockResolvedValueOnce({
        ...mockSafeUser,
        role: Role.ADMIN,
      });

      const result = await controller.update(
        "user-123",
        { role: Role.ADMIN },
        mockAdminUser,
      );

      expect(mockUsersService.update).toHaveBeenCalledWith("user-123", {
        role: Role.ADMIN,
      });
      expect(result.role).toBe(Role.ADMIN);
    });

    it("should forbid a regular user from updating their own role", async () => {
      await expect(
        controller.update(
          "user-123",
          { role: Role.ADMIN },
          mockSafeUser,
        ),
      ).rejects.toThrow(
        new HttpException("Only administrators can update roles", HttpStatus.FORBIDDEN),
      );
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it("should forbid a regular user from updating another user", async () => {
      await expect(
        controller.update(
          "user-999",
          { fullName: "Hacked" },
          mockSafeUser,
        ),
      ).rejects.toThrow(
        new HttpException("Forbidden", HttpStatus.FORBIDDEN),
      );
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it("should throw 404 when target user is not found", async () => {
      mockUsersService.findById.mockResolvedValueOnce(null);

      await expect(
        controller.update(
          "user-123",
          { fullName: "Jane" },
          mockSafeUser,
        ),
      ).rejects.toThrow(
        new HttpException("User not found", HttpStatus.NOT_FOUND),
      );
    });
  });

  describe("remove", () => {
    it("should allow a user to delete their own account using 'me'", async () => {
      mockUsersService.findById.mockResolvedValueOnce(mockSafeUser);
      mockUsersService.remove.mockResolvedValueOnce(mockSafeUser);

      await controller.remove("me", mockSafeUser);

      expect(mockUsersService.findById).toHaveBeenCalledWith("user-123");
      expect(mockUsersService.remove).toHaveBeenCalledWith("user-123");
    });

    it("should forbid a regular user from deleting another user", async () => {
      await expect(
        controller.remove("user-999", mockSafeUser),
      ).rejects.toThrow(
        new HttpException("Forbidden", HttpStatus.FORBIDDEN),
      );
      expect(mockUsersService.remove).not.toHaveBeenCalled();
    });
  });
});
