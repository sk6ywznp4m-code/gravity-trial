import { expect, openAsTelegramUser, test } from "./fixtures";

const USER = { id: 424242, first_name: "Иван", language_code: "ru" };

test.describe.serial("Fit AI — этапы 1–4б", () => {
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

    // Этап 4е: обучение по кнопкам при первом запуске
    await expect(page.getByTestId("tour-step-welcome")).toBeVisible();
    await page.getByTestId("tour-next").click();
    await expect(page.getByTestId("tour-step-calories")).toBeVisible();
    await page.getByTestId("tour-next").click();
    await expect(page.getByTestId("tour-step-nutrition")).toBeVisible();
    await page.getByTestId("tour-back").click();
    await expect(page.getByTestId("tour-step-calories")).toBeVisible();
    for (const step of ["nutrition", "workouts", "progress", "coach", "settings", "done"]) {
      await page.getByTestId("tour-next").click();
      await expect(page.getByTestId(`tour-step-${step}`)).toBeVisible();
    }
    await page.getByTestId("tour-next").click();
    await expect(page.getByTestId("tour")).toHaveCount(0);
    // Отметка сохранена на сервере: после перезагрузки ни обучения, ни «Что нового»
    await page.reload();
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await page.waitForTimeout(900);
    await expect(page.getByTestId("tour")).toHaveCount(0);
    await expect(page.getByTestId("whats-new")).toHaveCount(0);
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

  test("вода: быстрые кнопки, своё количество, отмена, норма, карточка на главной", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/nutrition");
    const card = page.getByTestId("water-card-full");
    await expect(card.getByTestId("water-total")).toContainText(/^0 из [\d,]+ л$/);
    await card.getByTestId("water-add-250").click();
    await card.getByTestId("water-add-500").click();
    await expect(card.getByTestId("water-total")).toContainText(/^0,75 из/);
    await expect(card.getByTestId("water-entries").locator("li")).toHaveCount(2);

    // Своё количество
    await card.getByTestId("water-custom").click();
    await page.getByTestId("water-custom-input").fill("5");
    await expect(page.getByTestId("water-custom-save")).toBeDisabled();
    await page.getByTestId("water-custom-input").fill("120");
    await page.getByTestId("water-custom-save").click();
    await expect(card.getByTestId("water-total")).toContainText(/^0,87 из/);

    // Отмена последней записи
    await card.getByTestId("water-undo").click();
    await expect(card.getByTestId("water-total")).toContainText(/^0,75 из/);

    // Пояснение нормы с оговоркой о врачах
    await card.getByTestId("water-how").click();
    await expect(page.getByTestId("water-how-text")).toContainText("30 мл");
    await expect(page.getByTestId("water-how-text")).toContainText("врач");

    // Сохраняется и видна на главной; карточку на главной можно скрыть
    await page.reload();
    await expect(page.getByTestId("water-card-full").getByTestId("water-total")).toContainText(/^0,75 из/);
    await page.getByTestId("tab-home").click();
    await expect(page.getByTestId("water-card").getByTestId("water-total")).toContainText(/^0,75 из/);
    await openAsTelegramUser(page, USER, "#/settings");
    await Promise.all([page.waitForResponse((r) => r.url().includes("/me/preferences")), page.getByTestId("toggle-water").click()]);
    await openAsTelegramUser(page, USER, "#/");
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await expect(page.getByTestId("water-card")).toHaveCount(0);
    await openAsTelegramUser(page, USER, "#/settings");
    await Promise.all([page.waitForResponse((r) => r.url().includes("/me/preferences")), page.getByTestId("toggle-water").click()]);
  });

  test("замер веса и ручная норма", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/progress");
    await page.getByTestId("add-measurement").click();
    await page.getByTestId("m-weight").fill("88,4");
    await page.getByTestId("m-save").click();
    await expect(page.getByTestId("progress-current")).toHaveText(/88,4|88\.4/);

    await page.goto("/#/settings/targets");
    await expect(page.getByTestId("targets-screen")).toBeVisible();
    // Ждём загрузки текущей нормы, иначе она может перезаписать ввод.
    await expect(page.getByTestId("t-kcal")).toHaveValue(/\d{4}/);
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

  test("ИИ: еда текстом → согласие → черновик → проверка граммов → дневник", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/nutrition");
    const before = Number((await page.getByTestId("diary-total-kcal").innerText()).replace(/\s/g, ""));
    await page.getByTestId("quick-text").click();
    // Без согласия на обработку ИИ запрос не отправляется
    await expect(page.getByTestId("ai-consent-sheet")).toBeVisible();
    // В тестовом режиме честно сказано, что ИИ ненастоящий и данные никуда не уходят
    await expect(page.getByTestId("ai-consent-lead")).toContainText("тестовый ИИ");
    await page.getByTestId("ai-consent-agree").click();
    await page.getByTestId("recognize-text-input").fill("яблоко 200 г");
    await page.getByTestId("recognize-text-submit").click();
    // Черновик: в дневник ещё ничего не записано
    await expect(page.getByTestId("recognition-sheet")).toBeVisible();
    await expect(page.getByTestId("recognition-item")).toHaveCount(1);
    await expect(page.getByTestId("recognition-total")).toContainText("104");
    await expect(page.getByTestId("diary-total-kcal")).toHaveText(String(before));
    await page.getByTestId("recognition-grams-0").fill("100");
    await expect(page.getByTestId("recognition-total")).toContainText("52");
    await page.getByTestId("recognition-save").click();
    await expect(page.getByTestId("recognition-sheet")).toBeHidden();
    await expect(page.getByTestId("diary-total-kcal")).toHaveText(String(before + 52));
  });

  test("ИИ: фото еды → черновик (тестовый ИИ помечен)", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/nutrition");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64");
    await page.getByTestId("photo-input").setInputFiles({ name: "meal.png", mimeType: "image/png", buffer: png });
    await expect(page.getByTestId("recognition-sheet")).toBeVisible();
    await expect(page.getByTestId("recognition-sheet")).toContainText("Тест");
    await expect(page.getByTestId("recognition-item")).toHaveCount(2);
  });

  test("ИИ: оценка тела по фото — отдельное согласие, черновик, сохранение в замеры по кнопке", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/progress");
    await page.getByTestId("body-photo-start").click();
    await expect(page.getByTestId("body-consent-sheet")).toContainText("не сохраняется");
    await page.getByTestId("body-consent-agree").click();
    await expect(page.getByTestId("body-tips-sheet")).toBeVisible();
    await page.getByTestId("body-view-side").click();
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64");
    await page.getByTestId("body-photo-input").setInputFiles({ name: "body.png", mimeType: "image/png", buffer: png });
    const sheet = page.getByTestId("body-result-sheet");
    await expect(sheet.getByTestId("body-fat-mid")).toContainText("19");
    await expect(sheet.getByTestId("body-fat-range")).toContainText("17–21");
    await expect(sheet).toContainText("Средний");
    await expect(sheet).toContainText("не медицинское заключение");
    await expect(sheet.getByTestId("body-focus")).toContainText("Спина");
    await expect(sheet).toContainText("Тест"); // тестовый ИИ помечен
    // Пока не нажата кнопка — в замерах ничего нет
    await sheet.getByTestId("body-save").click();
    await expect(sheet.getByTestId("body-save")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("measurement-row").filter({ hasText: "19%" })).toHaveCount(1);
    // Согласие на фото тела видно и отзывается в настройках
    await openAsTelegramUser(page, USER, "#/settings");
    await expect(page.getByTestId("toggle-body-photos")).toHaveAttribute("aria-checked", "true");
  });

  test("ИИ: черновик из бота открывается по ссылке", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/home");
    await expect(page.getByTestId("home-screen")).toBeVisible();
    const id = await page.evaluate(async () => {
      const r = await fetch("/v1/recognitions/text", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${sessionStorage.getItem("form.token")}` },
        body: JSON.stringify({ text: "банан; паста по-домашнему 300 г (спагетти 220 г + бекон 30 г + пармезан 20 г)" }),
      });
      return ((await r.json()) as { recognition: { id: string } }).recognition.id;
    });
    await page.goto(`/?recognition=${id}#/nutrition`);
    await expect(page.getByTestId("recognition-sheet")).toBeVisible();
    await expect(page.getByTestId("recognition-item").first()).toContainText("Банан");
    // Блюдо не из справочника посчитано по ингредиентам из справочника — состав виден
    await expect(page.getByTestId("recognition-item").nth(1)).toContainText("по составу из справочника");
    await expect(page.getByTestId("recognition-components-1")).toContainText("Паста");
    expect(page.url()).not.toContain("recognition=");
  });

  test("ИИ-тренер: вопрос и ответ сохраняются", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/coach");
    await expect(page.getByTestId("coach-screen")).toBeVisible();
    await page.getByTestId("coach-input").fill("Сколько белка мне нужно?");
    await page.getByTestId("coach-send").click();
    await expect(page.getByTestId("coach-msg-assistant")).toContainText("[DEV]");
    await page.reload();
    await expect(page.getByTestId("coach-msg-user")).toContainText("Сколько белка");
  });

  test("тренировки: программа, замена упражнения, подходы, завершение и итоги", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/workouts");
    await expect(page.getByTestId("workouts-screen")).toBeVisible();
    await expect(page.getByTestId("workout-next")).toContainText("Всё тело · A");
    await expect(page.getByTestId("program-days")).toBeVisible();

    // Техника: анимация упражнения, мышцы, смена фигуры М/Ж
    await page.getByTestId("exercise-thumb").first().click();
    const sheet = page.getByTestId("technique-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("technique-muscles")).toBeVisible();
    const frame = sheet.getByTestId("exercise-anim").first().locator("img").first();
    await expect(frame).toHaveAttribute("src", /_m_0\.webp$/);
    await expect.poll(() => frame.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    await sheet.getByRole("tab", { name: "Женщина" }).click();
    await expect(frame).toHaveAttribute("src", /_f_0\.webp$/);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    // Замена: только безопасные альтернативы того же типа
    const first = page.getByTestId("program-exercise").first();
    const before = await first.innerText();
    await page.getByTestId("swap-exercise").first().click();
    await expect(page.getByTestId("swap-sheet")).toBeVisible();
    const alt = page.getByTestId("alternative").first();
    await expect(alt.or(page.getByText("Подходящих замен нет."))).toBeVisible();
    if (await alt.count()) {
      await alt.click();
      await expect(page.getByText("Упражнение заменено")).toBeVisible();
      await expect(first).not.toHaveText(before);
    } else await page.keyboard.press("Escape");

    // Активная тренировка: подход → таймер отдыха → завершение
    await page.getByTestId("start-workout").click();
    await expect(page.getByTestId("active-workout")).toBeVisible();
    await page.getByTestId("set-done").first().click();
    await expect(page.getByTestId("set-done").first()).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("rest-timer")).toBeVisible();
    // После перезагрузки тренировка продолжается с теми же подходами
    await page.reload();
    await expect(page.getByTestId("active-workout")).toBeVisible();
    await expect(page.getByTestId("set-done").first()).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("finish-workout").click();
    await page.getByTestId("finish-confirm").click();
    await expect(page.getByTestId("workout-summary")).toContainText("Тренировка завершена");
    await expect(page.getByTestId("summary-kcal")).toContainText("уже учтены в норме");
    await page.getByTestId("summary-done").click();

    await expect(page.getByTestId("workout-history")).toContainText("Всё тело · A");
    await expect(page.getByTestId("workout-next")).toContainText("Всё тело · B");
    await page.getByTestId("tab-home").click();
    await expect(page.getByTestId("home-workout-week")).toContainText("1");
  });

  test("тренировки: своя программа, замена в группе мышц, разминка, таймер 2:30 со звонком, одинаковый вес", async ({ page }) => {
    // Счётчик звуков: звонок синтезируется Web Audio — считаем созданные генераторы
    await page.addInitScript(() => {
      const w = window as unknown as { __osc: number; AudioContext: typeof AudioContext };
      w.__osc = 0;
      const orig = w.AudioContext.prototype.createOscillator;
      w.AudioContext.prototype.createOscillator = function (this: AudioContext) {
        w.__osc++;
        return orig.call(this);
      };
    });
    await openAsTelegramUser(page, USER, "#/workouts");
    const dayA = page.getByTestId("program-day-A");
    await expect(dayA).toBeVisible();
    const countBefore = await dayA.getByTestId("program-exercise").count();
    const firstName = (await dayA.getByTestId("program-exercise").first().innerText()).split("\n")[0]!;

    // Своя программа: порядок, подходы, новое упражнение
    await page.getByTestId("edit-day-A").click();
    const editor = page.getByTestId("day-editor");
    await expect(editor).toBeVisible();
    await expect(page.getByTestId("edit-save")).toBeDisabled();
    await editor.getByTestId("edit-down").first().click();
    await editor.getByTestId("edit-sets").nth(1).fill("5");
    await page.getByTestId("edit-add").click();
    await expect(page.getByTestId("exercise-picker")).toBeVisible();
    await page.getByTestId("pick-group-core").click();
    await page.getByTestId("pick-exercise").first().click();
    await expect(editor.getByTestId("edit-exercise")).toHaveCount(countBefore + 1);
    await page.getByTestId("edit-save").click();
    await expect(page.getByText("Тренировка сохранена")).toBeVisible();
    await expect(dayA.getByTestId("program-exercise")).toHaveCount(countBefore + 1);
    await expect(dayA.getByTestId("program-exercise").nth(1)).toContainText(firstName);
    await expect(dayA.getByTestId("program-exercise").nth(1)).toContainText("5 ×");

    // Замена: вся группа мышц (тот же тип движения — первым)
    const legs = dayA.getByTestId("program-exercise").filter({ hasText: /Присед|Выпад|мост/ }).first();
    await legs.getByTestId("swap-exercise").click();
    await expect(page.getByTestId("swap-sheet")).toBeVisible();
    await expect(page.getByTestId("alternative").first()).toBeVisible();
    await expect(page.getByTestId("swap-group-title")).toContainText("Ноги и ягодицы");
    await page.keyboard.press("Escape");

    // Тренировка: разминка, таймер отдыха 2:30, ±15 с, звонок в конце
    await page.getByTestId("start-workout").click();
    await expect(page.getByTestId("active-workout")).toBeVisible();
    await expect(page.getByTestId("warmup")).toContainText("Разминка");
    await page.getByTestId("warmup-cardio").click();
    await expect(page.getByTestId("warmup")).toContainText("выполнено 1 из");
    await expect(page.getByTestId("rest-setting")).toContainText("2:30");

    const card = page.getByTestId("workout-exercise").filter({ has: page.getByTestId("set-weight") }).first();
    if (await card.count()) {
      // Разминочные подходы появляются от рабочего веса; «одинаковый вес» — во все подходы
      await card.getByTestId("set-weight").first().fill("60");
      await card.getByTestId("set-reps").first().click();
      await expect(card.getByTestId("warmup-sets")).toBeVisible();
      await card.getByTestId("align-weights").click();
      const weights = card.getByTestId("set-weight");
      for (let i = 0; i < (await weights.count()); i++) await expect(weights.nth(i)).toHaveValue("60");
    }

    await page.getByTestId("set-done").first().click();
    await expect(page.getByTestId("rest-timer")).toBeVisible();
    await expect(page.getByTestId("rest-left")).toHaveText(/^2:(2\d|30)$/);
    await page.getByTestId("rest-plus").click();
    await expect(page.getByTestId("rest-left")).toHaveText(/^2:(3\d|4\d)$/);
    const before = await page.evaluate(() => (window as unknown as { __osc: number }).__osc);
    for (let i = 0; i < 12; i++) await page.getByTestId("rest-minus").click();
    await expect(page.getByTestId("rest-timer")).toBeHidden({ timeout: 5000 });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __osc: number }).__osc)).toBeGreaterThan(before);

    // Длительность отдыха меняется и сохраняется
    await page.getByTestId("rest-setting").click();
    await page.getByTestId("rest-option-90").click();
    await expect(page.getByTestId("rest-setting")).toContainText("1:30");
    await page.reload();
    await expect(page.getByTestId("rest-setting")).toContainText("1:30");
    await page.getByTestId("rest-setting").click();
    await page.getByTestId("rest-option-150").click();
    await expect(page.getByTestId("rest-setting")).toContainText("2:30");

    // Отменяем тренировку, чтобы не влиять на следующие сценарии
    await page.getByTestId("discard-workout").click();
    await page.getByTestId("discard-confirm").click();
    await expect(page.getByTestId("workouts-screen")).toBeVisible();
  });

  test("напоминания: своё время тренировки, тихие часы, сохранение", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/settings");
    await page.getByTestId("open-reminders").click();
    await expect(page.getByTestId("reminders-screen")).toBeVisible();
    await expect(page.getByTestId("reminders-master")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("rem-motivation-time")).toHaveValue("08:00");
    await expect(page.getByTestId("rem-nutrition-time")).toHaveValue("20:00");

    // Время в тихие часы — предупреждение
    await page.getByTestId("rem-workout-time").fill("23:15");
    await expect(page.getByTestId("rem-quiet-warning")).toContainText("Тренировка");
    await page.getByTestId("rem-workout-time").fill("19:15");
    await expect(page.getByTestId("rem-quiet-warning")).toHaveCount(0);

    await page.getByTestId("rem-weigh-day-sun").click();
    await page.getByTestId("rem-nutrition-toggle").click();
    await page.getByTestId("rem-save").click();
    await expect(page.getByText("Напоминания сохранены")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("reminders-screen")).toBeVisible();
    await expect(page.getByTestId("rem-workout-time")).toHaveValue("19:15");
    await expect(page.getByTestId("rem-weigh-day-sun")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("rem-nutrition-toggle")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("rem-nutrition-time")).toHaveCount(0);
  });

  test("дни тренировок: вт/чт/сб вместо пн/ср/пт — программа сохраняется", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/workouts");
    await expect(page.getByTestId("program-schedule")).toHaveText(/Пн.*Ср.*Пт/);
    await page.getByTestId("edit-schedule").click();
    await expect(page.getByTestId("schedule-sheet")).toBeVisible();
    await expect(page.getByTestId("schedule-save")).toBeDisabled();
    for (const d of ["mon", "wed", "fri", "tue", "thu", "sat"]) await page.getByTestId(`schedule-day-${d}`).click();
    await expect(page.getByTestId("schedule-count")).toContainText("3");
    await expect(page.getByTestId("schedule-note")).toContainText("Упражнения остаются прежними");
    await page.getByTestId("schedule-save").click();
    await expect(page.getByText("Расписание обновлено")).toBeVisible();
    await expect(page.getByTestId("program-schedule")).toHaveText(/Вт.*Чт.*Сб/);
    await page.reload();
    await expect(page.getByTestId("program-schedule")).toHaveText(/Вт.*Чт.*Сб/);
  });

  test("цели: предложение на срок, согласование, план по этапам, награда с салютом", async ({ page }) => {
    await openAsTelegramUser(page, USER);
    await expect(page.getByTestId("home-goal")).toBeVisible();
    await expect(page.getByTestId("goal-hero")).toBeVisible();
    await expect(page.getByTestId("hero-me")).toBeAttached();
    await expect(page.getByTestId("home-short-goals")).toBeVisible();
    await expect(page.getByTestId("ring-day")).toBeVisible();
    await page.getByTestId("home-goal").click();
    await expect(page.getByTestId("goal-empty")).toBeVisible();
    await page.getByTestId("goal-new").click();

    // Месяц: 4 этапа в плане
    await expect(page.getByTestId("goal-new-screen")).toBeVisible();
    await page.getByTestId("horizon-month").click();
    await expect(page.getByTestId("goal-preview").locator("> div")).toHaveCount(4);
    await expect(page.getByTestId("goal-workouts-value")).toHaveText("3");
    await page.getByTestId("goal-agree").click();
    await expect(page.getByTestId("goal-active")).toContainText("Цель на месяц");
    await expect(page.getByTestId("goal-plan").locator('[data-testid^="milestone-"]')).toHaveCount(4);
    await expect(page.getByTestId("milestone-0")).toContainText("Сейчас");

    // Неделя с 1 тренировкой и силой «на текущем уровне» — уже выполнена (тренировка сегодня была)
    await page.getByTestId("goal-change").click();
    await page.getByTestId("horizon-week").click();
    await expect(page.getByTestId("goal-preview").locator("> div")).toHaveCount(7);
    await page.getByTestId("goal-workouts-minus").click();
    await page.getByTestId("goal-workouts-minus").click();
    await expect(page.getByTestId("goal-workouts-value")).toHaveText("1");
    const minus = page.locator('[data-testid^="goal-lift-"][data-testid$="-minus"]');
    for (let i = 0; i < (await minus.count()); i++) {
      const b = minus.nth(i);
      for (let k = 0; k < 20 && (await b.isEnabled()); k++) await b.click();
    }
    await page.getByTestId("goal-agree").click();
    await expect(page.getByText("Цель выполнена!")).toBeVisible();
    await page.getByTestId("claim-goal").click();
    await expect(page.getByTestId("celebration")).toContainText("+400 XP");
    await page.getByTestId("celebration").click();
    await expect(page.getByTestId("celebration")).toHaveCount(0);
    await expect(page.getByTestId("reward-goal")).toHaveCount(0);
  });

  test("новости: блок на главной, лента по темам, только на своём языке, видео во встроенном плеере", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/home");
    const home = page.getByTestId("home-news");
    await expect(home).toBeVisible();
    await expect(home.getByTestId("news-item")).toHaveCount(3);
    await page.getByTestId("home-news-all").click();

    await expect(page.getByTestId("news-screen")).toBeVisible();
    const items = page.getByTestId("news-item");
    await expect(items).toHaveCount(4);
    await page.getByTestId("news-topic-hockey").click();
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("хоккейный клуб");
    await page.getByTestId("news-topic-all").click();
    await expect(items).toHaveCount(4);

    await page.getByTestId("news-own-language").click();
    await expect(items).toHaveCount(3);
    await expect(page.getByText("Test video: squat technique")).toHaveCount(0);
    await page.getByTestId("news-own-language").click();

    await page.getByText("Test video: squat technique").click();
    const video = page.getByTestId("news-video");
    await expect(video).toBeVisible();
    await expect(video.locator("iframe")).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  });

  test("маршрут: запись с GPS, километровая отметка, возврат к старту, сохранение на устройстве", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    const at = (i: number) => ({ latitude: 55.75 + i * 0.001, longitude: 37.6, accuracy: 45 });
    await context.setGeolocation(at(0));
    await openAsTelegramUser(page, USER, "#/workouts");
    await page.getByTestId("open-route").click();
    await expect(page.getByTestId("route-screen")).toBeVisible();
    await page.getByRole("tab", { name: "Велосипед" }).click();
    await page.getByTestId("route-start").click();
    await expect(page.getByTestId("route-map")).toBeVisible();

    // ~1,2 км на север: 11 шагов по ~111 м
    for (let i = 1; i <= 11; i++) {
      await page.waitForTimeout(1100);
      await context.setGeolocation(at(i));
    }
    await expect(page.getByTestId("route-distance")).toContainText(/1,[01]\d/, { timeout: 5000 });
    await expect(page.getByTestId("route-km-marker")).toHaveCount(1);

    await page.getByTestId("route-back-toggle").click();
    await expect(page.getByTestId("route-backtrack")).toContainText("на юг");
    await expect(page.getByTestId("route-back-straight")).toContainText("км");

    // Пауза: перемещение во время паузы не добавляет расстояния
    await page.getByTestId("route-pause").click();
    const paused = (await page.getByTestId("route-distance").textContent()) ?? "";
    await context.setGeolocation(at(20));
    await page.waitForTimeout(800);
    await expect(page.getByTestId("route-distance")).toHaveText(paused);

    // После перезагрузки запись продолжается
    await page.reload();
    await expect(page.getByTestId("route-resume")).toBeVisible();
    await expect(page.getByTestId("route-distance")).toHaveText(paused);

    await page.getByTestId("route-finish").click();
    await page.getByTestId("route-finish-save").click();
    const summary = page.getByTestId("route-summary");
    await expect(summary).toBeVisible();
    await expect(summary).toContainText("1-й км");
    await page.getByTestId("route-summary-close").click();
    await expect(page.getByTestId("route-history-item")).toHaveCount(1);
  });

  test("помощь: «Что нового» и повтор обучения из настроек", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/settings");
    await page.getByTestId("open-whats-new").click();
    await expect(page.getByTestId("whats-new")).toBeVisible();
    await expect(page.getByTestId("whats-new-route")).toContainText("Запись маршрута");
    await page.getByTestId("whats-new-close").click();
    await expect(page.getByTestId("whats-new")).toHaveCount(0);

    await page.getByTestId("replay-tour").click();
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await expect(page.getByTestId("tour-step-welcome")).toBeVisible();
    await page.getByTestId("tour-skip").click();
    await expect(page.getByTestId("tour")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await page.waitForTimeout(900);
    await expect(page.getByTestId("tour")).toHaveCount(0);
  });

  test("админ-панель: статистика использования, пользователи, лимиты ИИ", async ({ page }) => {
    await openAsTelegramUser(page, USER, "#/settings");
    await page.getByTestId("open-admin").click();
    await expect(page.getByTestId("admin-screen")).toBeVisible();
    // Предыдущие сценарии этого пользователя уже записали время и экраны
    await expect(page.getByTestId("kpi-dau")).toContainText("1");
    await expect(page.getByTestId("chart-active")).toBeVisible();
    await expect(page.getByTestId("admin-screens")).toContainText("Питание");
    await expect(page.getByTestId("admin-features")).toContainText("Записей воды");
    await page.getByTestId("admin-period-7").click();
    await expect(page.getByTestId("admin-retention")).toContainText("D7");

    await page.getByRole("tab", { name: "Пользователи" }).click();
    await expect(page.getByTestId("admin-user-row").first()).toBeVisible();
    await page.getByTestId("admin-search").fill("424242");
    await expect(page.getByTestId("admin-user-row")).toHaveCount(1);
    await page.getByTestId("admin-user-row").click();
    const sheet = page.getByTestId("admin-user-sheet");
    await expect(sheet).toContainText("ID 424242");
    await expect(sheet.getByTestId("admin-user-features")).toContainText("Записей еды");
    await expect(sheet).toContainText("ADMIN_TELEGRAM_IDS"); // свои права из переменной не снять
    await expect(sheet.getByTestId("admin-block")).toHaveCount(0); // себя не заблокировать
    await page.keyboard.press("Escape");

    await page.getByRole("tab", { name: "Управление" }).click();
    await page.getByTestId("admin-limit-body").fill("5");
    await Promise.all([page.waitForResponse((r) => r.url().includes("/admin/settings/ai-limits") && r.ok()), page.getByTestId("admin-limits-save").click()]);
    await page.reload();
    await page.getByRole("tab", { name: "Управление" }).click();
    await expect(page.getByTestId("admin-limit-body")).toHaveValue("5");
    await page.getByTestId("admin-limit-body").fill("");
    await Promise.all([page.waitForResponse((r) => r.url().includes("/admin/settings/ai-limits") && r.ok()), page.getByTestId("admin-limits-save").click()]);
  });

  test("админ-панель недоступна обычному пользователю", async ({ page }) => {
    await page.route("https://telegram.org/**", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
    await page.goto("/");
    await page.getByTestId("dev-login").click();
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await page.goto("/#/settings");
    await expect(page.getByTestId("settings-screen")).toBeVisible();
    await expect(page.getByTestId("open-admin")).toHaveCount(0);
    await page.goto("/#/admin");
    await expect(page.getByTestId("admin-screen")).toHaveCount(0);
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
    // Демо-профиль с дискомфортом в пояснице: осевая нагрузка не назначается
    await expect(page.getByTestId("excluded-list")).toContainText("Становая тяга — поясница");
    await expect(page.getByTestId("program-days")).not.toContainText("Становая тяга");

    // Упражнение с весом: разминочные подходы от рабочего веса и «одинаковый вес» во все подходы
    await page.getByTestId("start-workout").click();
    await expect(page.getByTestId("active-workout")).toBeVisible();
    const card = page.getByTestId("workout-exercise").filter({ has: page.getByTestId("set-weight") }).first();
    await card.getByTestId("set-weight").first().fill("60");
    await card.getByTestId("set-reps").first().click();
    await expect(card.getByTestId("warmup-sets")).toBeVisible();
    await expect(card.getByTestId("warmup-set").first()).toContainText("×");
    await card.getByTestId("align-weights").click();
    const weights = card.getByTestId("set-weight");
    const n = await weights.count();
    expect(n).toBeGreaterThan(1);
    for (let i = 0; i < n; i++) await expect(weights.nth(i)).toHaveValue("60");
    await page.getByTestId("discard-workout").click();
    await page.getByTestId("discard-confirm").click();
  });
});
