"""
Writes the picture paths into database.db (after localize-images.py and process-au-renders.py produced the files):

  expressions   + thumb_path, render_path, render_thumb_path, render_credit, image_origin_url
                render_*  = the r79 FACS render of that Action Unit (images/au_units/…)
                image_url = the Wikimedia example, now the LOCAL file images/au_examples/… (origin kept in image_origin_url)
                thumb_path = the list picture: the render's thumbnail, else the example's
  visual_styles + reference_image_url (the original http address); reference_image = local file; thumb_path for every row

No row is added or removed; text columns are untouched. Result list: <package>/IMAGES_CHANGELOG.json.

    python scripts/reference-db/apply-images.py <package-dir> <cache-dir>
"""
import json
import os
import sqlite3
import stat
import sys
from pathlib import Path

from PIL import Image

RENDER_CREDIT = "哈睿波特 CF01 FACS 正式头模（r79 运行时）渲染，AU 强度 100%，统一特写机位"
POSE = {"AU51", "AU52", "AU53", "AU54", "AU57", "AU58"}
THUMB = 480


def add_column(db: sqlite3.Connection, table: str, column: str) -> bool:
    have = {row[1] for row in db.execute(f"PRAGMA table_info({table})")}
    if column in have:
        return False
    db.execute(f"ALTER TABLE {table} ADD COLUMN {column} TEXT")
    return True


def main() -> None:
    package = Path(sys.argv[1])
    cache = Path(sys.argv[2])
    database = package / "database.db"
    os.chmod(database, os.stat(database).st_mode | stat.S_IWRITE)
    localized = json.loads((cache / "localized.json").read_text("utf8"))
    rendered = json.loads((cache / "au-raw" / "processed.json").read_text("utf8"))
    db = sqlite3.connect(database)
    log = {"columns": [], "expressions": {}, "visual_styles": {}}

    with db:
        for table, column in [
            ("expressions", "thumb_path"),
            ("expressions", "render_path"),
            ("expressions", "render_thumb_path"),
            ("expressions", "render_credit"),
            ("expressions", "image_origin_url"),
            ("visual_styles", "reference_image_url"),
        ]:
            if add_column(db, table, column):
                log["columns"].append(f"{table}.{column}")

        # expressions: the Wikimedia examples (localized) and the r79 renders
        example = {int(key.split(":")[1]): item for key, item in localized.items() if key.startswith("expressions:") and item["ok"]}
        examples = renders = 0
        for row_id, code, image_url in db.execute("SELECT id, au_code, image_url FROM expressions").fetchall():
            item = example.get(row_id)
            if item is not None:
                db.execute(
                    "UPDATE expressions SET image_origin_url = COALESCE(image_origin_url, ?), image_url = ? WHERE id = ?",
                    (item["origin"], item["full"], row_id),
                )
                examples += 1
            elif image_url is not None and str(image_url).startswith("http"):
                raise SystemExit(f"expressions {row_id} ({code}) still has a remote picture and none was localized")
            render = rendered.get(code)
            if render is not None:
                db.execute(
                    "UPDATE expressions SET render_path = ?, render_thumb_path = ?, render_credit = ? WHERE id = ?",
                    (render["full"], render["thumb"], RENDER_CREDIT + ("；头位由相机角度呈现" if code in POSE else ""), row_id),
                )
                renders += 1
            thumb = render["thumb"] if render is not None else (item["thumb"] if item is not None else None)
            db.execute("UPDATE expressions SET thumb_path = ? WHERE id = ?", (thumb, row_id))
        log["expressions"] = {"examples_localized": examples, "renders": renders}

        # visual_styles: localized pictures + a thumbnail for every row that has a local picture
        local = {int(key.split(":")[1]): item for key, item in localized.items() if key.startswith("visual_styles:") and item["ok"]}
        localized_rows = made = 0
        for row_id, reference, thumb in db.execute("SELECT id, reference_image, thumb_path FROM visual_styles").fetchall():
            item = local.get(row_id)
            if item is not None:
                db.execute(
                    "UPDATE visual_styles SET reference_image_url = COALESCE(reference_image_url, ?), reference_image = ?, thumb_path = ? WHERE id = ?",
                    (item["origin"], item["full"], item["thumb"], row_id),
                )
                localized_rows += 1
            elif reference is not None and str(reference).startswith("http"):
                raise SystemExit(f"visual_styles {row_id} still has a remote picture and none was localized")
            elif reference and not thumb and (package / reference).exists():
                target = f"images/thumbs/visual_styles/style_{row_id:03d}.webp"
                (package / target).parent.mkdir(parents=True, exist_ok=True)
                image = Image.open(package / reference)
                image = image.convert("RGBA") if image.mode in ("RGBA", "LA", "P") else image.convert("RGB")
                image.thumbnail((THUMB, THUMB))
                image.save(package / target, "WEBP", quality=80, method=4)
                db.execute("UPDATE visual_styles SET thumb_path = ? WHERE id = ?", (target, row_id))
                made += 1
        log["visual_styles"] = {"localized": localized_rows, "thumbnails_made_for_local_pictures": made}

    remote = db.execute("SELECT (SELECT COUNT(*) FROM expressions WHERE image_url LIKE 'http%') + (SELECT COUNT(*) FROM visual_styles WHERE reference_image LIKE 'http%')").fetchone()[0]
    missing = []
    for table, column in [("expressions", "image_url"), ("expressions", "render_path"), ("expressions", "thumb_path"), ("visual_styles", "reference_image"), ("visual_styles", "thumb_path")]:
        for (value,) in db.execute(f"SELECT {column} FROM {table} WHERE {column} IS NOT NULL AND {column} != ''"):
            if not (package / value).exists():
                missing.append(f"{table}.{column}: {value}")
    log["remote_pictures_left"] = remote
    log["missing_files"] = missing
    db.commit()
    integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
    db.execute("VACUUM")
    db.close()
    log["integrity_check"] = integrity
    (package / "IMAGES_CHANGELOG.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), "utf8")
    print(json.dumps(log, ensure_ascii=False))
    if remote or missing or integrity != "ok":
        raise SystemExit("verification failed")


if __name__ == "__main__":
    main()
