/**
 * Демо-пользователь DEV-режима. Все данные синтетические.
 *
 * Профиль из ТЗ: мужчина, 34 года, 192 см, 89 кг, 18 % жира, рекомпозиция,
 * 3 тренировки в неделю, бокс в прошлом, нерегулярный стаж,
 * периодический дискомфорт в пояснице.
 *
 * Демо-аккаунт изолирован: is_demo = true, вход только через provider = dev,
 * Telegram id отсутствует (CHECK-ограничение в БД), поэтому данные не попадают в реальные аккаунты.
 */
import { addDays, LATEST_RELEASE } from "@form/shared";
import type { Db } from "../db.js";
import { recordActivity } from "./activity.js";
import { recalculateTargets } from "./nutrition-targets.js";
import { seedReferenceFoods } from "./reference-foods.js";
import { eatenAtUtc, toDbDate, todayFor } from "./time.js";
import { DEMO_IDENTITY } from "./users.js";
import { nutrientsForPortion, gramsInProductBasis, type WeightState } from "@form/shared";

const DEMO_TZ = "Europe/Moscow";
const CONSENT_VERSION = "2026-12";

export async function ensureDemoUser(db: Db) {
  const existing = await db.authIdentity.findUnique({
    where: { provider_providerUserId: { provider: "dev", providerUserId: DEMO_IDENTITY } },
    include: { user: true },
  });
  if (existing) return existing.user;

  if ((await db.foodProduct.count({ where: { source: "reference" } })) === 0) await seedReferenceFoods(db);
  const today = todayFor(DEMO_TZ);

  const user = await db.user.create({
    data: {
      isDemo: true,
      firstName: "Демо",
      timeZone: DEMO_TZ,
      identities: { create: { provider: "dev", providerUserId: DEMO_IDENTITY } },
      // Демо уже «знакомо» с приложением: обучение и «Что нового» не всплывают поверх демонстрации.
      preferences: { create: { locale: "ru", theme: "dark", tourDone: true, seenRelease: LATEST_RELEASE } },
      consents: {
        create: (["terms", "privacy", "age_confirmation", "health_data"] as const).map((type) => ({
          type,
          granted: true,
          version: CONSENT_VERSION,
        })),
      },
      profile: {
        create: {
          displayName: "Алексей (демо)",
          ageYears: 34,
          sex: "male",
          heightCm: 192,
          fitnessLevel: "returning",
          sportsBackground: "Бокс (в прошлом)",
          trainingExperienceMonths: 18,
          avgSteps: 8000,
          jobActivity: "sedentary",
          sleepHours: 7,
          trainingDaysPerWeek: 3,
          preferredDays: ["mon", "wed", "fri"],
          trainingTime: "evening",
          equipment: ["full_gym"],
          sessionMinutes: 60,
          foodPreferences: "Без ограничений, люблю простую еду",
          onboardingCompletedAt: new Date(),
        },
      },
      healthConstraint: {
        create: {
          flags: ["lower_back_discomfort"],
          injuriesNotes: "Периодический дискомфорт в пояснице",
          discomfortExercises: "Становая тяга с пола, наклоны с весом",
        },
      },
      goals: { create: { type: "recomposition", targetWeightKg: 87, targetBodyFatPct: 14, startWeightKg: 89.8, startWaistCm: 92 } },
    },
  });

  // Синтетическая история замеров за 3 недели: плавное снижение веса и талии.
  for (let i = 21; i >= 0; i -= 1) {
    if (i % 2 === 1 && i > 3) continue; // взвешивания примерно через день, последние дни — ежедневно
    const date = addDays(today, -i);
    const weight = Math.round((89 + i * 0.038 + (i % 3 === 0 ? 0.1 : -0.05)) * 10) / 10;
    await db.bodyMeasurement.create({
      data: {
        userId: user.id,
        localDate: toDbDate(date),
        weightKg: weight,
        waistCm: i % 7 === 0 ? Math.round((91 + i * 0.05) * 10) / 10 : null,
        bodyFatPct: i === 21 ? 18.5 : i === 0 ? 18 : null,
        bodyFatSource: i === 21 || i === 0 ? "smart_scale" : null,
        note: "Синтетические демо-данные",
      },
    });
    await recordActivity(db, user.id, date, "measurement");
  }
  await recalculateTargets(db, user.id, addDays(today, -21));

  // Синтетический дневник: вчера и сегодня.
  const foods = await db.foodProduct.findMany({ where: { externalKey: { startsWith: "ref:" } } });
  const byKey = new Map(foods.map((f) => [f.externalKey!.slice(4), f]));
  const plan: [number, "breakfast" | "lunch" | "dinner" | "snack" | "drink", string, number, WeightState, string][] = [
    [-1, "breakfast", "oats_rolled", 70, "raw", "08:30"],
    [-1, "breakfast", "banana", 120, "as_sold", "08:30"],
    [-1, "lunch", "chicken_breast_cooked", 200, "cooked", "13:30"],
    [-1, "lunch", "rice_white_dry", 240, "cooked", "13:30"],
    [-1, "dinner", "salmon_raw", 180, "raw", "19:30"],
    [-1, "dinner", "potato_raw", 250, "raw", "19:30"],
    [-1, "snack", "greek_yogurt_2", 200, "as_sold", "16:30"],
    [0, "breakfast", "egg_whole", 150, "as_sold", "08:15"],
    [0, "breakfast", "bread_whole_wheat", 60, "as_sold", "08:15"],
    [0, "drink", "cappuccino_nosugar", 250, "as_sold", "08:20"],
  ];
  for (const [offset, mealType, key, grams, weightState, time] of plan) {
    const f = byKey.get(key);
    if (!f) continue;
    const date = addDays(today, offset);
    const meal = await db.meal.upsert({
      where: { userId_localDate_type: { userId: user.id, localDate: toDbDate(date), type: mealType } },
      create: { userId: user.id, localDate: toDbDate(date), type: mealType },
      update: {},
    });
    const n = nutrientsForPortion(
      { kcal: f.kcal100, proteinG: f.protein100, fatG: f.fat100, carbsG: f.carbs100 },
      gramsInProductBasis(grams, weightState, f.state as WeightState, f.cookedYield),
    );
    await db.mealItem.create({
      data: {
        mealId: meal.id,
        userId: user.id,
        foodId: f.id,
        name: f.nameRu,
        grams,
        weightState,
        ...n,
        kcal100: f.kcal100,
        protein100: f.protein100,
        fat100: f.fat100,
        carbs100: f.carbs100,
        productState: f.state,
        cookedYield: f.cookedYield,
        source: "reference",
        eatenAt: eatenAtUtc(date, time, DEMO_TZ),
      },
    });
    await recordActivity(db, user.id, date, "meal");
  }
  return user;
}
