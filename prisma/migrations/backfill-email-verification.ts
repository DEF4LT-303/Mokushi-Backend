// prisma/migrations/backfill-email-verification.ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const result = await prisma.user.updateMany({
    where: { isEmailVerified: false },
    data: { isEmailVerified: true },
  });

  console.log(`Backfilled ${result.count} users to isEmailVerified = true`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
