#!/usr/bin/env python3
"""Scan contests/ and generate contests-index.json for AI CONTEST."""
from __future__ import annotations

import json
import mimetypes
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
CONTESTS_DIR = ROOT / "contests"
OUTPUT_FILE = ROOT / "contests-index.json"

TIME_TOKEN = re.compile(    
    r"(\d+)\s*(ч(?:ас(?:а|ов)?)?|h(?:r|ours?)?|м(?:ин(?:ут(?:а|ы)?)?)?|m(?:in(?:ute)?s?)?|с(?:ек(?:унд(?:а|ы)?)?)?|s(?:ec(?:ond)?s?)?)",
    re.IGNORECASE,
)

# All these extensions are read as UTF-8 text for line/character statistics.
TEXT_EXTENSIONS = {
    ".html", ".htm", ".md", ".markdown", ".mdown", ".txt", ".text", ".rst", ".log",
    ".csv", ".tsv", ".json", ".yaml", ".yml", ".xml", ".css", ".scss", ".sass", ".less",
    ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".ipynb", ".java", ".c", ".cpp",
    ".h", ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".sql", ".sh", ".bash", ".zsh",
    ".ps1", ".bat", ".cmd", ".ini", ".toml", ".conf", ".config", ".env", ".svelte", ".vue",
    ".astro", ".swift", ".kt", ".kts", ".dart", ".lua", ".r", ".tex", ".graphql", ".gql",
}   
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".svg", ".ico", ".tif", ".tiff"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".opus"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v", ".ogv"}
CODE_EXTENSIONS = TEXT_EXTENSIONS - {".html", ".htm", ".md", ".markdown", ".mdown", ".txt", ".text", ".rst", ".log", ".csv", ".tsv"}


def parse_duration(value: Any) -> int | None:
    """Convert e.g. '2м 56с', '1ч 54м 1с', '2m 56s' to seconds."""
    if value is None or str(value).strip() == "":
        return None
    raw = str(value).strip().lower()
    matches = list(TIME_TOKEN.finditer(raw))
    if not matches:
        return None
    residue = TIME_TOKEN.sub("", raw)
    if re.sub(r"[\s,.:;+]+", "", residue):
        return None

    total = 0
    for match in matches:
        amount = int(match.group(1))
        unit = match.group(2).lower()
        if unit.startswith("ч") or unit.startswith("h"):
            total += amount * 3600
        elif unit.startswith("м") or unit.startswith("m"):
            total += amount * 60
        else:
            total += amount
    return total


def read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8-sig") as file:
        data = json.load(file)
    if not isinstance(data, dict):
        raise ValueError("корневое значение data.json должно быть объектом")
    return data


def classify_file(path: Path) -> tuple[str, str]:
    ext = path.suffix.lower()
    mime_type, _ = mimetypes.guess_type(path.name)
    if ext in {".html", ".htm"}:
        return "html", mime_type or "text/html"
    if ext in {".md", ".markdown", ".mdown"}:
        return "markdown", "text/markdown"
    if ext in {".txt", ".text", ".rst", ".log"}:
        return "text", mime_type or "text/plain"
    if ext in IMAGE_EXTENSIONS:
        return "image", mime_type or "application/octet-stream"
    if ext == ".pdf":
        return "pdf", "application/pdf"
    if ext in AUDIO_EXTENSIONS:
        return "audio", mime_type or "application/octet-stream"
    if ext in VIDEO_EXTENSIONS:
        return "video", mime_type or "application/octet-stream"
    if ext in {".csv", ".tsv"}:
        return "csv", "text/csv" if ext == ".csv" else "text/tab-separated-values"
    if ext in CODE_EXTENSIONS:
        return "code", mime_type or "text/plain"
    return "download", mime_type or "application/octet-stream"


def file_metrics(path: Path, kind: str) -> tuple[int | None, int | None, int, int | None]:
    size = path.stat().st_size
    if kind not in {"html", "markdown", "text", "code", "csv"}:
        return None, None, size, None
    # Read text as UTF-8. Keep raw character count, plus content characters
    # without line-break characters for a meaningful average line length.
    source = path.read_text(encoding="utf-8-sig")
    lines = source.splitlines()
    line_characters = sum(len(line) for line in lines)
    return len(lines), len(source), size, line_characters


def build_index() -> dict[str, Any]:
    warnings: list[str] = []
    contests: list[dict[str, Any]] = []
    CONTESTS_DIR.mkdir(parents=True, exist_ok=True)

    # Keep the order from the existing contests-index.json. This file is the
    # visible contest-order source: manually rearranging its `contests` array
    # remains effective after the generator is run again. Newly added folders
    # are appended in filesystem order, without alphabetically rearranging the
    # contests already listed in the index.
    existing_order: list[str] = []
    if OUTPUT_FILE.is_file():
        try:
            previous_index = json.loads(OUTPUT_FILE.read_text(encoding="utf-8-sig"))
            previous_contests = previous_index.get("contests", []) if isinstance(previous_index, dict) else []
            if isinstance(previous_contests, list):
                existing_order = [
                    str(item.get("id"))
                    for item in previous_contests
                    if isinstance(item, dict) and item.get("id") is not None
                ]
        except (OSError, UnicodeError, json.JSONDecodeError):
            # If no readable index exists yet, retain the folder iteration order.
            existing_order = []

    order_rank = {contest_id: index for index, contest_id in enumerate(existing_order)}
    folders = [
        p for p in CONTESTS_DIR.iterdir()
        if p.is_dir() and not p.name.startswith(".")
    ]
    folders.sort(key=lambda folder: (0, order_rank[folder.name]) if folder.name in order_rank else (1, len(order_rank)))
    
    for folder in folders:
        data_path = folder / "data.json"
        if not data_path.is_file():
            warnings.append(f"{folder.name}: нет data.json — соревнование пропущено")
            continue
        try:
            data = read_json(data_path) 
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
            warnings.append(f"{folder.name}: ошибка чтения data.json ({exc}) — соревнование пропущено")
            continue

        metadata = data.get("models", {})
        if not isinstance(metadata, dict):
            warnings.append(f"{folder.name}: поле models должно быть объектом; для файлов использованы значения по умолчанию")
            metadata = {}

        # Each supported top-level file is one entry in the contest. data.json and
        # hidden/system files are metadata, not contest submissions.
        assets_config = data.get("assets", [])
        if not isinstance(assets_config, list):
            warnings.append(f"{folder.name}: поле assets должно быть массивом имён файлов; оно проигнорировано")
            assets_config = []
        supporting_assets = {str(item).replace("\\", "/").strip("/") for item in assets_config if str(item).strip()}

        # Preserve the participant order from data.json's `models` object.
        # JSON object insertion order is retained by Python's json module.
        # Files not listed in `models` are appended alphabetically afterwards.
        model_order = {str(name): index for index, name in enumerate(metadata.keys())}
        submission_files = sorted(
            (p for p in folder.iterdir()
             if p.is_file() and p.name != "data.json" and not p.name.startswith(".")
             and p.name not in supporting_assets and p.relative_to(folder).as_posix() not in supporting_assets),
            key=lambda p: (0, model_order[p.name]) if p.name in model_order else (1, p.name.casefold()),
        )
        models: list[dict[str, Any]] = []   
        found_names: set[str] = set()

        for submission in submission_files:
            config = metadata.get(submission.name, {})
            if not isinstance(config, dict):
                warnings.append(f"{folder.name}/{submission.name}: настройки должны быть объектом; использованы значения по умолчанию")
                config = {}
            found_names.add(submission.name)

            kind, mime_type = classify_file(submission)
            try:
                lines, characters, size_bytes, line_characters = file_metrics(submission, kind)
            except (OSError, UnicodeError) as exc:
                warnings.append(f"{folder.name}/{submission.name}: файл не удалось прочитать для подсчёта ({exc}); он останется доступен для скачивания")
                lines, characters, size_bytes, line_characters = None, None, submission.stat().st_size, None
                if kind in {"html", "markdown", "text", "code", "csv"}:
                    kind = "download"

            time_value = config.get("time")
            duration_seconds = parse_duration(time_value)
            if time_value not in (None, "") and duration_seconds is None:
                warnings.append(f"{folder.name}/{submission.name}: не удалось разобрать время {time_value!r}; оно не попадёт в расчёты")

            revisions = config.get("revisions")
            if revisions in (None, ""):
                revisions = None
            else:
                try:
                    revisions = max(0, int(revisions))
                except (TypeError, ValueError):
                    warnings.append(f"{folder.name}/{submission.name}: revisions должно быть целым неотрицательным числом")
                    revisions = None

            default_name = submission.stem.replace("-", " ").replace("_", " ").title()
            short_name = str(config.get("shortName") or default_name).strip()
            full_name = str(config.get("fullName") or short_name).strip()
            models.append({
                "fileName": submission.name,
                "file": f"contests/{folder.name}/{submission.name}",
                "shortName": short_name,
                "fullName": full_name,
                "time": str(time_value).strip() if time_value not in (None, "") else None,
                "durationSeconds": duration_seconds,
                "revisions": revisions,
                "codeLines": lines,
                "characters": characters,
                "lineCharacters": line_characters,
                "sizeBytes": size_bytes,
                "kind": kind,
                "mimeType": mime_type,
                "extension": submission.suffix.lower().lstrip("."),
            })

        for configured_name in metadata:
            if configured_name not in found_names:
                warnings.append(f"{folder.name}: настройки для {configured_name!r} не найдены среди файлов и проигнорированы")

        contests.append({
            "id": folder.name,
            "title": str(data.get("title") or folder.name).strip(),
            "description": str(data.get("description") or "").strip(),
            "date": str(data.get("date") or "").strip(),
            "prompt": str(data.get("prompt") or "").strip() or None,
            "models": models,
        })

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "contests": contests,
        "warnings": warnings,
    }


def main() -> int:
    try:
        index = build_index()
        OUTPUT_FILE.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError as exc:
        print(f"Не удалось создать индекс: {exc}", file=sys.stderr)
        return 1

    works = sum(len(contest["models"]) for contest in index["contests"])
    print(f"Готово: {len(index['contests'])} соревнований, {works} файлов-работ.")
    print(f"Индекс: {OUTPUT_FILE.name}")
    for warning in index["warnings"]:
        print(f"Предупреждение: {warning}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
