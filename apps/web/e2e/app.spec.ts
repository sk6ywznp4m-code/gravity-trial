import { expect, openAsTelegramUser, test } from "./fixtures";

const USER = { id: 424242, first_name: "Иван", language_code: "ru" };

test.describe.serial("FORM AI — этап 1", () => {
  test("вход через Telegram, согласия, анкета и расчёт нормы", async ({ page }) => {
    await openAsTelegramUser(page, USER);

    // Согласия: продолжить нельзя без обязательных пунктов
    await expect(page.getByTestId("consent-step")).toBeVisible();
    await expect(page.getByTestId("consent-continue")).toBeDisabled();
    await page.getByTestId("consent-age").click();
    await page.getByTestId("consent-terms").click();
    await page.getByTestId("consent-privacy").click();
    await page.getByTestId("consent-health").click();
    await page.getByTestId("consent-continue").click();

    // Анкета: демо-профиль из ТЗ
    await expect(page.getByTestId("onboarding")).toBeVisible();
    await page.getByTestId("ob-name").fill("Иван");
    await page.getByTestId("ob-next").click();
    await page.getByTestId("goal-recomposition").click();
    await page.getByTestId("ob-next").click();
    await page.getByTestId("sex-male").click();
    await page.getByTestId("ob-age").fill("34");
    await page.getByTestId("ob-height").fill("192");
    await page.getByTestId("ob-weight").fill("89");
    await page.getByTestId("ob-waist").fill("92");
    await page.getByTestId("ob-next").click();
    await page.getByTestId("ob-next").click(); // целевые — необязательно
    await page.getByTestId("level-returning").click();
    await page.getByTestId("job-sedentary").click();
    await page.getByLabel(/Шагов/).fill("8000").catch(async () => {
      await page.locator("input").nth(0).fill("8000");
    });
    await page.getByTestId("ob-next").click();
    await page.getByTestId("perweek-3").click();
    await page.getByTestId("ob-next").click();
    await page.getByTestId("ob-next").click(); // питание
    await page.getByTestId("health-lower_back_discomfort").click();
    await page.getByTestId("ob-finish").click();

    // Результат рассчитан кодом на сервере (Миффлин — Сан Жеор)
    await expect(page.getByTestId("plan-result")).toBeVisible();
    await expect(page.getByTestId("result-kcal")).toHaveText(/2\s?710/);
    await page.getByTestId("result-go").click();
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await expect(page.getByTestId("greeting")).toContainText("Иван");
    await expect(page.getByTestId("calorie-ring")).toContainText(/2\s?710/);
  });

  test("дневник: добавить, изменить граммовку, удалить — итоги пересчитываются", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/nutrition");
    await expect(page.getByTestId("nutrition-screen")).toBeVisible();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("0");

    await page.getByTestId("add-lunch").click();
    await page.getByTestId("food-search").fill("куриная грудка запеч");
    await page.getByTestId("food-row").first().click();
    await page.getByTestId("portion-grams").fill("200");
    await expect(page.getByTestId("portion-total")).toContainText("330");
    await page.getByTestId("portion-add").click();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("330");

    // Изменение граммовки
    await page.getByTestId("meal-lunch").getByTestId("diary-item").click();
    await page.getByTestId("edit-grams").fill("100");
    await page.getByTestId("edit-save").click();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("165");

    // Ручная запись
    await page.getByTestId("add-dinner").click();
    await page.getByTestId("addtab-manual").click();
    await page.getByTestId("manual-name").fill("Домашний суп");
    await page.getByTestId("manual-grams").fill("300");
    await page.getByTestId("manual-kcal").fill("210");
    await page.getByTestId("manual-add").click();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("375");

    // Данные сохраняются после перезапуска приложения
    await page.reload();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("375");

    // Удаление
    await page.getByTestId("meal-dinner").getByTestId("diary-item").click();
    await page.getByTestId("edit-delete").click();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("165");

    // Главная отражает изменения
    await page.getByTestId("tab-home").click();
    await expect(page.getByTestId("calorie-ring")).toContainText("165");
  });

  test("свой продукт с упаковки", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/nutrition");
    await page.getByTestId("add-snack").click();
    await page.getByTestId("food-search").fill("батончик");
    await page.getByTestId("create-product-open").click();
    await page.getByTestId("product-name").fill("Батончик E2E");
    await page.getByTestId("product-kcal").fill("400");
    await page.getByTestId("product-p").fill("30");
    await page.getByTestId("product-save").click();
    await expect(page.getByTestId("portion-editor")).toContainText("Батончик E2E");
    await page.getByTestId("portion-grams").fill("50");
    await page.getByTestId("portion-add").click();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText("365");
  });

  test("замер веса и ручная норма", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/progress");
    await page.getByTestId("add-measurement").click();
    await page.getByTestId("m-weight").fill("88,4");
    await page.getByTestId("m-save").click();
    await expect(page.getByTestId("progress-current")).toHaveText(/88,4|88\.4/);

    await page.goto("/#/settings/targets");
    await expect(page.getByTestId("targets-screen")).toBeVisible();
    await page.getByTestId("t-kcal").fill("1300");
    await page.getByTestId("t-save").click();
    await expect(page.getByTestId("target-warning").first()).toBeVisible();
    await page.getByTestId("t-kcal").fill("2600");
    await page.getByTestId("t-p").fill("180");
    await page.getByTestId("t-save").click();
    await page.goto("/#/home");
    await expect(page.getByTestId("calorie-ring")).toContainText(/2\s?600/);
  });

  test("настройки: светлая тема и отключение анимаций сохраняются", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/settings");
    await page.getByRole("tab", { name: "Светлая" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByTestId("toggle-animations").click();
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("подделанная initData отклоняется", async ({ page }) => {
    await page.route("https://telegram.org/**", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
    await page.addInitScript(() => {
      (window as unknown as { Telegram: unknown }).Telegram = {
        WebApp: {
          initData: `user=${encodeURIComponent(JSON.stringify({ id: 1, first_name: "Hacker" }))}&auth_date=${Math.floor(Date.now() / 1000)}&hash=${"a".repeat(64)}`,
          initDataUnsafe: {},
          platform: "ios",
          isVersionAtLeast: () => true,
          ready() {},
          expand() {},
          BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
          HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} },
        },
      };
    });
    await page.goto("/");
    await expect(page.getByText("Откройте приложение через Telegram-бота")).toBeVisible();
    await expect(page.getByTestId("home-screen")).toHaveCount(0);
  });

  test("DEV: демо-пользователь", async ({ page }) => {
    await page.route("https://telegram.org/**", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
    await page.goto("/");
    await page.getByTestId("dev-login").click();
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await expect(page.getByTestId("greeting")).toContainText("Алексей");
    await expect(page.getByTestId("metric-fatmass")).toContainText("Расчёт");
    await page.getByTestId("tab-workouts").click();
    await expect(page.getByTestId("workouts-screen")).toContainText("Дискомфорт в пояснице");
  });
});
