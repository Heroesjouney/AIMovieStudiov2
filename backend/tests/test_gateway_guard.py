"""
Run from the backend folder: python -m unittest tests.test_gateway_guard

No route handler runs here. The app's real middleware is built around a stand-in that only notes what reached it.
"""

import asyncio
import json
import os
import re
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.routing import APIRoute

from app import app

# The gateway reads its operations from this copy, and its own tests check that each has a flow step.
SAVED = Path(__file__).parents[2] / ".agents/skills/aimovie-cli/references/openapi.json"
CHANGING = {"post", "put", "patch", "delete"}
KNOWN = [
    {"x-aimovie-client": "studio-cli"},
    {"x-aimovie-client": "studio-ui"},
    {"sec-fetch-site": "same-origin"},
]
STRANGERS = [{}, {"x-aimovie-client": "curl"}, {"sec-fetch-site": "cross-site"}, {"sec-fetch-site": "none"}]
ALIASES = {
    ("GET", "/api/projects"),
    ("POST", "/api/projects"),
    ("POST", "/api/assets"),
    ("POST", "/api/scenes"),
    ("POST", "/api/shots"),
}


def registered_operations(routes, prefix=""):
    for route in routes:
        if isinstance(route, APIRoute):
            for method in route.methods:
                yield method, prefix + route.path_format
        elif (router := getattr(route, "original_router", None)) is not None:
            # Newer FastAPI versions keep included routers in the registry.
            yield from registered_operations(router.routes, prefix + route.include_context.prefix)


def operations(changing):
    for method, path in registered_operations(app.routes):
        if (method.lower() in CHANGING) == changing:
            yield method, re.sub(r"\{[^}]+\}", "x", path)


class GatewayGuardTest(unittest.TestCase):
    def setUp(self):
        self.reached = []

        async def studio(scope, receive, send):
            self.reached.append((scope["method"], scope["path"]))
            await send({"type": "http.response.start", "status": 204, "headers": []})
            await send({"type": "http.response.body", "body": b""})

        with patch.object(app, "router", studio):
            self.stack = app.build_middleware_stack()
        environment = patch.dict(os.environ)
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop("AIMOVIE_GATEWAY_GUARD", None)

    def request(self, method, path, headers=None):
        sent = []

        async def receive():
            raise AssertionError("The guard must not read the body")

        async def send(message):
            sent.append(message)

        scope = {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "scheme": "http", "method": method,
            "path": path, "raw_path": path.encode(), "root_path": "", "query_string": b"",
            "headers": [(name.encode(), value.encode()) for name, value in (headers or {}).items()],
            "client": ("127.0.0.1", 1), "server": ("127.0.0.1", 8001),
        }
        asyncio.run(self.stack(scope, receive, send))
        body = b"".join(message.get("body", b"") for message in sent[1:])
        return sent[0]["status"], {name.decode(): value.decode() for name, value in sent[0]["headers"]}, body

    def test_the_gateway_knows_every_operation(self):
        def described(schema):
            return {(method.upper(), path, operation["operationId"])
                    for path, methods in schema["paths"].items() for method, operation in methods.items()}

        self.assertEqual(described(json.loads(SAVED.read_text(encoding="utf-8"))), described(app.openapi()),
                         "Update the saved schema, then give each new operation its class and flow step")

    def test_every_change_without_a_known_client_is_refused(self):
        changes = list(operations(changing=True))
        self.assertGreater(len(changes), 50)
        for method, path in changes:
            for headers in STRANGERS:
                with self.subTest(method=method, path=path, headers=headers):
                    status, _, body = self.request(method, path, headers)
                    self.assertEqual(status, 403)
                    answer = json.loads(body)
                    self.assertEqual(answer["code"], "gateway.required")
                    self.assertIn("studio.cjs call OPERATION", answer["detail"])
                    self.assertIn("reload the page", answer["detail"])
        self.assertEqual(self.reached, [])

    def test_route_coverage_includes_the_proxy_compatible_aliases(self):
        documented = {(method.upper(), path) for path, methods in app.openapi()["paths"].items()
                      for method in methods}
        self.assertEqual(set(registered_operations(app.routes)), documented | ALIASES)

    def test_known_clients_reach_every_route(self):
        for operation in operations(changing=True):
            for headers in KNOWN:
                with self.subTest(operation=operation, headers=headers):
                    self.reached.clear()
                    self.assertEqual(self.request(*operation, headers)[0], 204)
                    self.assertEqual(self.reached, [operation])

    def test_reads_and_preflight_pass(self):
        for operation in operations(changing=False):
            self.assertEqual(self.request(*operation)[0], 204, operation)
        preflight = {"origin": "http://example.test", "access-control-request-method": "POST",
                     "access-control-request-headers": "x-aimovie-client"}
        self.assertEqual(self.request("OPTIONS", "/api/projects/", preflight)[0], 200)

    def test_a_refusal_carries_the_cors_headers(self):
        status, headers, _ = self.request("POST", "/api/projects/", {"origin": "http://example.test"})
        self.assertEqual((status, headers.get("access-control-allow-origin")), (403, "*"))

    def test_warn_mode_lets_the_change_through_and_logs_it(self):
        os.environ["AIMOVIE_GATEWAY_GUARD"] = "warn"
        with self.assertLogs("uvicorn.error", "WARNING") as logs:
            self.assertEqual(self.request("DELETE", "/api/projects/x")[0], 204)
        self.assertIn("DELETE /api/projects/x", logs.output[0])

    def test_an_unknown_mode_refuses(self):
        for mode in ["", "off", "block"]:
            os.environ["AIMOVIE_GATEWAY_GUARD"] = mode
            self.assertEqual(self.request("POST", "/api/projects/")[0], 403, mode)


if __name__ == "__main__":
    unittest.main()
