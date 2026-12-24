"""Loopback-only adapter for the practice 5 task tracker."""
import argparse
import json
import re
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from src import task_cli

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css",
         ".svg": "image/svg+xml"}
FILES = {"/" + p.relative_to(WEB).as_posix(): p for p in WEB.rglob("*")
         if p.suffix in TYPES and p.is_file()}
FILES["/"] = WEB / "index.html"


def api(path, method, route, body=None):
    if route == "/api/tasks" and method == "GET":
        return 200, task_cli.list_tasks(path, None)
    if method == "POST":
        if route == "/api/tasks":
            title = body.get("title") if isinstance(body, dict) else None
            if not isinstance(title, str) or not 1 <= len(title.strip()) <= 120:
                return 400, {"error": "Введите от 1 до 120 символов."}
            return 201, task_cli.add_task(path, title.strip())
        match = re.fullmatch(r"/api/tasks/(\d{1,15})/(done|reopen)", route)
        if match:
            operation = task_cli.mark_done if match[2] == "done" else task_cli.reopen_task
            try:
                operation(path, int(match[1]))
            except KeyError:
                return 404, {"error": "Задача не найдена. Обновите страницу."}
            return 200, task_cli.list_tasks(path, None)
    return 404, {"error": "Ресурс не найден."}


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data, mime="application/json"):
        if mime == "application/json":
            data = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        route = urlsplit(self.path).path
        if route in FILES:
            file = FILES[route]
            self.reply(200, file.read_bytes(), TYPES[file.suffix])
        else:
            self.reply(*api(self.server.data, "GET", route))

    def do_POST(self):
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {"error": "Ожидается JSON."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError
            body = json.loads(self.rfile.read(length))
        except ValueError:
            return self.reply(400, {"error": "Некорректный запрос."})
        self.reply(*api(self.server.data, "POST", urlsplit(self.path).path, body))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8088)
    parser.add_argument("--data", default=task_cli.DEFAULT_DATA_FILE)
    args = parser.parse_args()
    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.data = args.data
        print(f"http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
