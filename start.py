#!/usr/bin/env python3
"""Build the contest index and start a local web server."""
from __future__ import annotations

import argparse
import http.server
import socketserver
import webbrowser
from pathlib import Path

from generate import build_index
import json

ROOT = Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser(description="Запустить AI CONTEST локально")
    parser.add_argument("--port", type=int, default=8000, help="Порт локального сервера (по умолчанию 8000)")
    parser.add_argument("--no-browser", action="store_true", help="Не открывать браузер автоматически")
    args = parser.parse_args()

    index = build_index()
    (ROOT / "contests-index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Индекс обновлён: {len(index['contests'])} соревнований, {sum(len(c['models']) for c in index['contests'])} работ.")
    for warning in index["warnings"]:
        print(f"Предупреждение: {warning}")

    handler = lambda *handler_args, **handler_kwargs: http.server.SimpleHTTPRequestHandler(*handler_args, directory=str(ROOT), **handler_kwargs)
    try:
        with socketserver.ThreadingTCPServer(("127.0.0.1", args.port), handler) as server:
            server.allow_reuse_address = True
            url = f"http://127.0.0.1:{args.port}/"
            print(f"AI CONTEST запущен: {url}")
            print("Чтобы остановить сервер, нажми Ctrl+C.")
            if not args.no_browser:
                webbrowser.open(url)
            server.serve_forever()
    except OSError as exc:
        raise SystemExit(f"Не удалось запустить сервер на порту {args.port}: {exc}")
    except KeyboardInterrupt:
        print("\nСервер остановлен.")


if __name__ == "__main__":
    main()
