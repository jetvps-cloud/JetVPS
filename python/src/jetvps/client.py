"""Thin, dependency-free client for the JetVPS API (stdlib urllib). Every method returns the `data` of the API
envelope (dicts and lists, as in the OpenAPI schema https://api.jetvps.cloud/api/openapi.json) and raises
:class:`JetVPSError` on an error answer."""

from __future__ import annotations

import json
import os
import platform
import time
import uuid
from typing import Any, Mapping, Optional
from urllib import error, parse, request

DEFAULT_BASE_URL = "https://api.jetvps.cloud"
_VERSION = "0.1.0"


class JetVPSError(Exception):
    """An error answer: `code` is stable (e.g. ``catalog.out_of_stock``, ``billing.insufficient_balance``)."""

    def __init__(self, status: int, code: str, message: str, details: Optional[dict] = None, request_id: Optional[str] = None):
        super().__init__(f"{code}: {message}")
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}
        self.request_id = request_id


class JetVPS:
    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout: float = 30.0,
        locale: Optional[str] = None,
        user_agent: str = "",
    ) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("JETVPS_API_KEY") or None
        self.base_url = (base_url or os.environ.get("JETVPS_API_URL") or DEFAULT_BASE_URL).rstrip("/")
        self.timeout = timeout
        self._headers = {
            "Accept": "application/json",
            "User-Agent": f"jetvps-sdk-python/{_VERSION} python/{platform.python_version()} {user_agent}".strip(),
        }
        if locale:
            self._headers["Accept-Language"] = locale

    # ───────── transport ─────────
    def request(
        self,
        method: str,
        path: str,
        query: Optional[Mapping[str, Any]] = None,
        body: Any = None,
        idempotency_key: Optional[str] = None,
    ) -> Any:
        url = self.base_url + path
        pairs = []
        for k, v in (query or {}).items():
            if v is None or v == "":
                continue
            for one in v if isinstance(v, (list, tuple)) else [v]:
                pairs.append((k, str(one).lower() if isinstance(one, bool) else str(one)))
        if pairs:
            url += "?" + parse.urlencode(pairs)
        headers = dict(self._headers)
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode()
        for attempt in range(3):
            req = request.Request(url, data=data, headers=headers, method=method.upper())
            try:
                with request.urlopen(req, timeout=self.timeout) as res:  # noqa: S310 — https API URL
                    status, raw = res.status, res.read()
            except error.HTTPError as e:
                status, raw = e.code, e.read()
                retry = e.headers.get("Retry-After") if e.headers else None
                if status == 429 and attempt < 2 and retry and retry.isdigit() and 0 < int(retry) <= 10:
                    time.sleep(int(retry))
                    continue
                payload = _json(raw)
                err = (payload or {}).get("error") or {}
                raise JetVPSError(
                    status,
                    err.get("code") or f"http.{status}",
                    err.get("message") or raw[:200].decode("utf-8", "replace"),
                    err.get("details"),
                    e.headers.get("x-request-id") if e.headers else None,
                ) from None
            except error.URLError as e:
                raise JetVPSError(0, "network.error", str(e.reason)) from None
            if status in (202, 204) or not raw:
                return None
            payload = _json(raw)
            return payload["data"] if isinstance(payload, dict) and "data" in payload else payload
        raise JetVPSError(429, "rate_limited", "too many requests")  # pragma: no cover

    # ───────── public: no key needed ─────────
    def meta(self) -> Any:
        return self.request("GET", "/v1/meta")

    def status(self) -> Any:
        return self.request("GET", "/v1/status")

    def locations(self) -> Any:
        return self.request("GET", "/v1/catalog/locations")

    def os(self) -> Any:
        return self.request("GET", "/v1/catalog/os")

    def plans(self, **filters: Any) -> Any:
        """Filters: location="de-fra", hardware, tier, vcpu_min, ram_min, price_max, sort, limit…"""
        return self.request("GET", "/v1/catalog/plans", query=filters)

    def plan(self, code: str) -> Any:
        return self.request("GET", f"/v1/catalog/plans/{parse.quote(code)}")

    def quote(self, **body: Any) -> Any:
        """plan_code, location_code, os_code, period_months, promo_code… — the exact price."""
        return self.request("POST", "/v1/catalog/quote", body=body)

    # ───────── account ─────────
    def me(self) -> Any:
        return self.request("GET", "/v1/me")

    def balance(self) -> Any:
        return self.request("GET", "/v1/me/balance")

    def ledger(self, **query: Any) -> Any:
        return self.request("GET", "/v1/me/ledger", query=query)

    # ───────── servers ─────────
    def servers(self, **query: Any) -> Any:
        return self.request("GET", "/v1/services", query=query)

    def server(self, service_id: str) -> Any:
        return self.request("GET", f"/v1/services/{service_id}")

    def update_server(self, service_id: str, label: Optional[str] = None, auto_renew: Optional[bool] = None) -> Any:
        body = {k: v for k, v in {"label": label, "auto_renew": auto_renew}.items() if v is not None}
        return self.request("PATCH", f"/v1/services/{service_id}", body=body)

    def action(self, service_id: str, action: str, **extra: Any) -> Any:
        """start, stop, force_stop, reboot, reinstall (os_code, confirm=True), reset_password, set_password."""
        return self.request("POST", f"/v1/services/{service_id}/actions", body={"action": action, **extra})

    def server_action(self, service_id: str, action_id: str) -> Any:
        return self.request("GET", f"/v1/services/{service_id}/actions/{action_id}")

    def reveal_password(self, service_id: str) -> Any:
        return self.request("POST", f"/v1/services/{service_id}/credentials/reveal")

    def renew(self, service_id: str, months: int = 1) -> Any:
        """Creates a renewal order; pay it with :meth:`pay_order`."""
        return self.request("POST", f"/v1/services/{service_id}/renew", body={"period_months": months})

    def delete_server(self, service_id: str, confirm: str) -> Any:
        """Irreversible: ``confirm`` is the server's public id."""
        return self.request("DELETE", f"/v1/services/{service_id}", body={"confirm": confirm})

    # ───────── orders ─────────
    def orders(self, **query: Any) -> Any:
        return self.request("GET", "/v1/orders", query=query)

    def order(self, order_id: str) -> Any:
        return self.request("GET", f"/v1/orders/{order_id}")

    def create_order(self, idempotency_key: Optional[str] = None, **body: Any) -> Any:
        body.setdefault("accept_terms", True)
        return self.request("POST", "/v1/orders", body=body, idempotency_key=idempotency_key or str(uuid.uuid4()))

    def pay_order(self, order_id: str, method: str = "balance", idempotency_key: Optional[str] = None) -> Any:
        """Pays from the balance (card / SBP payments are made by a human in the cabinet)."""
        return self.request(
            "POST", f"/v1/orders/{order_id}/pay", body={"method": method}, idempotency_key=idempotency_key or str(uuid.uuid4())
        )

    def cancel_order(self, order_id: str) -> Any:
        return self.request("POST", f"/v1/orders/{order_id}/cancel")

    # ───────── support ─────────
    def tickets(self, **query: Any) -> Any:
        return self.request("GET", "/v1/tickets", query=query)

    def ticket(self, ticket_id: str) -> Any:
        return self.request("GET", f"/v1/tickets/{ticket_id}")

    def create_ticket(self, subject: str, body: str, **extra: Any) -> Any:
        return self.request("POST", "/v1/tickets", body={"subject": subject, "body": body, **extra})


def _json(raw: bytes) -> Any:
    try:
        return json.loads(raw.decode("utf-8")) if raw else None
    except ValueError:
        return None
