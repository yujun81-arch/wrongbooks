from __future__ import annotations

from collections import deque
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(r"c:\Users\Administrator\WorkBuddy\Claw\wrongbook-web\public\growth-source")
EXTRACTED_ROOT = ROOT / "extracted"
BACKGROUND_DISTANCE = 42
MIN_COMPONENT_AREA = 1200
PADDING = 16


def color_distance(a: tuple[int, int, int], b: tuple[int, int, int]) -> int:
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])


def is_foreground(pixel: tuple[int, int, int], background: tuple[int, int, int]) -> bool:
    return color_distance(pixel, background) > BACKGROUND_DISTANCE


def trim_border(image: Image.Image) -> Image.Image:
    rgb = image.convert("RGB")
    width, height = rgb.size
    background = rgb.getpixel((0, 0))
    pixels = rgb.load()

    def row_ratio(y: int) -> float:
        matches = sum(1 for x in range(width) if color_distance(pixels[x, y], background) <= BACKGROUND_DISTANCE)
        return matches / width

    def col_ratio(x: int) -> float:
        matches = sum(1 for y in range(height) if color_distance(pixels[x, y], background) <= BACKGROUND_DISTANCE)
        return matches / height

    top = 0
    while top < height and row_ratio(top) > 0.92:
        top += 1
    bottom = height - 1
    while bottom > top and row_ratio(bottom) > 0.92:
        bottom -= 1
    left = 0
    while left < width and col_ratio(left) > 0.92:
        left += 1
    right = width - 1
    while right > left and col_ratio(right) > 0.92:
        right -= 1

    return rgb.crop((left, top, right + 1, bottom + 1))


def find_components(image: Image.Image) -> list[tuple[int, int, int, int]]:
    rgb = trim_border(image)
    width, height = rgb.size
    background = rgb.getpixel((0, 0))
    pixels = rgb.load()
    visited = [[False] * width for _ in range(height)]
    boxes: list[tuple[int, int, int, int]] = []

    for y in range(height):
        for x in range(width):
            if visited[y][x] or not is_foreground(pixels[x, y], background):
                visited[y][x] = True
                continue

            queue = deque([(x, y)])
            visited[y][x] = True
            min_x = max_x = x
            min_y = max_y = y
            count = 0

            while queue:
                cx, cy = queue.popleft()
                count += 1
                min_x = min(min_x, cx)
                max_x = max(max_x, cx)
                min_y = min(min_y, cy)
                max_y = max(max_y, cy)

                for nx, ny in (
                    (cx - 1, cy),
                    (cx + 1, cy),
                    (cx, cy - 1),
                    (cx, cy + 1),
                ):
                    if 0 <= nx < width and 0 <= ny < height and not visited[ny][nx]:
                        visited[ny][nx] = True
                        if is_foreground(pixels[nx, ny], background):
                            queue.append((nx, ny))

            if count >= MIN_COMPONENT_AREA:
                boxes.append((min_x, min_y, max_x + 1, max_y + 1))

    return sorted(boxes, key=lambda box: (box[1], box[0]))


def render_component(image: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    rgb = image.convert("RGBA")
    bg = rgb.getpixel((0, 0))
    crop = rgb.crop(box)
    data = []
    for r, g, b, a in crop.getdata():
        if color_distance((r, g, b), bg[:3]) <= BACKGROUND_DISTANCE:
            data.append((255, 255, 255, 0))
        else:
            data.append((r, g, b, a))
    crop.putdata(data)
    return crop


def save_component_images(source_path: Path, boxes: Iterable[tuple[int, int, int, int]]) -> list[Path]:
    image = trim_border(Image.open(source_path))
    out_dir = EXTRACTED_ROOT / source_path.stem
    out_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []

    for index, box in enumerate(boxes, start=1):
        crop = render_component(image, box)
        file_path = out_dir / f"{index:02d}.png"
        crop.save(file_path)
        saved.append(file_path)

    return saved


def build_contact_sheet(source_path: Path, boxes: list[tuple[int, int, int, int]], saved: list[Path]) -> None:
    source = trim_border(Image.open(source_path)).convert("RGB")
    outlined = source.copy()
    draw = ImageDraw.Draw(outlined)
    font = ImageFont.load_default()

    for index, box in enumerate(boxes, start=1):
        draw.rectangle(box, outline=(220, 38, 38), width=3)
        draw.rectangle((box[0], box[1], box[0] + 30, box[1] + 18), fill=(220, 38, 38))
        draw.text((box[0] + 6, box[1] + 2), str(index), fill="white", font=font)

    tile_size = 180
    cols = 4
    rows = (len(saved) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * tile_size, max(1, rows) * (tile_size + 30) + outlined.height + 24), "white")
    sheet.paste(outlined.convert("RGBA"), (0, 0))
    draw = ImageDraw.Draw(sheet)
    draw.text((12, outlined.height + 8), f"{source_path.name} extracted parts", fill=(17, 24, 39), font=font)

    offset_y = outlined.height + 24
    for index, file_path in enumerate(saved, start=1):
        tile = Image.open(file_path).convert("RGBA")
        tile.thumbnail((tile_size - 24, tile_size - 24))
        col = (index - 1) % cols
        row = (index - 1) // cols
        x = col * tile_size + (tile_size - tile.width) // 2
        y = offset_y + row * (tile_size + 30) + (tile_size - tile.height) // 2
        sheet.paste(tile, (x, y), tile)
        draw.text((col * tile_size + 8, offset_y + row * (tile_size + 30) + tile_size + 4), f"{index:02d}", fill=(17, 24, 39), font=font)

    sheet.save(EXTRACTED_ROOT / f"{source_path.stem}-contact.png")


def main() -> None:
    EXTRACTED_ROOT.mkdir(parents=True, exist_ok=True)
    for path in ROOT.iterdir():
        if path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"}:
            continue
        boxes = find_components(Image.open(path))
        saved = save_component_images(path, boxes)
        build_contact_sheet(path, boxes, saved)
        print(path.name, len(saved))


if __name__ == "__main__":
    main()
