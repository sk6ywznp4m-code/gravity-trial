import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// Локально переменные берутся из корневого .env; на Railway — из окружения сервиса.
config({ path: "../../.env", quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
