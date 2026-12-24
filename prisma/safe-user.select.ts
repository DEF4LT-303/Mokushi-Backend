import { Prisma } from '@prisma/client';

export const safeUserSelect = {
  id: true,
  email: true,
  fullName: true,
  firstName: true,
  lastName: true,
  picture: true,
  role: true,
  isEmailVerified: true,
  createdAt: true,
  updatedAt: true,
  purchases: {
    select: {
      planType: true,
      purchasedAt: true,
    },
  },
} satisfies Prisma.UserSelect;

export type SafeUser = Prisma.UserGetPayload<{
  select: typeof safeUserSelect;
}>;
