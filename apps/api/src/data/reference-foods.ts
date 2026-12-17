/**
 * Базовый справочник продуктов (этап 1).
 *
 * Значения на 100 г — типовые справочные данные, округлённые; для большинства продуктов
 * ориентир — USDA FoodData Central (SR Legacy). Готовые блюда (борщ, пельмени, пицца)
 * — усреднённые оценки, они сильно зависят от рецепта.
 *
 * Все позиции заведены с is_verified = false: перед коммерческим запуском справочник
 * должен пройти сверку с USDA FDC / Open Food Facts через административную панель (этап 5).
 * Подключение USDA API — этап 2 (см. ROADMAP.md).
 *
 * Формат: [key, nameRu, nameEn, kcal, protein, fat, carbs, state, cookedYield?]
 */
export type RefFood = [string, string, string, number, number, number, number, "raw" | "cooked" | "as_sold", number?];

export const REFERENCE_FOODS: RefFood[] = [
  // Мясо, птица, рыба
  ["chicken_breast_raw", "Куриная грудка (сырая)", "Chicken breast, raw", 120, 22.5, 2.6, 0, "raw", 0.75],
  ["chicken_breast_cooked", "Куриная грудка (запечённая/отварная)", "Chicken breast, cooked", 165, 31, 3.6, 0, "cooked"],
  ["chicken_thigh_raw", "Куриное бедро без кожи (сырое)", "Chicken thigh, skinless, raw", 121, 19.7, 4.1, 0, "raw", 0.72],
  ["turkey_breast_raw", "Индейка, грудка (сырая)", "Turkey breast, raw", 114, 23.7, 1.5, 0.1, "raw", 0.75],
  ["beef_ground_90_raw", "Говяжий фарш 90/10 (сырой)", "Ground beef 90% lean, raw", 176, 20, 10, 0, "raw", 0.75],
  ["beef_steak_raw", "Говядина, вырезка (сырая)", "Beef tenderloin, raw", 158, 20.8, 8.2, 0, "raw", 0.72],
  ["pork_loin_raw", "Свинина, корейка (сырая)", "Pork loin, raw", 143, 21.4, 5.7, 0, "raw", 0.75],
  ["salmon_raw", "Лосось атлантический (сырой)", "Atlantic salmon, raw", 208, 20.4, 13.4, 0, "raw", 0.8],
  ["cod_raw", "Треска (сырая)", "Cod, raw", 82, 17.8, 0.7, 0, "raw", 0.8],
  ["tuna_canned_water", "Тунец консервированный в собственном соку", "Tuna, canned in water", 116, 25.5, 0.8, 0, "as_sold"],
  ["shrimp_raw", "Креветки (сырые)", "Shrimp, raw", 85, 20.1, 0.5, 0, "raw", 0.85],
  // Яйца и молочные продукты
  ["egg_whole", "Яйцо куриное (без скорлупы, ~50 г)", "Egg, whole", 143, 12.6, 9.5, 0.7, "as_sold"],
  ["egg_white", "Яичный белок", "Egg white", 52, 10.9, 0.2, 0.7, "as_sold"],
  ["cottage_cheese_5", "Творог 5 %", "Cottage cheese 5%", 121, 17.2, 5, 1.8, "as_sold"],
  ["cottage_cheese_0", "Творог обезжиренный", "Cottage cheese, fat-free", 71, 16.5, 0.6, 1.3, "as_sold"],
  ["greek_yogurt_2", "Греческий йогурт 2 %", "Greek yogurt 2%", 73, 10, 2, 3.9, "as_sold"],
  ["kefir_1", "Кефир 1 %", "Kefir 1%", 40, 3, 1, 4, "as_sold"],
  ["milk_2_5", "Молоко 2,5 %", "Milk 2.5%", 52, 2.8, 2.5, 4.7, "as_sold"],
  ["cheese_hard", "Сыр твёрдый (в среднем)", "Hard cheese, average", 356, 24, 28, 0.5, "as_sold"],
  ["mozzarella", "Моцарелла", "Mozzarella", 280, 28, 17, 3, "as_sold"],
  ["sour_cream_15", "Сметана 15 %", "Sour cream 15%", 158, 2.6, 15, 3, "as_sold"],
  ["butter", "Масло сливочное 82 %", "Butter", 717, 0.9, 81.1, 0.1, "as_sold"],
  // Масла и соусы
  ["olive_oil", "Масло оливковое", "Olive oil", 884, 0, 100, 0, "as_sold"],
  ["sunflower_oil", "Масло подсолнечное", "Sunflower oil", 884, 0, 100, 0, "as_sold"],
  ["mayonnaise", "Майонез", "Mayonnaise", 680, 1, 75, 0.6, "as_sold"],
  ["ketchup", "Кетчуп", "Ketchup", 101, 1, 0.1, 27.4, "as_sold"],
  ["hummus", "Хумус", "Hummus", 166, 7.9, 9.6, 14.3, "as_sold"],
  // Крупы, хлеб, гарниры
  ["rice_white_dry", "Рис белый (сухой)", "White rice, dry", 365, 7.1, 0.7, 80, "raw", 3],
  ["rice_white_cooked", "Рис белый отварной", "White rice, cooked", 130, 2.7, 0.3, 28.2, "cooked"],
  ["buckwheat_dry", "Гречка (сухая)", "Buckwheat groats, dry", 343, 13.3, 3.4, 71.5, "raw", 2.7],
  ["oats_rolled", "Овсяные хлопья", "Rolled oats", 379, 13.2, 6.5, 67.7, "raw", 3],
  ["pasta_dry", "Макароны из твёрдых сортов (сухие)", "Pasta, dry", 371, 13, 1.5, 74.7, "raw", 2.4],
  ["potato_raw", "Картофель (сырой)", "Potato, raw", 77, 2, 0.1, 17.5, "raw", 1],
  ["sweet_potato_raw", "Батат (сырой)", "Sweet potato, raw", 86, 1.6, 0.1, 20.1, "raw", 1],
  ["bread_white", "Хлеб пшеничный", "White bread", 265, 9, 3.2, 49, "as_sold"],
  ["bread_whole_wheat", "Хлеб цельнозерновой", "Whole wheat bread", 252, 12.5, 3.5, 42.7, "as_sold"],
  ["lentils_dry", "Чечевица (сухая)", "Lentils, dry", 352, 24.6, 1.1, 63.4, "raw", 2.5],
  ["chickpeas_dry", "Нут (сухой)", "Chickpeas, dry", 378, 20.5, 6, 63, "raw", 2.4],
  ["granola", "Гранола", "Granola", 471, 10, 20, 64, "as_sold"],
  ["cornflakes", "Кукурузные хлопья", "Corn flakes", 357, 7.5, 0.4, 84, "as_sold"],
  // Фрукты и ягоды
  ["banana", "Банан", "Banana", 89, 1.1, 0.3, 22.8, "as_sold"],
  ["apple", "Яблоко", "Apple", 52, 0.3, 0.2, 13.8, "as_sold"],
  ["orange", "Апельсин", "Orange", 47, 0.9, 0.1, 11.8, "as_sold"],
  ["blueberries", "Черника / голубика", "Blueberries", 57, 0.7, 0.3, 14.5, "as_sold"],
  ["strawberries", "Клубника", "Strawberries", 32, 0.7, 0.3, 7.7, "as_sold"],
  ["avocado", "Авокадо", "Avocado", 160, 2, 14.7, 8.5, "as_sold"],
  // Овощи
  ["broccoli", "Брокколи", "Broccoli", 34, 2.8, 0.4, 6.6, "as_sold"],
  ["cucumber", "Огурец", "Cucumber", 15, 0.7, 0.1, 3.6, "as_sold"],
  ["tomato", "Помидор", "Tomato", 18, 0.9, 0.2, 3.9, "as_sold"],
  ["bell_pepper", "Перец сладкий", "Bell pepper", 31, 1, 0.3, 6, "as_sold"],
  ["carrot", "Морковь", "Carrot", 41, 0.9, 0.2, 9.6, "as_sold"],
  ["cabbage", "Капуста белокочанная", "Cabbage", 25, 1.3, 0.1, 5.8, "as_sold"],
  ["spinach", "Шпинат", "Spinach", 23, 2.9, 0.4, 3.6, "as_sold"],
  // Орехи, сладкое
  ["almonds", "Миндаль", "Almonds", 579, 21.2, 49.9, 21.6, "as_sold"],
  ["walnuts", "Грецкий орех", "Walnuts", 654, 15.2, 65.2, 13.7, "as_sold"],
  ["peanut_butter", "Арахисовая паста", "Peanut butter", 588, 25, 50, 19.6, "as_sold"],
  ["dark_chocolate", "Шоколад горький 70–85 %", "Dark chocolate 70-85%", 598, 7.8, 42.6, 45.9, "as_sold"],
  ["honey", "Мёд", "Honey", 304, 0.3, 0, 82.4, "as_sold"],
  ["sugar", "Сахар", "Sugar", 387, 0, 0, 100, "as_sold"],
  // Белковые продукты
  ["tofu_firm", "Тофу твёрдый", "Tofu, firm", 144, 17.3, 8.7, 2.8, "as_sold"],
  ["whey_protein", "Сывороточный протеин (в среднем — уточните по упаковке)", "Whey protein powder, average", 400, 78, 6, 8, "as_sold"],
  // Готовые блюда (усреднённо)
  ["borscht", "Борщ (усреднённо)", "Borscht, average", 50, 1.1, 2.2, 6.5, "as_sold"],
  ["pelmeni", "Пельмени (усреднённо)", "Pelmeni dumplings, average", 275, 11.9, 12.4, 29, "as_sold"],
  ["pizza_margherita", "Пицца Маргарита (усреднённо)", "Pizza margherita, average", 266, 11, 10, 33, "as_sold"],
  // Напитки
  ["cappuccino_nosugar", "Капучино без сахара (молоко 2,5 %)", "Cappuccino, no sugar", 36, 1.9, 1.8, 2.9, "as_sold"],
  ["coffee_black", "Кофе чёрный без сахара", "Black coffee", 2, 0.3, 0, 0, "as_sold"],
  ["tea_plain", "Чай без сахара", "Tea, unsweetened", 1, 0, 0, 0.3, "as_sold"],
  ["orange_juice", "Апельсиновый сок", "Orange juice", 45, 0.7, 0.2, 10.4, "as_sold"],
  ["cola", "Кола (с сахаром)", "Cola", 42, 0, 0, 10.6, "as_sold"],
];
