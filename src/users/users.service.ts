import { Injectable, Optional } from "@nestjs/common";
import { Prisma, Role } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { SafeUser, safeUserSelect } from "prisma/safe-user.select";
import { DatabaseService } from "src/database/database.service";
import { CacheService } from "src/common/services/cache.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";

@Injectable()
export class UsersService {
  constructor(
    private readonly databaseService: DatabaseService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async create(createUserDto: CreateUserDto): Promise<SafeUser> {
    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    return this.databaseService.user.create({
      data: {
        email: createUserDto.email,
        password: hashedPassword,
        fullName: createUserDto.fullName.trim(),
        firstName: createUserDto.firstName,
        lastName: createUserDto.lastName,
      },
      select: safeUserSelect,
    });
  }

  findAll(role?: Role): Promise<SafeUser[]> {
    return this.databaseService.user.findMany({
      where: {
        role: role ? { equals: role } : undefined,
      },
      select: safeUserSelect,
      orderBy: { createdAt: "desc" },
    });
  }

  findById(id: string): Promise<SafeUser | null> {
    return this.databaseService.user.findUnique({
      where: { id },
      select: safeUserSelect,
    });
  }

  findByEmail(email: string): Promise<SafeUser | null> {
    return this.databaseService.user.findUnique({
      where: { email },
      select: safeUserSelect,
    });
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<SafeUser> {
    const data: Prisma.UserUpdateInput = {};

    if (updateUserDto.email !== undefined) {
      data.email = updateUserDto.email;
    }

    if (updateUserDto.password !== undefined) {
      data.password = await bcrypt.hash(updateUserDto.password, 10);
    }

    if (updateUserDto.role !== undefined) {
      data.role = updateUserDto.role;
    }

    if (updateUserDto.picture !== undefined) {
      data.picture = updateUserDto.picture;
    }

    if (updateUserDto.fullName !== undefined) {
      data.fullName = updateUserDto.fullName;
    }

    if (updateUserDto.firstName !== undefined) {
      data.firstName = updateUserDto.firstName;
    }

    if (updateUserDto.lastName !== undefined) {
      data.lastName = updateUserDto.lastName;
    }

    const updated = await this.databaseService.user.update({
      where: { id },
      data,
      select: safeUserSelect,
    });

    await this.cache?.delete(`auth:user:${id}`);
    return updated;
  }

  async remove(id: string) {
    const deleted = await this.databaseService.user.delete({
      where: { id },
    });
    await this.cache?.delete(`auth:user:${id}`);
    return deleted;
  }

  async findOrCreateGoogleUser(googleProfile: {
    email: string;
    firstName: string;
    lastName: string;
    picture: string;
  }) {
    const { email, firstName, lastName, picture } = googleProfile;

    // Check if user already exists
    let user = await this.databaseService.user.findUnique({
      where: { email },
    });

    if (!user) {
      // Create new user with Google profile data
      const fullName = `${firstName} ${lastName}`.trim();

      user = await this.databaseService.user.create({
        data: {
          email,
          fullName,
          firstName,
          lastName,
          picture,
          provider: "google",
          isEmailVerified: true,
        },
      });
    } else {
      const fullName = `${firstName} ${lastName}`.trim();
      const needsNameUpdate = user.fullName !== fullName;
      const needsVerificationUpdate = !user.isEmailVerified;

      if (needsNameUpdate || needsVerificationUpdate) {
        user = await this.databaseService.user.update({
          where: { id: user.id },
          data: {
            ...(needsNameUpdate ? { fullName } : {}),
            ...(needsVerificationUpdate ? { isEmailVerified: true } : {}),
          },
        });
        await this.cache?.delete(`auth:user:${user.id}`);
      }
    }

    return user;
  }
}
