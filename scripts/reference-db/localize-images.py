"""
Localize the remote (http/https) pictures of the reference database: visual_styles.reference_image (57) and
expressions.image_url (41) are downloaded once into images/ (full picture + WebP thumbnail), so that no picture of the
library opens a browser. Only reads the database; the files are written under <package>/images/ and a result list under
<cache>/localized.json, which apply-images.py then writes into database.db.

    python scripts/reference-db/localize-images.py <package-dir> <cache-dir>

All sources are Wikimedia Commons (licences are kept in the rows' own `source` / `image_credit` text). Downloads are
sequential, identify the tool in the User-Agent (Wikimedia's policy) and back off on 429. A picture already downloaded is
taken from the cache (re-running does not download again).
"""
import hashlib
import io
import json
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image

UA = "HairuiboWorkstationDbBuilder/1.0 (local reference-database build; contact: 84pzts9js2@privaterelay.appleid.com)"
FULL_MAX = 1600
THUMB_MAX = 480


def fetch(url: str, cache: Path) -> bytes:
    key = cache / (hashlib.sha256(url.encode()).hexdigest() + ".bin")
    if key.exists():
        return key.read_bytes()
    delay = 4.0
    for attempt in range(7):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(request, timeout=45) as response:
                data = response.read()
            key.write_bytes(data)
            time.sleep(1.2)
            return data
        except urllib.error.HTTPError as error:
            if error.code in (429, 503):
                time.sleep(delay)
                delay = min(delay * 2, 60)
                continue
            raise
        except (urllib.error.URLError, TimeoutError):
            time.sleep(delay)
            delay = min(delay * 2, 60)
    raise RuntimeError("giving up: " + url)


def save(data: bytes, full: Path, thumb: Path) -> tuple[int, int, int]:
    image = Image.open(io.BytesIO(data))
    image = image.convert("RGBA") if image.mode in ("RGBA", "LA", "P") else image.convert("RGB")
    width, height = image.size
    big = image.copy()
    big.thumbnail((FULL_MAX, FULL_MAX))
    small = image.copy()
    small.thumbnail((THUMB_MAX, THUMB_MAX))
    full.parent.mkdir(parents=True, exist_ok=True)
    thumb.parent.mkdir(parents=True, exist_ok=True)
    big.save(full, "WEBP", quality=86, method=4)
    small.save(thumb, "WEBP", quality=80, method=4)
    return width, height, full.stat().st_size


def main() -> None:
    package = Path(sys.argv[1])
    cache = Path(sys.argv[2])
    cache.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(f"file:{package / 'database.db'}?mode=ro", uri=True)
    jobs = []
    for row_id, url in db.execute("SELECT id, reference_image FROM visual_styles WHERE reference_image LIKE 'http%' ORDER BY id"):
        jobs.append(("visual_styles", row_id, url, f"images/lighting_styles/style_{row_id:03d}.webp", f"images/thumbs/lighting_styles/style_{row_id:03d}.webp"))
    for row_id, code, url in db.execute("SELECT id, au_code, image_url FROM expressions WHERE image_url LIKE 'http%' ORDER BY id"):
        name = code.replace("*", "x").lower()
        jobs.append(("expressions", row_id, url, f"images/au_examples/{name}.webp", f"images/thumbs/au_examples/{name}.webp"))
    db.close()
    result_file = cache / "localized.json"
    results = json.loads(result_file.read_text("utf8")) if result_file.exists() else {}
    for table, row_id, url, full, thumb in jobs:
        key = f"{table}:{row_id}"
        if key in results and results[key].get("ok") and (package / full).exists():
            continue
        entry = {"table": table, "id": row_id, "origin": url, "full": full, "thumb": thumb, "ok": False}
        try:
            data = fetch(url, cache)
            width, height, size = save(data, package / full, package / thumb)
            entry.update(ok=True, width=width, height=height, bytes=size)
        except Exception as error:  # a failed picture is reported, never silently dropped
            entry["error"] = f"{type(error).__name__}: {error}"
        results[key] = entry
        result_file.write_text(json.dumps(results, ensure_ascii=False, indent=1), "utf8")
        print(key, "ok" if entry["ok"] else entry["error"], flush=True)
    ok = sum(1 for item in results.values() if item["ok"])
    print(f"done: {ok} of {len(jobs)} localized")


if __name__ == "__main__":
    main()
