"""jetvps — JetVPS from the terminal (the same commands as `npx jetvps`). https://jetvps.cloud/developers/"""

from __future__ import annotations

import argparse
import json
import os
import re
import stat
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from . import __version__
from .client import JetVPS, JetVPSError

CABINET = "https://console.jetvps.cloud"
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


class Usage(Exception):
    pass


# ───────── config ─────────
def config_file() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")
    return Path(base) / "jetvps" / "config.json"


def read_config() -> Dict[str, Any]:
    try:
        return json.loads(config_file().read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def write_config(cfg: Dict[str, Any]) -> None:
    f = config_file()
    f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    f.write_text(json.dumps(cfg, indent=2) + "\n", "utf-8")
    f.chmod(stat.S_IRUSR | stat.S_IWUSR)


# ───────── output ─────────
def rub(v: Any) -> str:
    if v in (None, ""):
        return "—"
    n = float(v)
    s = f"{n:,.2f}".rstrip("0").rstrip(".").replace(",", " ")
    return f"{s} ₽"


def day(v: Any) -> str:
    return str(v)[:10] if v else "—"


def table(rows: List[Dict[str, Any]], cols: List[str]) -> str:
    if not rows:
        return "(nothing)"
    cells = [[str(r.get(c) if r.get(c) is not None else "") for c in cols] for r in rows]
    w = [max(len(c), *(len(r[i]) for r in cells)) for i, c in enumerate(cols)]
    line = lambda vals: "  ".join(v.ljust(w[i]) for i, v in enumerate(vals)).rstrip()  # noqa: E731
    return "\n".join([line([c.upper() for c in cols]), *(line(r) for r in cells)])


def emit(a: argparse.Namespace, data: Any, human: Callable[[], str]) -> None:
    print(json.dumps(data, ensure_ascii=False, indent=2) if a.json else human())


def confirm(a: argparse.Namespace, question: str) -> bool:
    if a.yes:
        return True
    if not sys.stdin.isatty():
        raise Usage(f"{question} — add --yes to confirm")
    return input(f"{question} [y/N] ").strip().lower() in ("y", "yes", "д", "да")


def resolve_server(jv: JetVPS, ref: Optional[str]) -> Dict[str, Any]:
    if not ref:
        raise Usage("server id, public id, label or hostname is required")
    if UUID.match(ref):
        return jv.server(ref)
    hit = [s for s in jv.servers(limit=200) or [] if ref in (s.get("public_id"), s.get("label"), s.get("hostname"), s.get("ipv4"))]
    if len(hit) == 1:
        return hit[0]
    if hit:
        raise Usage(f'"{ref}" matches {len(hit)} servers — use the public id')
    raise Usage(f'server "{ref}" not found (jetvps servers)')


# ───────── commands ─────────
def c_login(jv: JetVPS, a: argparse.Namespace) -> None:
    key = a.key or (input("API key: ").strip() if sys.stdin.isatty() else "")
    if not key.startswith("jv_"):
        raise Usage(f"an API key starts with jv_ (create one: {CABINET}/app/developers)")
    me = JetVPS(api_key=key, base_url=jv.base_url).me()
    write_config({**read_config(), "api_key": key})
    print(f"Logged in as {me.get('email') or me.get('display_name') or me.get('public_id')}. Key saved to {config_file()}")


def c_logout(jv: JetVPS, a: argparse.Namespace) -> None:
    cfg = read_config()
    cfg.pop("api_key", None)
    if cfg:
        write_config(cfg)
    elif config_file().exists():
        config_file().unlink()
    print("Logged out.")


def c_whoami(jv: JetVPS, a: argparse.Namespace) -> None:
    me = jv.me()
    emit(a, me, lambda: f"{me.get('display_name') or ''} <{me.get('email') or 'no email'}> · id {me.get('public_id')} · balance {rub(me.get('balance_rub'))}")


def c_balance(jv: JetVPS, a: argparse.Namespace) -> None:
    b = jv.balance()
    up = f" · upcoming {rub(b.get('upcoming_charges_rub'))} on {day(b.get('next_charge_at'))}" if float(b.get("upcoming_charges_rub") or 0) else ""
    emit(a, b, lambda: f"Balance: {rub(b.get('amount_rub'))}{up}")


def c_locations(jv: JetVPS, a: argparse.Namespace) -> None:
    ls = jv.locations()
    rows = [{"code": x["code"], "city": f"{x.get('flag') or ''} {x.get('city') or x.get('name')}", "plans": x.get("plans_count"), "from": rub(x.get("price_from_rub"))} for x in ls if x.get("on_sale", True)]
    emit(a, ls, lambda: table(rows, ["code", "city", "plans", "from"]))


def c_plans(jv: JetVPS, a: argparse.Namespace) -> None:
    ps = jv.plans(location=a.location, hardware=a.hardware, price_max=a.max, limit=a.limit)
    rows = [
        {
            "code": p["code"],
            "cpu": p.get("hardware_label") or p.get("cpu_label") or "",
            "config": p.get("config_label") or f"{p['vcpu']} vCPU · {p['ram_gb']} GB · {p['disk_gb']} GB",
            "where": ",".join(x["code"] for x in p.get("locations") or []),
            "month": rub(p.get("month_price_rub")) + (" *" if p.get("offer") else ""),
        }
        for p in ps
    ]
    note = "\n* special offer, one per account" if any(p.get("offer") for p in ps) else ""
    emit(a, ps, lambda: table(rows, ["code", "cpu", "config", "where", "month"]) + note)


def c_os(jv: JetVPS, a: argparse.Namespace) -> None:
    os_ = jv.os()
    emit(a, os_, lambda: table([{"code": o["code"], "name": o["name"], "default": "yes" if o.get("is_default") else ""} for o in os_], ["code", "name", "default"]))


def c_status(jv: JetVPS, a: argparse.Namespace) -> None:
    s = jv.status()
    print(json.dumps(s, ensure_ascii=False, indent=2))


def _order_body(a: argparse.Namespace) -> Dict[str, Any]:
    if not a.plan or not a.location:
        raise Usage("--plan CODE --location CODE are required")
    return {"plan_code": a.plan, "location_code": a.location, "os_code": a.os or "ubuntu-24.04", "period_months": a.months, "quantity": a.qty, "server_name": a.name, "accept_terms": True}


def _quote_text(q: Dict[str, Any]) -> str:
    lines = [f"{x['label']}: {rub(x['amount_rub'])}" for x in q.get("lines") or []]
    return "\n".join([*lines, f"Total: {rub(q.get('total_rub'))}" + ("" if q.get("available") else " (out of stock now)")])


def c_quote(jv: JetVPS, a: argparse.Namespace) -> None:
    q = jv.quote(**_order_body(a))
    emit(a, q, lambda: _quote_text(q))


def c_order(jv: JetVPS, a: argparse.Namespace) -> None:
    body = _order_body(a)
    q = jv.quote(**body)
    if not q.get("available"):
        raise Usage("this plan is out of stock in this location right now")
    print(_quote_text(q) + " — by ordering you accept the offer https://jetvps.cloud/legal/offer/")
    if not confirm(a, "Create the order?"):
        print("Cancelled.")
        return
    order = jv.create_order(**body)
    if not a.pay:
        emit(a, order, lambda: f"Order {order['public_id']} created: {rub(order['amount_rub'])}. Pay: {CABINET}/app/order/{order['id']} (or --pay from the balance)")
        return
    paid = jv.pay_order(order["id"])
    emit(a, paid, lambda: "Paid from the balance. The server is being created — usually about a minute: jetvps servers")


def c_servers(jv: JetVPS, a: argparse.Namespace) -> None:
    ss = jv.servers(limit=200) or []
    rows = [
        {
            "id": s["public_id"],
            "name": s.get("label") or s.get("hostname"),
            "status": s.get("power_state") if s.get("status") == "active" else s.get("status"),
            "ip": s.get("ipv4") or "",
            "where": (s.get("location") or {}).get("city") or (s.get("location") or {}).get("code"),
            "paid": day(s.get("paid_until")),
            "auto": "on" if s.get("auto_renew") else "off",
        }
        for s in ss
    ]
    emit(a, ss, lambda: table(rows, ["id", "name", "status", "ip", "where", "paid", "auto"]))


def c_server(jv: JetVPS, a: argparse.Namespace) -> None:
    s = resolve_server(jv, a.ref)
    p, loc, os_ = s.get("plan") or {}, s.get("location") or {}, s.get("os") or {}
    emit(
        a,
        s,
        lambda: "\n".join(
            [
                f"{s.get('label') or s.get('hostname')}  ({s['public_id']})",
                f"status     {s['status']}" + (f" · {s.get('power_state')}" if s["status"] == "active" else ""),
                f"plan       {p.get('code')} · {p.get('vcpu')} vCPU · {p.get('ram_gb')} GB RAM · {p.get('disk_gb')} GB",
                f"location   {loc.get('flag') or ''} {loc.get('city') or loc.get('code')}",
                f"os         {os_.get('name') or os_.get('code')}",
                f"ip         {s.get('ipv4') or '—'}" + (f"  {s['ipv6']}" if s.get("ipv6") else ""),
                f"paid until {day(s.get('paid_until'))} · auto-renew {'on' if s.get('auto_renew') else 'off'}",
                f"cabinet    {CABINET}/app/servers/{s['id']}",
            ]
        ),
    )


def _power(action: str) -> Callable[[JetVPS, argparse.Namespace], None]:
    def run(jv: JetVPS, a: argparse.Namespace) -> None:
        s = resolve_server(jv, a.ref)
        r = jv.action(s["id"], action)
        emit(a, r, lambda: f"{action}: {s.get('label') or s['public_id']} — {r.get('status')}")

    return run


def c_password(jv: JetVPS, a: argparse.Namespace) -> None:
    s = resolve_server(jv, a.ref)
    c = jv.reveal_password(s["id"])
    emit(a, c, lambda: "\n".join(x for x in [f"user      {c.get('username')}", f"password  {c.get('password')}", f"ssh       {c['ssh_command']}" if c.get("ssh_command") else ""] if x))


def c_rename(jv: JetVPS, a: argparse.Namespace) -> None:
    s = resolve_server(jv, a.ref)
    r = jv.update_server(s["id"], label=a.label)
    emit(a, r, lambda: f"Renamed to {a.label}.")


def c_autorenew(jv: JetVPS, a: argparse.Namespace) -> None:
    s = resolve_server(jv, a.ref)
    r = jv.update_server(s["id"], auto_renew=a.state == "on")
    emit(a, r, lambda: f"Auto-renewal {a.state} for {s.get('label') or s['public_id']}.")


def c_renew(jv: JetVPS, a: argparse.Namespace) -> None:
    s = resolve_server(jv, a.ref)
    order = jv.renew(s["id"], a.months)
    if not a.pay:
        emit(a, order, lambda: f"Renewal order {order['public_id']}: {rub(order['amount_rub'])}. Pay with --pay (balance) or {CABINET}/app/order/{order['id']}")
        return
    if not confirm(a, f"Pay {rub(order['amount_rub'])} from the balance?"):
        print("Cancelled.")
        return
    paid = jv.pay_order(order["id"])
    emit(a, paid, lambda: f"Renewed: {s.get('label') or s['public_id']} (+{order['period_months']} mo, {rub(order['amount_rub'])}).")


def c_delete(jv: JetVPS, a: argparse.Namespace) -> None:
    s = resolve_server(jv, a.ref)
    if not confirm(a, f"Delete {s.get('label') or s.get('hostname')} ({s['public_id']}) and ALL its data? This cannot be undone"):
        print("Cancelled.")
        return
    r = jv.delete_server(s["id"], s["public_id"])
    emit(a, r, lambda: f"Deleting {s['public_id']}.")


def c_tickets(jv: JetVPS, a: argparse.Namespace) -> None:
    ts = jv.tickets() or []
    rows = [{"id": t["public_id"], "subject": t["subject"], "status": t["status"], "unread": t.get("unread") or "", "updated": day(t.get("last_message_at"))} for t in ts]
    emit(a, ts, lambda: table(rows, ["id", "subject", "status", "unread", "updated"]))


def c_ticket(jv: JetVPS, a: argparse.Namespace) -> None:
    tid = a.id
    if not UUID.match(tid):
        tid = next((t["id"] for t in jv.tickets() or [] if t.get("public_id") == tid), tid)
    t = jv.ticket(tid)
    print(json.dumps(t, ensure_ascii=False, indent=2))


def _common(defaults: bool) -> argparse.ArgumentParser:
    """Global flags work before and after the command; the copy on subcommands must not reset them (SUPPRESS)."""
    c = argparse.ArgumentParser(add_help=False)
    d = {} if defaults else {"default": argparse.SUPPRESS}
    c.add_argument("--json", action="store_true", help="machine-readable output", **d)
    c.add_argument("--api-key", help="or JETVPS_API_KEY", **d)
    c.add_argument("--api-url", help="or JETVPS_API_URL (default https://api.jetvps.cloud)", **d)
    c.add_argument("--lang", choices=["ru", "en"], help="language of API messages", **d)
    c.add_argument("-y", "--yes", action="store_true", help="do not ask for confirmation", **d)
    return c


def build_parser() -> argparse.ArgumentParser:
    common = _common(False)
    p = argparse.ArgumentParser(prog="jetvps", description="JetVPS from the terminal — https://jetvps.cloud", parents=[_common(True)])
    p.add_argument("--version", action="version", version=f"jetvps {__version__}")
    sub = p.add_subparsers(dest="cmd", metavar="command")

    def cmd(name: str, fn: Callable, help_: str, aliases: Optional[List[str]] = None) -> argparse.ArgumentParser:
        sp = sub.add_parser(name, help=help_, parents=[common], aliases=aliases or [])
        sp.set_defaults(fn=fn)
        return sp

    cmd("login", c_login, "save your API key").add_argument("--key")
    cmd("logout", c_logout, "forget the saved key")
    cmd("whoami", c_whoami, "who the key belongs to")
    cmd("balance", c_balance, "balance and upcoming charges")
    cmd("locations", c_locations, "cities and data centres")
    pl = cmd("plans", c_plans, "plans on sale")
    pl.add_argument("--location")
    pl.add_argument("--hardware")
    pl.add_argument("--max", type=float)
    pl.add_argument("--limit", type=int, default=100)
    cmd("os", c_os, "operating systems")
    cmd("status", c_status, "service status")
    for name, fn, help_ in (("quote", c_quote, "price of a configuration"), ("order", c_order, "order a server")):
        o = cmd(name, fn, help_)
        o.add_argument("--plan")
        o.add_argument("--location")
        o.add_argument("--os")
        o.add_argument("--months", type=int, default=1)
        o.add_argument("--qty", type=int, default=1)
        o.add_argument("--name")
        o.add_argument("--pay", action="store_true", help="pay from the balance")
    cmd("servers", c_servers, "your servers", aliases=["ls"])
    for name, fn, help_ in (
        ("server", c_server, "server details"),
        ("start", _power("start"), "power on"),
        ("stop", _power("stop"), "power off"),
        ("reboot", _power("reboot"), "reboot"),
        ("password", c_password, "show root password"),
        ("delete", c_delete, "delete a server (irreversible)"),
    ):
        cmd(name, fn, help_).add_argument("ref", help="public id, label, hostname, IP or uuid")
    rn = cmd("rename", c_rename, "rename a server")
    rn.add_argument("ref")
    rn.add_argument("label")
    ar = cmd("autorenew", c_autorenew, "auto-renewal on/off")
    ar.add_argument("ref")
    ar.add_argument("state", choices=["on", "off"])
    rw = cmd("renew", c_renew, "renewal order")
    rw.add_argument("ref")
    rw.add_argument("--months", type=int, default=1)
    rw.add_argument("--pay", action="store_true", help="pay from the balance")
    cmd("tickets", c_tickets, "your tickets")
    cmd("ticket", c_ticket, "a ticket with messages").add_argument("id")
    return p


def main(argv: Optional[List[str]] = None) -> int:
    p = build_parser()
    a = p.parse_args(argv)
    if not getattr(a, "fn", None):
        p.print_help()
        return 0
    cfg = read_config()
    jv = JetVPS(
        api_key=a.api_key or os.environ.get("JETVPS_API_KEY") or cfg.get("api_key"),
        base_url=a.api_url or os.environ.get("JETVPS_API_URL") or cfg.get("api_url"),
        locale=a.lang or os.environ.get("JETVPS_LANG"),
        user_agent=f"jetvps-cli-python/{__version__}",
    )
    try:
        a.fn(jv, a)
        return 0
    except Usage as e:
        print(str(e), file=sys.stderr)
        return 2
    except JetVPSError as e:
        hint = f" — run: jetvps login (keys: {CABINET}/app/developers)" if e.status == 401 else ""
        print(f"Error {e.code}: {e.message}{hint}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
