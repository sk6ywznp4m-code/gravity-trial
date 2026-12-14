-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "exercise_figure" TEXT NOT NULL DEFAULT 'auto';

-- Допустимые значения фигуры в иллюстрациях упражнений.
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_exercise_figure_check" CHECK ("exercise_figure" IN ('auto', 'male', 'female'));
