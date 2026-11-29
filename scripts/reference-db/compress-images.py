#!/usr/bin/env python3
"""
Compress legacy .png/.jpg images inside a Hairuibo reference-library package to WebP,
atomically update database.db image path columns + face_references dimensions, and
recompute manifest.json hashes and directory byte counts.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import shutil
import sqlite3
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps


IMAGE_COLUMNS_BY_TABLE: dict[str, tuple[str, ...]] = {
    "face_references": ("face_image_path", "styling_image_path", "thumb_path"),
    "props": ("reference_image", "thumb_path"),
    "costumes": ("image_path", "flat_construction_path", "ref_flat_path", "thumb_path"),
    "scenes": ("reference_image",),
    "visual_styles": ("reference_image", "thumb_path"),
    "actions": ("diagram_path",),
    "shots": ("diagram_path", "movement_diagram_path"),
    "shot_techniques": ("diagram_path",),
    "expression_instances": ("image_path",),
    "expressions": ("image_url", "clay_image_path", "thumb_path", "render_path", "render_thumb_path"),
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_webp_bytes(path: Path) -> tuple[int, int, int]:
    if not path.is_file():
        raise RuntimeError(f"Missing compressed output: {path}")
    size = path.stat().st_size
    if size <= 0:
        raise RuntimeError(f"Zero-byte WebP output: {path}")
    with Image.open(path) as im:
        im.verify()
    with Image.open(path) as im:
        w, h = im.size
    return w, h, size


def compress_one(
    src: Path,
    images_root: Path,
    max_dim: int,
    quality: int,
    webp_recompress_bytes: int,
) -> dict[str, Any]:
    rel_old = f"images/{src.relative_to(images_root).as_posix()}"
    old_bytes = src.stat().st_size
    ext = src.suffix.lower()

    if ext == ".webp":
        with Image.open(src) as im:
            w, h = im.size
        if max(w, h) <= max_dim and old_bytes <= webp_recompress_bytes:
            return {
                "kind": "skipped_webp",
                "old_rel": rel_old,
                "new_rel": rel_old,
                "old_bytes": old_bytes,
                "new_bytes": old_bytes,
                "width": w,
                "height": h,
            }
        tmp = src.with_suffix(".webp.tmp")
        try:
            with Image.open(src) as im:
                im = ImageOps.exif_transpose(im)
                has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
                im = im.convert("RGBA" if has_alpha else "RGB")
                if max(im.size) > max_dim:
                    im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
                im.save(tmp, format="WEBP", quality=quality, method=4)
            nw, nh, new_bytes = verify_webp_bytes(tmp)
            if new_bytes < old_bytes * 0.92:
                os.replace(tmp, src)
                return {
                    "kind": "recompressed_webp",
                    "old_rel": rel_old,
                    "new_rel": rel_old,
                    "old_bytes": old_bytes,
                    "new_bytes": new_bytes,
                    "width": nw,
                    "height": nh,
                }
            tmp.unlink(missing_ok=True)
            return {
                "kind": "kept_webp",
                "old_rel": rel_old,
                "new_rel": rel_old,
                "old_bytes": old_bytes,
                "new_bytes": old_bytes,
                "width": w,
                "height": h,
            }
        except Exception:
            tmp.unlink(missing_ok=True)
            raise

    dst_webp = src.with_suffix(".webp")
    rel_new = f"images/{dst_webp.relative_to(images_root).as_posix()}"
    tmp = src.with_name(f"{src.stem}.webp.tmp")
    try:
        with Image.open(src) as im:
            im = ImageOps.exif_transpose(im)
            has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            im = im.convert("RGBA" if has_alpha else "RGB")
            if max(im.size) > max_dim:
                im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
            im.save(tmp, format="WEBP", quality=quality, method=4)
        nw, nh, new_bytes = verify_webp_bytes(tmp)
        os.replace(tmp, dst_webp)
        if dst_webp.resolve() != src.resolve():
            src.unlink()
        return {
            "kind": "converted",
            "old_rel": rel_old,
            "new_rel": rel_new,
            "old_bytes": old_bytes,
            "new_bytes": new_bytes,
            "width": nw,
            "height": nh,
        }
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def table_columns(cur: sqlite3.Cursor, table: str) -> set[str]:
    rows = cur.execute(f"PRAGMA table_info({table})").fetchall()
    return {row[1] for row in rows}


def scan_missing_refs(cur: sqlite3.Cursor, existing_tables: set[str], package_dir: Path) -> set[tuple[str, str, str]]:
    missing: set[tuple[str, str, str]] = set()
    for table, cols in IMAGE_COLUMNS_BY_TABLE.items():
        if table not in existing_tables:
            continue
        present = table_columns(cur, table)
        for col in cols:
            if col not in present:
                continue
            for (val,) in cur.execute(
                f"SELECT {col} FROM {table} WHERE {col} LIKE 'images/%'"
            ).fetchall():
                if not isinstance(val, str):
                    continue
                target = package_dir / Path(*val.split("/"))
                if not target.is_file() and not target.with_suffix(".webp").is_file():
                    missing.add((table, col, val))
    return missing


def resolve_disk_meta(package_dir: Path, rel_path: str) -> tuple[str, int, int, int] | None:
    p = package_dir / Path(*rel_path.split("/"))
    if p.is_file():
        with Image.open(p) as im:
            w, h = im.size
        return rel_path, w, h, p.stat().st_size
    if p.suffix.lower() in {".png", ".jpg", ".jpeg"}:
        wp = p.with_suffix(".webp")
        if wp.is_file():
            rel_webp = f"{rel_path.rsplit('.', 1)[0]}.webp"
            with Image.open(wp) as im:
                w, h = im.size
            return rel_webp, w, h, wp.stat().st_size
    return None


def update_database(
    db_path: Path,
    package_dir: Path,
    converted_map: dict[str, tuple[str, int, int, int]],
    recompressed_map: dict[str, tuple[str, int, int, int]],
) -> tuple[int, int, int]:
    all_info = {**converted_map, **recompressed_map}
    conn = sqlite3.connect(str(db_path))
    cells_updated = 0
    try:
        cur = conn.cursor()
        existing_tables = {
            row[0]
            for row in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        baseline_missing = scan_missing_refs(cur, existing_tables, package_dir)

        cur.execute("BEGIN")
        for table, cols in IMAGE_COLUMNS_BY_TABLE.items():
            if table not in existing_tables:
                continue
            present = table_columns(cur, table)
            for col in cols:
                if col not in present:
                    continue
                rows = cur.execute(
                    f"SELECT rowid, {col} FROM {table} WHERE {col} LIKE 'images/%'"
                ).fetchall()
                for rowid, old_val in rows:
                    if not isinstance(old_val, str):
                        continue
                    mapped = converted_map.get(old_val)
                    new_rel: str | None = mapped[0] if mapped is not None else None
                    if new_rel is None and old_val.lower().endswith((".png", ".jpg", ".jpeg")):
                        meta = resolve_disk_meta(package_dir, old_val)
                        if meta is not None and meta[0] != old_val:
                            new_rel = meta[0]
                            all_info[new_rel] = meta
                    if new_rel is None:
                        continue
                    cur.execute(
                        f"UPDATE {table} SET {col} = ? WHERE rowid = ?",
                        (new_rel, rowid),
                    )
                    cells_updated += 1

        if "face_references" in existing_tables:
            present = table_columns(cur, "face_references")
            if {"width", "height", "bytes"}.issubset(present):
                face_rows = cur.execute(
                    "SELECT id, face_image_path, styling_image_path FROM face_references"
                ).fetchall()
                for fid, face_p, sty_p in face_rows:
                    primary = face_p or sty_p
                    if not isinstance(primary, str):
                        continue
                    meta = all_info.get(primary) or resolve_disk_meta(package_dir, primary)
                    if meta is not None:
                        _, nw, nh, nbytes = meta
                        cur.execute(
                            "UPDATE face_references SET width = ?, height = ?, bytes = ? WHERE id = ?",
                            (nw, nh, nbytes, fid),
                        )

        if "expression_dynamics" in existing_tables and "phases" in table_columns(
            cur, "expression_dynamics"
        ):
            dyn_rows = cur.execute("SELECT id, phases FROM expression_dynamics").fetchall()
            for did, raw_phases in dyn_rows:
                if not isinstance(raw_phases, str) or not raw_phases.strip():
                    continue
                try:
                    phases = json.loads(raw_phases)
                except json.JSONDecodeError:
                    continue
                if not isinstance(phases, list):
                    continue
                changed = False
                for phase in phases:
                    if not isinstance(phase, dict):
                        continue
                    ip = phase.get("image_path")
                    if not isinstance(ip, str):
                        continue
                    if ip in converted_map:
                        phase["image_path"] = converted_map[ip][0]
                        changed = True
                    elif ip.lower().endswith((".png", ".jpg", ".jpeg")):
                        meta = resolve_disk_meta(package_dir, ip)
                        if meta is not None and meta[0] != ip:
                            phase["image_path"] = meta[0]
                            changed = True
                if changed:
                    cur.execute(
                        "UPDATE expression_dynamics SET phases = ? WHERE id = ?",
                        (json.dumps(phases, ensure_ascii=False), did),
                    )
                    cells_updated += 1

        integrity = cur.execute("PRAGMA integrity_check").fetchall()
        if [r[0] for r in integrity] != ["ok"]:
            raise RuntimeError(f"PRAGMA integrity_check failed: {integrity}")
        conn.commit()

        after_missing: set[tuple[str, str, str]] = set()
        for table, cols in IMAGE_COLUMNS_BY_TABLE.items():
            if table not in existing_tables:
                continue
            present = table_columns(cur, table)
            for col in cols:
                if col not in present:
                    continue
                for (val,) in cur.execute(
                    f"SELECT {col} FROM {table} WHERE {col} LIKE 'images/%'"
                ).fetchall():
                    if not isinstance(val, str):
                        continue
                    if not (package_dir / Path(*val.split("/"))).is_file():
                        after_missing.add((table, col, val))
        new_broken = after_missing - baseline_missing
        return cells_updated, len(new_broken), len(after_missing)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def folder_stats(images_root: Path, rel_folder: str) -> tuple[int, int]:
    target = images_root / Path(*rel_folder.split("/"))
    if not target.is_dir():
        return 0, 0
    files = 0
    total = 0
    for item in target.iterdir():
        if item.is_file():
            files += 1
            total += item.stat().st_size
    return files, total


def update_manifest(
    manifest_path: Path,
    db_path: Path,
    images_root: Path,
    summary_metrics: dict[str, Any],
) -> None:
    if not manifest_path.is_file():
        return
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    db_sec = manifest.setdefault("database", {})
    db_sec["bytes"] = db_path.stat().st_size
    db_sec["sha256"] = sha256_file(db_path)
    db_sec["integrity_check"] = "ok"

    assets = manifest.setdefault("assets", {})
    per_dir = assets.get("per_directory")
    if isinstance(per_dir, dict):
        img_files = 0
        img_bytes = 0
        thumb_files = 0
        thumb_bytes = 0
        for key in list(per_dir.keys()):
            fcount, bcount = folder_stats(images_root, key)
            per_dir[key] = {"files": fcount, "bytes": bcount}
            if key == "thumbs" or key.startswith("thumbs/"):
                thumb_files += fcount
                thumb_bytes += bcount
            else:
                img_files += fcount
                img_bytes += bcount
        assets["image_files"] = img_files
        assets["image_bytes"] = img_bytes
        assets["thumb_files"] = thumb_files
        assets["thumb_bytes"] = thumb_bytes

    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    manifest["modified_at"] = now_iso
    mod = manifest.setdefault("modification", {})
    mod_images = mod.setdefault("images", {})
    folders = mod_images.get("folders")
    if isinstance(folders, dict):
        for key in list(folders.keys()):
            rel = key[len("images/") :] if key.startswith("images/") else key
            fcount, bcount = folder_stats(images_root, rel)
            folders[key] = {"files": fcount, "bytes": bcount}
    mod_images["webp_compression"] = summary_metrics
    note = (
        f" {dt.date.today().isoformat()}：全库原图统一无损透明/LANCZOS 缩放压缩为 WebP"
        f"（max={summary_metrics['max_dim']}px, q={summary_metrics['quality']}），"
        f"images 体积由 {summary_metrics['before_mb']} MB 降至 {summary_metrics['after_mb']} MB。"
    )
    prev_summary = str(mod.get("summary") or "")
    if "WebP" not in prev_summary or "降至" not in prev_summary:
        mod["summary"] = (prev_summary + note).strip()

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("package_dir", type=Path)
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=Path(r"C:\Users\MECHREVO\Desktop\hairuibo-reference-db\backup\pre-webp-compress"),
    )
    parser.add_argument("--max-dim", type=int, default=1600)
    parser.add_argument("--quality", type=int, default=82)
    parser.add_argument("--webp-recompress-kb", type=int, default=120)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    pkg = args.package_dir.resolve()
    db_path = pkg / "database.db"
    manifest_path = pkg / "manifest.json"
    images_root = pkg / "images"
    if not db_path.is_file() or not images_root.is_dir():
        raise SystemExit(f"Invalid reference-library package directory: {pkg}")

    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_target = args.backup_dir / stamp
    backup_target.mkdir(parents=True, exist_ok=True)
    shutil.copy2(db_path, backup_target / "database.db")
    if manifest_path.is_file():
        shutil.copy2(manifest_path, backup_target / "manifest.json")

    all_image_files = [
        p
        for p in images_root.rglob("*")
        if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    ]
    before_bytes = sum(p.stat().st_size for p in all_image_files)

    targets = [
        p
        for p in all_image_files
        if "thumbs" not in p.relative_to(images_root).parts
    ]

    results: list[dict[str, Any]] = []
    threshold = args.webp_recompress_kb * 1024
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = [
            pool.submit(compress_one, src, images_root, args.max_dim, args.quality, threshold)
            for src in targets
        ]
        for fut in as_completed(futures):
            results.append(fut.result())

    converted_map: dict[str, tuple[str, int, int, int]] = {}
    recompressed_map: dict[str, tuple[str, int, int, int]] = {}
    converted_count = 0
    recompressed_count = 0
    for item in results:
        meta = (item["new_rel"], item["width"], item["height"], item["new_bytes"])
        if item["kind"] == "converted":
            converted_count += 1
            converted_map[item["old_rel"]] = meta
        elif item["kind"] == "recompressed_webp":
            recompressed_count += 1
            recompressed_map[item["old_rel"]] = meta

    cells_updated, new_broken_refs, pre_existing_missing = update_database(
        db_path, pkg, converted_map, recompressed_map
    )
    if new_broken_refs != 0:
        shutil.copy2(backup_target / "database.db", db_path)
        raise RuntimeError(
            f"Detected {new_broken_refs} newly broken image references; restored database.db"
        )

    after_files = [p for p in images_root.rglob("*") if p.is_file()]
    after_bytes = sum(p.stat().st_size for p in after_files)
    reported_before_bytes = before_bytes
    if converted_count == 0 and recompressed_count == 0 and manifest_path.is_file():
        prev_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        prev_assets = prev_manifest.get("assets", {})
        prev_mod_img = prev_manifest.get("modification", {}).get("images", {})
        if "webp_compression" not in prev_mod_img and isinstance(
            prev_assets.get("image_bytes"), int
        ):
            extra_folders = prev_mod_img.get("folders", {})
            extra_bytes = sum(
                v.get("bytes", 0) for v in extra_folders.values() if isinstance(v, dict)
            )
            reported_before_bytes = (
                int(prev_assets["image_bytes"])
                + int(prev_assets.get("thumb_bytes", 0))
                + extra_bytes
            )
    saved_bytes = max(0, reported_before_bytes - after_bytes)
    saved_pct = (
        round((saved_bytes / reported_before_bytes) * 100, 2)
        if reported_before_bytes > 0
        else 0.0
    )
    summary_metrics = {
        "max_dim": args.max_dim,
        "quality": args.quality,
        "before_bytes": reported_before_bytes,
        "after_bytes": after_bytes,
        "before_mb": round(reported_before_bytes / (1024 * 1024), 2),
        "after_mb": round(after_bytes / (1024 * 1024), 2),
        "saved_bytes": saved_bytes,
        "saved_pct": saved_pct,
        "converted_count": converted_count,
        "recompressed_webp_count": recompressed_count,
        "db_cells_updated": cells_updated,
        "new_broken_refs": new_broken_refs,
        "pre_existing_undelivered_refs": pre_existing_missing,
    }
    update_manifest(manifest_path, db_path, images_root, summary_metrics)
    print(json.dumps({**summary_metrics, "backup_dir": str(backup_target)}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
