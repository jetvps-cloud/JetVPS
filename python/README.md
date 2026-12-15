# jetvps — Python SDK and CLI for JetVPS

Official Python client for the [JetVPS](https://jetvps.cloud) API — VPS and dedicated servers in Germany (Frankfurt, Cologne), billed in roubles. No dependencies (stdlib only), Python 3.9+.

Install from the repository root in a virtual environment.

```bash
python -m pip install ./python
```

```python
from jetvps import JetVPS, JetVPSError

jv = JetVPS(api_key="jv_live_…")   # or JETVPS_API_KEY; key: https://console.jetvps.cloud/app/developers

for p in jv.plans(location="de-fra"):              # catalog, no key needed
    print(p["code"], p["config_label"], p["month_price_rub"])

for s in jv.servers():
    print(s["public_id"], s["label"], s["ipv4"], s["paid_until"])

jv.action(server_id, "reboot")
order = jv.create_order(plan_code="rz-2", location_code="de-cgn", os_code="ubuntu-24.04")
jv.pay_order(order["id"])                          # from the balance

try:
    jv.create_order(plan_code="rz-2", location_code="de-cgn", os_code="ubuntu-24.04")
except JetVPSError as e:
    print(e.code)                                  # e.g. catalog.out_of_stock
```

The package also installs the `jetvps` command (same as `npx jetvps`):

```bash
jetvps plans --location de-cgn
jetvps login
jetvps servers
jetvps reboot web-01
```

Docs: https://jetvps.cloud/developers/ · Source: https://github.com/jetvps-cloud/jetvps · MIT
