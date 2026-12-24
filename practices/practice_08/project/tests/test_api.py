import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

from server import Handler, api


class API(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = str(Path(directory.name) / "tasks.json")

    def test_lifecycle(self):
        route = "/api/tasks"
        self.assertEqual(api(self.path, "GET", route), (200, []))
        task = {"id": 1, "title": "Демо", "status": "open"}
        self.assertEqual(api(self.path, "POST", route, {"title": " Демо "}), (201, task))
        for action, status in [("done", "done"), ("reopen", "open")]:
            task["status"] = status
            self.assertEqual(api(self.path, "POST", route + "/1/" + action), (200, [task]))
            self.assertEqual(api(self.path, "GET", route), (200, [task]))
        self.assertEqual(api(self.path, "POST", route + "/99/done")[0], 404)

    def test_invalid(self):
        for value in ["  ", 42, "а" * 121, None]:
            self.assertEqual(api(self.path, "POST", "/api/tasks", {"title": value})[0], 400)
        self.assertEqual(api(self.path, "GET", "/api/tasks"), (200, []))

    def test_http_without_network(self):
        class Connection:
            def makefile(self, mode, *args):
                return BytesIO(self.request)

            def sendall(self, data):
                self.output.extend(data)

        def send(method, route, payload=b""):
            conn = Connection()
            conn.output = bytearray()
            conn.request = (f"{method} {route} HTTP/1.0\r\nContent-Type: application/json\r\n"
                            f"Content-Length: {len(payload)}\r\n\r\n").encode() + payload
            Handler(conn, ("127.0.0.1", 0), SimpleNamespace(data=self.path))
            header, content = conn.output.split(b"\r\n\r\n")
            return int(header.split()[1]), content

        for url in ["/", "/theme.css", "/app.js", "/orbit.svg", "/prototype.html",
                    "/vendor/bootstrap.min.css"]:
            self.assertEqual(send("GET", url)[0], 200)
        self.assertEqual(send("GET", "/../server.py")[0], 404)
        self.assertEqual(send("POST", "/api/tasks", b"bad")[0], 400)
        status, body = send("POST", "/api/tasks", b'{"title":"Test"}')
        self.assertEqual(status, 201)
        self.assertEqual(json.loads(send("GET", "/api/tasks")[1]), [json.loads(body)])
