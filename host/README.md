# Pretty Screen host

Runs beside the touchscreen on the printer's Raspberry Pi. It serves the screen page on `127.0.0.1:7130` and offers the printer over MQTT behind an access code.

Install (as `pi`, passwordless sudo, after `npm run build`): `./install.sh M-BK2A [dist-folder]`. Run again any time. Remove with `./uninstall.sh`.
Needs Moonraker on `127.0.0.1:7125`. Logs: `journalctl -u pretty-screen-host`.

## MQTT

TLS on port 8883 (self-signed certificate made at install), user `maker`, password = the access code shown in the screen's Settings. No anonymous access, no plain text. `maker` can read `device/<serial>/report` and write `device/<serial>/request`, nothing else. A new code (Settings) cuts off everyone signed in with the old one.

```
mosquitto_sub -h printer.local -p 8883 --cafile pretty-screen.crt --insecure -u maker -P ABCD2345 -t device/M-BK2A/report
```

(`--insecure` because the certificate is self-signed for the Pi's name; copy `/etc/mosquitto/certs/pretty-screen.crt` for `--cafile`.)

### Report

JSON, retained: a full state at start, on `get`, every 5 minutes at most, and on changes, at most once a second. `online:false` means the printer or the service is gone.
Fields: `online, serial, state` (idle, preparing, printing, paused, done, cancelled, error)`, stage, error, progress` (0 to 1)`, layer, layers, elapsed, remaining` (seconds)`, file, nozzle{now,target}, bed{now,target}, fan` (percent)`, light` (true or false; null while its controller does not answer; missing without a chamber light)`, speed{percent,mode}, position{x,y,z}` (null until homed)`, filament` (`type, family, brand, colourName, colour, nozzle`, or null)`, time`.
Replies come on the same topic: `{"reply":{"sequence_id","command","ok","message","data"?}}`.

### Requests

Publish to `device/<serial>/request`: `{"sequence_id":"1","command":"..."}`. About 5 a second are taken. Retained or malformed messages are ignored.

| command | fields |
|---|---|
| `get` | full state to the report topic |
| `files` | reply `data.files`: path, modified, size, estimate, family |
| `print` | `file`. Uses whatever filament is saved; the reply says so when the file was made for another. Refused with none saved, an unknown file, or a busy printer |
| `pause` / `resume` / `stop` | by state: pause while printing, resume while paused, stop while preparing, printing or paused |
| `set_nozzle` / `set_bed` | `temp` as a whole number, 0 to 270 / 0 to 120 |
| `set_fan` | `percent` 0 to 100 |
| `set_speed` | `mode`: silent, standard, sport, ludicrous |
| `set_light` | `on`: true or false. The chamber light |
| `set_filament` | `filament`: `{brand,type,colourName,colour,nozzle}` or `null`. Refused while a print runs (allowed when paused) |

Nothing else: no homing, jogging, loading or raw G-code.

## Local HTTP (kiosk only)

`GET /host/access`, `POST /host/access/new`, `GET /host/wifi`, `GET /host/wifi/networks[?scan=1]`, `POST /host/wifi/join {ssid,password?}`, `POST /host/wifi/forget {ssid}`, `POST /host/backlight {percent,on}`. Wrong `Host` or `Origin` headers get 403. Wi-Fi is never offered over MQTT.

A failed Wi-Fi join deletes only the profile it made and brings the old connection back up (within about 30 s, then checked).
