import { PlanCategory, PlanType, PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

export async function seedPaymentPlans(prisma: PrismaClient) {
  const jsonPath = path.resolve(__dirname, '../data/payment-plans.json');
  const rawData = fs.readFileSync(jsonPath, 'utf-8');
  const plans = JSON.parse(rawData);

  const results: any[] = [];
  for (const plan of plans) {
    const upserted = await prisma.paymentPlan.upsert({
      where: { planType: plan.planType as PlanType },
      update: {
        category: plan.category as PlanCategory,
        title: plan.title,
        description: plan.description,
        price: plan.price,
        currency: plan.currency,
        features: plan.features,
        isActive: plan.isActive,
      },
      create: {
        planType: plan.planType as PlanType,
        category: plan.category as PlanCategory,
        title: plan.title,
        description: plan.description,
        price: plan.price,
        currency: plan.currency,
        features: plan.features,
        isActive: plan.isActive,
      },
    });
    results.push(upserted);
  }

  console.log(`💳 Seeded/updated ${results.length} payment plans`);
  return results;
}
