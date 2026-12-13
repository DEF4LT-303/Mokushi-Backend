import { Test, TestingModule } from "@nestjs/testing";
import { Role } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { DatabaseService } from "src/database/database.service";
import { UsersService } from "./users.service";

describe("UsersService", () => {
  let service: UsersService;
  let mockDatabaseService: any;

  const mockExistingUser = {
    id: "user-123",
    email: "test@example.com",
    firstName: null,
    lastName: null,
    fullName: "John Doe",
    picture: null,
    role: Role.USER,
    createdAt: new Date(),
    updatedAt: new Date(),
    purchases: [],
  };

  beforeEach(async () => {
    mockDatabaseService = {
      user: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: DatabaseService,
          useValue: mockDatabaseService,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("update", () => {
    it("should update fullName", async () => {
      mockDatabaseService.user.update.mockImplementationOnce(({ data }) => ({
        ...mockExistingUser,
        ...data,
      }));

      const result = await service.update("user-123", {
        fullName: "Jane Smith",
      });

      expect(mockDatabaseService.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-123" },
          data: expect.objectContaining({
            fullName: "Jane Smith",
          }),
        }),
      );
      expect(result.fullName).toBe("Jane Smith");
    });

    it("should update optional firstName and lastName if provided", async () => {
      mockDatabaseService.user.update.mockImplementationOnce(({ data }) => ({
        ...mockExistingUser,
        ...data,
      }));

      const result = await service.update("user-123", {
        firstName: "Jane",
        lastName: "Doe",
      });

      expect(mockDatabaseService.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-123" },
          data: expect.objectContaining({
            firstName: "Jane",
            lastName: "Doe",
          }),
        }),
      );
      expect(result.firstName).toBe("Jane");
      expect(result.lastName).toBe("Doe");
    });

    it("should hash password when updating password", async () => {
      mockDatabaseService.user.update.mockImplementationOnce(({ data }) => ({
        ...mockExistingUser,
        ...data,
      }));

      await service.update("user-123", { password: "newPassword123" });

      const passedData = mockDatabaseService.user.update.mock.calls[0][0].data;
      expect(passedData.password).toBeDefined();
      expect(passedData.password).not.toBe("newPassword123");
      const matches = await bcrypt.compare(
        "newPassword123",
        passedData.password,
      );
      expect(matches).toBe(true);
    });

    it("should update picture and email", async () => {
      mockDatabaseService.user.update.mockImplementationOnce(({ data }) => ({
        ...mockExistingUser,
        ...data,
      }));

      await service.update("user-123", {
        picture: "https://example.com/avatar.png",
        email: "updated@example.com",
      });

      expect(mockDatabaseService.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-123" },
          data: expect.objectContaining({
            picture: "https://example.com/avatar.png",
            email: "updated@example.com",
          }),
        }),
      );
    });
  });

  describe("create", () => {
    it("should create user with fullName", async () => {
      mockDatabaseService.user.create.mockImplementationOnce(({ data }) => ({
        id: "new-user-1",
        ...data,
      }));

      await service.create({
        email: "new@example.com",
        password: "password123",
        fullName: "Taro Yamada",
      });

      expect(mockDatabaseService.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: "new@example.com",
            fullName: "Taro Yamada",
          }),
        }),
      );
    });
  });
});
