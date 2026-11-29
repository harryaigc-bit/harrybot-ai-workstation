"""
Turns the raw captures of render-au-images.mjs into the package's pictures: a square close-up crop of the head
(the page's overlay strip at the bottom is cut off), WebP full picture (max 1000 px) and thumbnail (max 360 px).

    python scripts/reference-db/process-au-renders.py <raw-dir> <package-dir>

Writes <package>/images/au_units/<code>.webp and <package>/images/thumbs/au_units/<code>.webp and the list of what
was written to <raw-dir>/processed.json (apply-images.py reads it).
"""
import json
import sys
from pathlib import Path

from PIL import Image

FULL = 1000
THUMB = 360


def main() -> None:
    raw = Path(sys.argv[1])
    package = Path(sys.argv[2])
    done = {}
    for source in sorted(raw.glob("AU*.png")):
        code = source.stem
        image = Image.open(source).convert("RGB")
        width, height = image.size
        side = int(width * 0.6)
        left = int(width * 0.2)
        top = int(height * 0.06)
        crop = image.crop((left, top, left + side, min(top + side, int(height * 0.93))))
        name = code.lower()
        full_path = package / "images" / "au_units" / f"{name}.webp"
        thumb_path = package / "images" / "thumbs" / "au_units" / f"{name}.webp"
        full_path.parent.mkdir(parents=True, exist_ok=True)
        thumb_path.parent.mkdir(parents=True, exist_ok=True)
        big = crop.copy()
        big.thumbnail((FULL, FULL))
        small = crop.copy()
        small.thumbnail((THUMB, THUMB))
        big.save(full_path, "WEBP", quality=88, method=4)
        small.save(thumb_path, "WEBP", quality=82, method=4)
        done[code] = {
            "full": f"images/au_units/{name}.webp",
            "thumb": f"images/thumbs/au_units/{name}.webp",
            "size": list(big.size),
        }
    (raw / "processed.json").write_text(json.dumps(done, indent=1), "utf8")
    print(f"{len(done)} pictures written")


if __name__ == "__main__":
    main()
