"""Client and CLI against a local fake API (no network)."""

from __future__ import annotations

import io
import json
import os
import tempfile
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer

from jetvps import JetVPS, JetVPSError
from jetvps.cli import main, table

SEEN: list = []
SERVERS = [{"id": "11111111-1111-4111-8111-111111111111", "public_id": "123", "label": "web-01", "hostname": "a.jetvps.cloud", "ipv4": "1.2.3.4", "status": "active", "power_state": "running", "auto_renew": True, "paid_until": "2026-12-25T00:00:00Z", "location": {"city": "Кёльн"}}]


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):  # quiet
        pass

    def _send(self, status, body, headers=None):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _route(self, method):
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        SEEN.append({"method": method, "path": self.path, "headers": dict(self.headers), "body": body})
        if self.path.startswith("/v1/catalog/plans"):
            return self._send(200, {"data": [{"code": "eco-1", "vcpu": 1, "ram_gb": "1", "disk_gb": 15, "month_price_rub": "290.00", "locations": [{"code": "de-cgn"}], "offer": {"limit_per_account": 1}}]})
        if self.path == "/v1/services?limit=200":
            if self.headers.get("Authorization") != "Bearer jv_live_ok":
                return self._send(401, {"error": {"code": "auth.required", "message": "login"}})
            return self._send(200, {"data": SERVERS})
        if self.path.endswith("/actions") and method == "POST":
            return self._send(202 if False else 200, {"data": {"id": "a1", "action": body["action"], "status": "queued"}})
        if self.path == "/v1/orders" and method == "POST":
            return self._send(409, {"error": {"code": "catalog.out_of_stock", "message": "no", "details": {"x": 1}}}, {"x-request-id": "rq"})
        return self._send(404, {"error": {"code": "not_found", "message": "nope"}})

    def do_GET(self):
        self._route("GET")

    def do_POST(self):
        self._route("POST")


class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = HTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.srv.server_port}"
        cls.cfg = tempfile.mkdtemp()
        os.environ["XDG_CONFIG_HOME"] = cls.cfg
        os.environ.pop("JETVPS_API_KEY", None)

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def setUp(self):
        SEEN.clear()

    def test_unwraps_and_filters(self):
        jv = JetVPS(base_url=self.url)
        plans = jv.plans(location="de-cgn", hardware=None, empty="")
        self.assertEqual(plans[0]["code"], "eco-1")
        self.assertEqual(SEEN[0]["path"], "/v1/catalog/plans?location=de-cgn")

    def test_error_code_and_idempotency(self):
        jv = JetVPS(api_key="jv_live_ok", base_url=self.url)
        with self.assertRaises(JetVPSError) as cm:
            jv.create_order(plan_code="x", location_code="de-cgn", os_code="ubuntu-24.04")
        e = cm.exception
        self.assertEqual((e.status, e.code, e.request_id, e.details), (409, "catalog.out_of_stock", "rq", {"x": 1}))
        self.assertTrue(SEEN[0]["headers"].get("Idempotency-Key"))
        self.assertTrue(SEEN[0]["body"]["accept_terms"])

    def test_cli_servers_and_reboot_by_label(self):
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(main(["--api-url", self.url, "--api-key", "jv_live_ok", "servers"]), 0)
            self.assertEqual(main(["reboot", "web-01", "--api-url", self.url, "--api-key", "jv_live_ok"]), 0)
        self.assertIn("web-01", out.getvalue())
        self.assertIn("reboot: web-01 — queued", out.getvalue())
        self.assertEqual(SEEN[-1]["body"], {"action": "reboot"})

    def test_cli_auth_error_hint(self):
        err = io.StringIO()
        with redirect_stderr(err):
            self.assertEqual(main(["servers", "--api-url", self.url]), 1)
        self.assertIn("jetvps login", err.getvalue())

    def test_table(self):
        self.assertEqual(table([{"a": "1", "b": "xx"}], ["a", "b"]), "A  B\n1  xx")


if __name__ == "__main__":
    unittest.main()
