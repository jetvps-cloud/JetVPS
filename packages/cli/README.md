# jetvps — JetVPS command line

Order and manage [JetVPS](https://jetvps.cloud) servers from your terminal: VPS and dedicated servers in Germany (Frankfurt, Cologne), billed in roubles.

```bash
npx jetvps plans --location de-fra      # catalog, no key needed
npx jetvps login                        # API key from https://console.jetvps.cloud/app/developers
npx jetvps servers
npx jetvps server web-01
npx jetvps reboot web-01
npx jetvps order --plan rz-2 --location de-cgn --os ubuntu-24.04 --pay
npx jetvps renew web-01 --months 3 --pay
npx jetvps autorenew web-01 on
npx jetvps balance
```

Install globally with `npm i -g jetvps` (or `pip install jetvps` — the Python package has the same command).

| Command | |
|---|---|
| `login`, `logout`, `whoami`, `balance` | account |
| `locations`, `plans`, `os`, `quote`, `status` | catalog (no key) |
| `servers`, `server <ref>`, `start/stop/reboot <ref>`, `password <ref>`, `rename`, `autorenew`, `renew`, `order`, `delete` | servers |
| `tickets`, `ticket <id>` | support |

`<ref>` is the server's public id, label, hostname, IP or uuid. Add `--json` for scripts, `--yes` to skip confirmations.
The key is read from `--api-key`, `JETVPS_API_KEY` or `~/.config/jetvps/config.json` (saved by `jetvps login`, mode 600).

Docs: https://jetvps.cloud/developers/ · Source: https://github.com/jetvps-cloud/jetvps · MIT
