#!/bin/bash
# Usage: install.sh SERIAL [WEB_DIR]    (run as the printer's user, with passwordless sudo; safe to run again)
set -euo pipefail
SERIAL=${1:?usage: install.sh SERIAL [WEB_DIR]}
[[ $SERIAL =~ ^[A-Za-z0-9_-]{1,32}$ ]] || { echo "bad serial" >&2; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
WEB=$(cd "${2:-$HERE/../dist}" && pwd) || { echo "no web folder; build the screen first" >&2; exit 1; }
ME=$(id -un)
[ "$ME" != root ] || { echo "run as the printer's user, not root" >&2; exit 1; }
DATA=/var/lib/pretty-screen-host APP=/opt/pretty-screen-host CERT=/etc/mosquitto/certs

missing=()
for p in mosquitto python3-aiohttp python3-paho-mqtt openssl; do dpkg -s "$p" >/dev/null 2>&1 || missing+=("$p"); done
if [ ${#missing[@]} -gt 0 ]; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${missing[@]}"
fi

sudo install -d -m 755 -o "$ME" "$DATA"
sudo install -d -m 2750 -o "$ME" -g mosquitto "$DATA/broker"
sudo install -d -m 755 "$APP"
sudo install -m 644 "$HERE/service.py" "$HERE/wifi.py" "$APP/"
python3 "$APP/service.py" --serial "$SERIAL" --data "$DATA" --init

if [ ! -f "$CERT/pretty-screen.crt" ]; then
  sudo install -d -m 755 "$CERT"
  H=$(hostname); SAN="DNS:$H,DNS:$H.local,DNS:localhost"
  for ip in $(hostname -I 2>/dev/null); do SAN+=",IP:$ip"; done
  sudo openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$H" -addext "subjectAltName=$SAN" \
    -keyout "$CERT/pretty-screen.key" -out "$CERT/pretty-screen.crt" 2>/dev/null
  sudo chown mosquitto:mosquitto "$CERT/pretty-screen.key" "$CERT/pretty-screen.crt"
  sudo chmod 640 "$CERT/pretty-screen.key"
fi

sudo tee /etc/mosquitto/conf.d/pretty-screen.conf >/dev/null <<CONF
per_listener_settings true
max_queued_messages 100
max_packet_size 8192

# remote clients: TLS only, user maker with the access code
listener 8883 0.0.0.0
allow_anonymous false
password_file $DATA/broker/maker.pw
acl_file $DATA/broker/maker.acl
certfile $CERT/pretty-screen.crt
keyfile $CERT/pretty-screen.key

# the host service, this machine only
listener 1883 127.0.0.1
allow_anonymous false
password_file $DATA/broker/host.pw
acl_file $DATA/broker/host.acl
CONF

echo "$ME ALL=(root) NOPASSWD: /usr/bin/systemctl restart mosquitto, /usr/bin/nmcli" | sudo tee /etc/sudoers.d/pretty-screen-host >/dev/null
sudo chmod 440 /etc/sudoers.d/pretty-screen-host
sudo visudo -cf /etc/sudoers.d/pretty-screen-host >/dev/null

sudo tee /etc/systemd/system/pretty-screen-host.service >/dev/null <<UNIT
[Unit]
Description=Pretty Screen host (screen page and MQTT)
After=network.target mosquitto.service
Wants=mosquitto.service

[Service]
User=$ME
SupplementaryGroups=video
EnvironmentFile=-/etc/default/pretty-screen-host
ExecStart=/usr/bin/python3 $APP/service.py --serial $SERIAL --web $WEB --data $DATA \$EXTRA_ARGS
Restart=always
RestartSec=3
MemoryMax=150M
Nice=5

[Install]
WantedBy=multi-user.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable mosquitto pretty-screen-host >/dev/null 2>&1 || true
sudo systemctl restart mosquitto
sudo systemctl restart pretty-screen-host

python3 - "$DATA" <<'PY'
import sys, time, ssl, json, urllib.request
import paho.mqtt.client as mqtt
code = open(sys.argv[1] + "/access").read().strip()
for _ in range(30):
    try:
        urllib.request.urlopen("http://127.0.0.1:7130/host/access", timeout=2).read(); break
    except Exception:
        time.sleep(1)
else:
    sys.exit("the service did not answer on 127.0.0.1:7130 (journalctl -u pretty-screen-host)")
res = {}
try:
    c = mqtt.Client("install-check")
except Exception:
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION1, "install-check")
c.tls_set(cert_reqs=ssl.CERT_NONE); c.tls_insecure_set(True); c.username_pw_set("maker", code)
c.on_connect = lambda *a: res.setdefault("rc", a[3])
c.connect("127.0.0.1", 8883, 10); c.loop_start()
for _ in range(50):
    if "rc" in res: break
    time.sleep(0.1)
c.loop_stop()
if res.get("rc") != 0: sys.exit("the broker did not accept the access code on 8883")
PY
echo "Installed for $SERIAL. Access code: $(cat $DATA/access)  (the screen shows it in Settings)"
