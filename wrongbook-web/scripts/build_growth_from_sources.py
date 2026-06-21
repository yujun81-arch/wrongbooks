from __future__ import annotations

from collections import deque
from pathlib import Path

from PIL import Image


ROOT = Path(r"c:\Users\Administrator\WorkBuddy\Claw\wrongbook-web\public\growth-source")
EXTRACTED = ROOT / "extracted"
OUT = Path(r"c:\Users\Administrator\WorkBuddy\Claw\wrongbook-web\public\growth")
BACKGROUND_THRESHOLD = 42


SOURCES = {
    "collage_a": ROOT / "different-kinds-of-insects-collection-free-vector.jpg",
    "collage_b": ROOT / "different-kinds-of-insects-collection-free-vector (1).jpg",
    "collage_c": ROOT / "DJ09282-C1-RVB.jpeg",
}


MAPPING = {
    1: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector" / "10.png"},
    2: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector" / "03.png"},
    3: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector" / "05.png"},
    4: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector" / "04.png"},
    5: {"kind": "manual", "source": "collage_c", "box": (16, 8, 220, 250), "focus": (95, 120)},
    6: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector (1)" / "15.png"},
    7: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector" / "07.png"},
    8: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector (1)" / "06.png"},
    9: {"kind": "extracted", "path": EXTRACTED / "different-kinds-of-insects-collection-free-vector" / "01.png"},
    10: {"kind": "manual", "source": "collage_c", "box": (286, 314, 536, 612), "focus": (128, 162)},
}


def color_distance(a: tuple[int, int, int], b: tuple[int, int, int]) -> int:
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])


def is_near_white(rgb: tuple[int, int, int]) -> bool:
    return rgb[0] >= 245 and rgb[1] >= 245 and rgb[2] >= 245


def remove_background(image: Image.Image) -> Image.Image:
    rgba = image.convert("RGBA")
    bg = rgba.getpixel((0, 0))
    processed = []
    for r, g, b, a in rgba.getdata():
        if color_distance((r, g, b), bg[:3]) <= BACKGROUND_THRESHOLD or is_near_white((r, g, b)):
            processed.append((255, 255, 255, 0))
        else:
            processed.append((r, g, b, a))
    rgba.putdata(processed)
    return rgba


def trim_transparent(image: Image.Image) -> Image.Image:
    alpha = image.getchannel("A")
    bbox = alpha.getbbox()
    return image.crop(bbox) if bbox else image


def keep_focused_component(image: Image.Image, focus: tuple[int, int]) -> Image.Image:
    rgba = image.convert("RGBA")
    alpha = rgba.getchannel("A")
    width, height = rgba.size
    pixels = alpha.load()
    visited = [[False] * width for _ in range(height)]
    components: list[dict[str, tuple[int, int, int, int] | int]] = []

    for y in range(height):
        for x in range(width):
            if visited[y][x] or pixels[x, y] == 0:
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

                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < width and 0 <= ny < height and not visited[ny][nx]:
                        visited[ny][nx] = True
                        if pixels[nx, ny] > 0:
                            queue.append((nx, ny))

            components.append({"bbox": (min_x, min_y, max_x + 1, max_y + 1), "count": count})

    if not components:
        return rgba

    fx, fy = focus

    def score(component: dict[str, tuple[int, int, int, int] | int]) -> tuple[int, int]:
        min_x, min_y, max_x, max_y = component["bbox"]  # type: ignore[assignment]
        if min_x <= fx < max_x and min_y <= fy < max_y:
            return (0, -int(component["count"]))  # type: ignore[arg-type]
        cx = (min_x + max_x) // 2
        cy = (min_y + max_y) // 2
        distance = abs(cx - fx) + abs(cy - fy)
        return (distance, -int(component["count"]))  # type: ignore[arg-type]

    chosen = min(components, key=score)
    min_x, min_y, max_x, max_y = chosen["bbox"]  # type: ignore[assignment]
    component = rgba.crop((min_x, min_y, max_x, max_y))
    return trim_transparent(component)


def load_avatar(definition: dict) -> Image.Image:
    if definition["kind"] == "manual":
        source = Image.open(SOURCES[definition["source"]])
        image = source.crop(definition["box"])
    else:
        image = Image.open(definition["path"])
    avatar = trim_transparent(remove_background(image))
    if definition.get("focus"):
        avatar = keep_focused_component(avatar, definition["focus"])
    return avatar


def paste_on_canvas(image: Image.Image, width: int, height: int) -> Image.Image:
    canvas = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    max_w = int(width * 0.82)
    max_h = int(height * 0.82)
    copy = image.copy()
    copy.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
    x = (width - copy.width) // 2
    y = (height - copy.height) // 2
    canvas.paste(copy, (x, y), copy)
    return canvas


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    preview_dir = ROOT / "final-preview"
    preview_dir.mkdir(parents=True, exist_ok=True)
    for level, definition in MAPPING.items():
        avatar = load_avatar(definition)
        square = paste_on_canvas(avatar, 800, 800)
        portrait = paste_on_canvas(avatar, 800, 1000)
        square.save(OUT / f"lv{level}-square.png")
        portrait.save(OUT / f"lv{level}-portrait.png")
        square.save(preview_dir / f"lv{level}.png")
        print(f"lv{level}")


if __name__ == "__main__":
    main()
