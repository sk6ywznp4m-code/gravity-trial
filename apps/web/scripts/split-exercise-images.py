"""
Нарезка иллюстраций упражнений (этап 4а) на кадры анимации.

Вход: PNG с двумя панелями (слева — начало движения, справа — конец), имена NN_m.png / NN_f.png,
где NN — номер упражнения в docs/exercise-image-prompts.md.
Выход: apps/web/public/exercises/<id>_<m|f>_<0|1>.webp — два кадра одного размера; оба вырезаются одной рамкой
относительно своей панели, чтобы при чередовании кадров фигура не «прыгала».

Запуск: python3 apps/web/scripts/split-exercise-images.py <папка с PNG>   (нужен Pillow)
"""
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
# Порядок упражнений в EXERCISE_MUSCLES совпадает с нумерацией в docs/exercise-image-prompts.md.
MEDIA = os.path.join(ROOT, "packages", "shared", "src", "exercise-media.ts")
OUT = os.path.join(ROOT, "apps", "web", "public", "exercises")
DARK = 238  # пиксель «не фон», если любой канал темнее
MAX_SIDE = 720


def exercise_ids():
    """Номер упражнения (с 1) → id, по порядку записей EXERCISE_MUSCLES."""
    src = open(MEDIA, encoding="utf-8").read().split("EXERCISE_MUSCLES")[1]
    return {i + 1: m for i, m in enumerate(re.findall(r"^  ([a-z_]+): \{ primary", src, re.M))}


def mask_columns(img):
    w, h = img.size
    px = img.load()
    cols = [0] * w
    for x in range(w):
        c = 0
        for y in range(0, h, 2):
            r, g, b = px[x, y]
            if min(r, g, b) < DARK:
                c += 1
        cols[x] = c
    return cols


def split_x(img):
    """Середина самого широкого пустого промежутка в средней части картинки."""
    w, _ = img.size
    cols = mask_columns(img)
    best, run_start, best_span = None, None, 0
    for x in range(int(w * 0.3), int(w * 0.7) + 1):
        empty = cols[x] <= 1
        if empty and run_start is None:
            run_start = x
        if (not empty or x == int(w * 0.7)) and run_start is not None:
            span = x - run_start
            if span > best_span:
                best_span, best = span, (run_start + x) // 2
            run_start = None
    return best if best is not None else w // 2, best_span


def bbox(img):
    gray = img.convert("L").point(lambda v: 255 if v < DARK else 0)
    return gray.getbbox()


def main(src):
    ids = exercise_ids()
    os.makedirs(OUT, exist_ok=True)
    for name in sorted(os.listdir(src)):
        m = re.fullmatch(r"(\d+)_([mf])\.png", name)
        if not m:
            continue
        num, sex = int(m.group(1)), m.group(2)
        ex_id = ids.get(num)
        if not ex_id:
            print("нет id для", name)
            continue
        img = Image.open(os.path.join(src, name)).convert("RGB")
        w, h = img.size
        sx, gap = split_x(img)
        # Окна одинаковой ширины вокруг центров панелей: положение фигуры внутри панели сохраняется,
        # поэтому при чередовании кадров неподвижные части (пол, тренажёр) остаются на месте.
        hw = min(sx, w - sx) // 2
        halves = [img.crop((c - hw, 0, c + hw, h)) for c in (sx // 2, (sx + w) // 2)]
        boxes = [bbox(p) for p in halves]
        x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        pad = int(max(x1 - x0, y1 - y0) * 0.04)
        rect = (max(0, x0 - pad), max(0, y0 - pad), min(2 * hw, x1 + pad), min(h, y1 + pad))
        for i, half in enumerate(halves):
            frame = half.crop(rect)
            k = MAX_SIDE / max(frame.size)
            if k < 1:
                frame = frame.resize((round(frame.width * k), round(frame.height * k)), Image.LANCZOS)
            frame.save(os.path.join(OUT, f"{ex_id}_{sex}_{i}.webp"), "WEBP", quality=74, method=6)
        flag = "" if gap >= 12 else "  ⚠ узкий промежуток между панелями — проверьте"
        print(f"{name} → {ex_id} (разрез x={sx}, промежуток {gap}px){flag}")


if __name__ == "__main__":
    main(sys.argv[1])
