-- Ограничения целостности, которые Prisma не выражает в схеме.
ALTER TABLE "meal_items"
  ADD CONSTRAINT "meal_items_grams_positive" CHECK ("grams" > 0),
  ADD CONSTRAINT "meal_items_nutrients_non_negative" CHECK ("kcal" >= 0 AND "protein_g" >= 0 AND "fat_g" >= 0 AND "carbs_g" >= 0);

ALTER TABLE "food_products"
  ADD CONSTRAINT "food_products_per100_range" CHECK (
    "kcal_100" >= 0 AND "kcal_100" <= 950
    AND "protein_100" >= 0 AND "fat_100" >= 0 AND "carbs_100" >= 0
    AND ("protein_100" + "fat_100" + "carbs_100") <= 100.5
  ),
  ADD CONSTRAINT "food_products_cooked_yield_range" CHECK ("cooked_yield" IS NULL OR ("cooked_yield" > 0 AND "cooked_yield" <= 5));

ALTER TABLE "nutrition_targets"
  ADD CONSTRAINT "nutrition_targets_ranges" CHECK ("kcal" BETWEEN 800 AND 7000 AND "protein_g" >= 0 AND "fat_g" >= 0 AND "carbs_g" >= 0);

ALTER TABLE "body_measurements"
  ADD CONSTRAINT "body_measurements_ranges" CHECK (
    ("weight_kg" IS NULL OR "weight_kg" BETWEEN 30 AND 350)
    AND ("body_fat_pct" IS NULL OR "body_fat_pct" BETWEEN 3 AND 60)
  );

-- Демо-пользователи (DEV) не имеют Telegram id; реальные Telegram id всегда положительные.
ALTER TABLE "users"
  ADD CONSTRAINT "users_demo_no_telegram" CHECK (NOT "is_demo" OR "telegram_id" IS NULL),
  ADD CONSTRAINT "users_telegram_id_positive" CHECK ("telegram_id" IS NULL OR "telegram_id" > 0);
