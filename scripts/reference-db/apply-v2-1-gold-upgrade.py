#!/usr/bin/env python3
"""
Hairuibo AI Workstation Reference Database Upgrader (-> v2.1.0 Gold Edition)
Supports upgrading directly from v1.9.2 or v2.0.0 cleanly and idempotently,
keeping compressed local WebP images intact and syncing library_entries,
library_taxonomy (real schema), FTS5 search_index, and manifest.json.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import shutil
import sqlite3
import sys
import zipfile
from pathlib import Path
from typing import Any


LIBRARY_NAMES: dict[str, str] = {
    "ACTION": "动作库",
    "EXPRESSION": "表情库",
    "SCENE": "场景库",
    "SHOT": "镜头库",
    "LIGHTING": "光影库",
    "COSTUME": "服装库",
    "PROP": "道具库",
    "SOUND": "声音库",
    "IDIOM": "俗语库",
    "DIALOGUE": "对话库",
}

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

TABLES_WITH_TAXONOMY = (
    "actions",
    "action_sequences",
    "action_links",
    "action_sequence_items",
    "expressions",
    "expression_instances",
    "expression_dynamics",
    "scenes",
    "shots",
    "shot_techniques",
    "visual_styles",
    "costumes",
    "face_references",
    "props",
    "sounds",
    "slang",
    "dialogues",
    "cases",
    "gold_prompt_exemplars",
    "director_sensory_recipes",
)

LIBRARY_ENTRIES_SQL = """
CREATE VIEW library_entries AS
  SELECT lib_key, 'actions' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, action_name AS title, action_name_en AS subtitle FROM actions
  UNION ALL SELECT lib_key, 'action_sequences' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, sequence_name AS title, film_source_title AS subtitle FROM action_sequences
  UNION ALL SELECT lib_key, 'action_links' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, from_action_id || ' → ' || to_action_id AS title, transition_desc AS subtitle FROM action_links
  UNION ALL SELECT lib_key, 'action_sequence_items' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, sequence_id || ' · ' || seq_order AS title, NULL AS subtitle FROM action_sequence_items
  UNION ALL SELECT lib_key, 'expressions' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, au_code || ' · ' || name_zh AS title, au_name_en AS subtitle FROM expressions
  UNION ALL SELECT lib_key, 'expression_instances' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, instance_index || ' · ' || name_zh AS title, name_en AS subtitle FROM expression_instances
  UNION ALL SELECT lib_key, 'expression_dynamics' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, dynamic_index || ' · ' || name_zh AS title, NULL AS subtitle FROM expression_dynamics
  UNION ALL SELECT lib_key, 'scenes' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, location_tag AS title, location_tag_en AS subtitle FROM scenes
  UNION ALL SELECT lib_key, 'shots' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, COALESCE(shot_size,'') || ' · ' || COALESCE(camera_movement,'') AS title, COALESCE(focal_length,'') || ' · ' || COALESCE(composition,'') AS subtitle FROM shots
  UNION ALL SELECT lib_key, 'shot_techniques' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, COALESCE(name_zh, name_en) AS title, name_en AS subtitle FROM shot_techniques
  UNION ALL SELECT lib_key, 'visual_styles' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, style_name AS title, style_name_en AS subtitle FROM visual_styles
  UNION ALL SELECT lib_key, 'costumes' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, name_zh AS title, name_en AS subtitle FROM costumes
  UNION ALL SELECT lib_key, 'face_references' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, COALESCE(section_zh,'') || ' · ' || COALESCE(hairstyle_zh,'') AS title, NULLIF(style_zh, '') AS subtitle FROM face_references
  UNION ALL SELECT lib_key, 'props' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, name AS title, name_en AS subtitle FROM props
  UNION ALL SELECT lib_key, 'sounds' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, name AS title, name_en AS subtitle FROM sounds
  UNION ALL SELECT lib_key, 'slang' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, term AS title, pinyin AS subtitle FROM slang
  UNION ALL SELECT lib_key, 'dialogues' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, COALESCE(NULLIF(movie_title_zh,''), movie_title) AS title, NULL AS subtitle FROM dialogues
  UNION ALL SELECT lib_key, 'cases' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, case_name AS title, COALESCE(clip_title, case_name_en) AS subtitle FROM cases
  UNION ALL SELECT lib_key, 'gold_prompt_exemplars' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, title_zh AS title, genre || ' · ' || generation_mode AS subtitle FROM gold_prompt_exemplars
  UNION ALL SELECT lib_key, 'director_sensory_recipes' AS source_table, rowid AS row_id, cat_primary, NULLIF(cat_secondary,'') AS cat_secondary, NULLIF(cat_tertiary,'') AS cat_tertiary, name_zh AS title, applicable_genre AS subtitle FROM director_sensory_recipes
"""


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def scan_missing_images(conn: sqlite3.Connection, package_dir: Path) -> set[tuple[str, str, str]]:
    existing_tables = {
        r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    missing: set[tuple[str, str, str]] = set()
    for table, cols in IMAGE_COLUMNS_BY_TABLE.items():
        if table not in existing_tables:
            continue
        present = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
        for col in cols:
            if col not in present:
                continue
            for (val,) in conn.execute(
                f"SELECT {col} FROM {table} WHERE {col} LIKE 'images/%'"
            ).fetchall():
                if not isinstance(val, str):
                    continue
                target = package_dir / Path(*val.split("/"))
                if not target.is_file() and not target.with_suffix(".webp").is_file():
                    missing.add((table, col, val))
    return missing


def load_sql_from_source(source: Path) -> str:
    if source.is_file() and source.suffix.lower() == ".zip":
        with zipfile.ZipFile(source) as zf:
            for name in zf.namelist():
                if name.endswith("v1.9.2_to_v2.1_gold_upgrade.sql"):
                    return zf.read(name).decode("utf-8")
        raise FileNotFoundError(f"Migration SQL not found in zip: {source}")
    if source.is_file() and source.suffix.lower() == ".sql":
        return source.read_text(encoding="utf-8")
    candidate = source / "migrations" / "v1.9.2_to_v2.1_gold_upgrade.sql"
    if candidate.is_file():
        return candidate.read_text(encoding="utf-8")
    raise FileNotFoundError(f"Unsupported migration source: {source}")


def exec_migration_sql(conn: sqlite3.Connection, sql_text: str) -> None:
    conn.isolation_level = None
    cur = conn.cursor()
    cur.execute("BEGIN TRANSACTION;")
    try:
        for stmt in sql_text.split(";\n"):
            non_comment = [ln for ln in stmt.splitlines() if not ln.strip().startswith("--")]
            clean_s = "\n".join(non_comment).strip().rstrip(";").strip()
            if not clean_s or clean_s.upper() in ("BEGIN TRANSACTION", "BEGIN", "COMMIT"):
                continue
            upper_s = clean_s.upper()
            if upper_s.startswith("ALTER TABLE "):
                try:
                    cur.execute(clean_s)
                except sqlite3.OperationalError as exc:
                    if "duplicate column name" in str(exc).lower():
                        continue
                    raise
            elif upper_s.startswith("INSERT INTO "):
                if not upper_s.startswith("INSERT INTO SEARCH_INDEX"):
                    clean_s = "INSERT OR REPLACE INTO " + clean_s[len("INSERT INTO ") :]
                cur.execute(clean_s)
            else:
                cur.execute(clean_s)
        cur.execute("COMMIT;")
    except Exception:
        cur.execute("ROLLBACK;")
        raise


def normalize_empty_categories_and_sync_taxonomy(conn: sqlite3.Connection) -> tuple[int, dict[str, int]]:
    cur = conn.cursor()
    cur.execute("BEGIN TRANSACTION;")
    try:
        existing_tables = {
            r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        for table in TABLES_WITH_TAXONOMY:
            if table not in existing_tables:
                continue
            cols = {r[1] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()}
            if "cat_secondary" in cols:
                cur.execute(f"UPDATE {table} SET cat_secondary = NULL WHERE cat_secondary = ''")
            if "cat_tertiary" in cols:
                cur.execute(f"UPDATE {table} SET cat_tertiary = NULL WHERE cat_tertiary = ''")

        cur.execute("DROP VIEW IF EXISTS library_entries")
        cur.execute(LIBRARY_ENTRIES_SQL)

        groups = cur.execute(
            """
            SELECT lib_key, cat_primary, cat_secondary, cat_tertiary, COUNT(*) AS cnt
            FROM library_entries
            WHERE lib_key IS NOT NULL AND cat_primary IS NOT NULL AND cat_primary <> ''
            GROUP BY lib_key, cat_primary, cat_secondary, cat_tertiary
            """
        ).fetchall()
        group_counts: dict[tuple[str, str, str | None, str | None], int] = {
            (str(lib_k), str(p), s, t): int(cnt) for lib_k, p, s, t, cnt in groups
        }

        if "library_taxonomy" in existing_tables:
            existing_rows = cur.execute(
                "SELECT rowid, lib_key, cat_primary, cat_secondary, cat_tertiary, sort_order FROM library_taxonomy"
            ).fetchall()
            max_sort = max((int(r[5]) for r in existing_rows if r[5] is not None), default=0)
            seen_keys: set[tuple[str, str, str | None, str | None]] = set()
            for rowid, lib_k, p, s, t, _ in existing_rows:
                norm_s = None if s in (None, "") else str(s)
                norm_t = None if t in (None, "") else str(t)
                key = (str(lib_k), str(p), norm_s, norm_t)
                seen_keys.add(key)
                if key in group_counts:
                    cur.execute(
                        "UPDATE library_taxonomy SET row_count = ? WHERE rowid = ?",
                        (group_counts[key], rowid),
                    )
            for key, cnt in sorted(
                group_counts.items(),
                key=lambda item: tuple("" if part is None else str(part) for part in item[0]),
            ):
                if key in seen_keys:
                    continue
                lib_k, p, s, t = key
                max_sort += 1
                cur.execute(
                    """
                    INSERT INTO library_taxonomy (lib_key, lib_name, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count, note, browsable)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                    """,
                    (lib_k, LIBRARY_NAMES.get(lib_k, lib_k), p, s, t, max_sort, cnt, "v2.1.0 金标版新增分类"),
                )

        per_library_rows = cur.execute(
            "SELECT lib_key, COUNT(*) FROM library_entries GROUP BY lib_key ORDER BY lib_key"
        ).fetchall()
        per_library = {str(k): int(v) for k, v in per_library_rows if k is not None}
        total_entries = sum(per_library.values())
        cur.execute("COMMIT;")
        return total_entries, per_library
    except Exception:
        cur.execute("ROLLBACK;")
        raise


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path, help="Path to hairuibo-reference-db-v2.1-gold-pack.zip or unpacked dir")
    parser.add_argument(
        "package_dir",
        type=Path,
        nargs="?",
        default=Path(r"E:\dsh\Hairuibo\user-data\reference-library"),
    )
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=Path(r"C:\Users\MECHREVO\Desktop\hairuibo-reference-db\backup\pre-v2.1-gold"),
    )
    args = parser.parse_args()

    pkg = args.package_dir.resolve()
    db_path = pkg / "database.db"
    manifest_path = pkg / "manifest.json"
    if not db_path.is_file():
        raise SystemExit(f"Missing database.db at {pkg}")

    conn = sqlite3.connect(str(db_path))
    existing_tables = {
        r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    if "gold_prompt_exemplars" in existing_tables:
        cnt = conn.execute("SELECT COUNT(*) FROM gold_prompt_exemplars").fetchone()[0]
        conn.close()
        print(json.dumps({"status": "already_v2_1", "gold_prompt_exemplars": cnt}, ensure_ascii=False))
        return 0

    baseline_missing = scan_missing_images(conn, pkg)
    conn.close()

    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_target = args.backup_dir / stamp
    backup_target.mkdir(parents=True, exist_ok=True)
    shutil.copy2(db_path, backup_target / "database.db")
    if manifest_path.is_file():
        shutil.copy2(manifest_path, backup_target / "manifest.json")

    sql_text = load_sql_from_source(args.source.resolve())

    conn = sqlite3.connect(str(db_path))
    try:
        exec_migration_sql(conn, sql_text)
        total_taxonomy_entries, per_library = normalize_empty_categories_and_sync_taxonomy(conn)

        ic = conn.execute("PRAGMA integrity_check;").fetchall()
        if [r[0] for r in ic] != ["ok"]:
            raise RuntimeError(f"PRAGMA integrity_check failed: {ic}")

        after_missing = scan_missing_images(conn, pkg)
        new_broken = after_missing - baseline_missing
        if new_broken:
            raise RuntimeError(f"Detected {len(new_broken)} newly broken image references after upgrade")

        table_names = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_index%' ORDER BY name"
            ).fetchall()
        ]
        counts = {
            t: int(conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])
            for t in table_names
        }
        fts_total = int(conn.execute("SELECT COUNT(*) FROM search_index").fetchone()[0])
        fts_per_table = {
            str(r[0]): int(r[1])
            for r in conn.execute(
                "SELECT ref_table, COUNT(*) FROM search_index GROUP BY ref_table ORDER BY ref_table"
            ).fetchall()
        }
        conn.close()
    except Exception:
        conn.close()
        shutil.copy2(backup_target / "database.db", db_path)
        if (backup_target / "manifest.json").is_file():
            shutil.copy2(backup_target / "manifest.json", manifest_path)
        raise

    new_bytes = db_path.stat().st_size
    new_sha = sha256_file(db_path)

    if manifest_path.is_file():
        manifest: dict[str, Any] = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["version"] = "2.1.0"
        manifest["schema_version"] = "2.1.0"
        manifest["modified_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        db_sec = manifest.setdefault("database", {})
        db_sec["bytes"] = new_bytes
        db_sec["sha256"] = new_sha
        db_sec["integrity_check"] = "ok"
        manifest["tables"] = counts
        manifest["total_rows"] = sum(v for k, v in counts.items() if k != "library_taxonomy")
        fts_sec = manifest.setdefault("fts", {})
        fts_sec["table"] = "search_index"
        fts_sec["total_rows"] = fts_total
        fts_sec["per_ref_table"] = fts_per_table
        tax_sec = manifest.setdefault("taxonomy", {})
        tax_sec["entries"] = total_taxonomy_entries
        tax_sec["per_library"] = per_library
        mod_sec = manifest.setdefault("modification", {})
        prev_sum = str(mod_sec.get("summary") or "")
        v21_note = (
            f" {dt.date.today().isoformat()}：升级至 v2.1.0 金标版（95 条结构化 director_facs_catalog、"
            "18×5=90 条五模型 gold_prompt_exemplars、8 套 director_sensory_recipes 视听配方、"
            "全表蒸馏提示词与 FACS/对白/道具/场景/俗语勘误），保留本地已压缩 WebP 图片资产。"
        )
        if "v2.1.0 金标版" not in prev_sum:
            mod_sec["summary"] = (prev_sum + v21_note).strip()
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        json.dumps(
            {
                "status": "upgraded_to_v2.1.0",
                "database_bytes": new_bytes,
                "database_sha256": new_sha,
                "fts_total_rows": fts_total,
                "taxonomy_entries": total_taxonomy_entries,
                "tables": counts,
                "new_broken_images": 0,
                "backup_dir": str(backup_target),
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
