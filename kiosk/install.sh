#!/bin/sh
# Usage: install.sh [PANEL]   Run on the printer as pi: sets up the window that shows the screen. Does not start it.
# PANEL pi7 is the official Raspberry Pi 7-inch display, whose pixels are wider than tall.
set -eu
panel=${1:-}
case $panel in *[!a-z0-9]*) echo "bad panel" >&2; exit 1;; esac
here=$(cd "$(dirname "$0")" && pwd)
dpkg -s gir1.2-webkit2-4.1 python3-gi xinit >/dev/null 2>&1 ||
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends gir1.2-webkit2-4.1 python3-gi xinit
chmod +x "$here/kiosk.py"
sudo tee /etc/systemd/system/pretty-screen.service >/dev/null <<U
[Unit]
Description=Pretty Screen, the printer's touchscreen
After=moonraker.service pretty-screen-host.service
Conflicts=KlipperScreen.service
StartLimitIntervalSec=0

[Service]
User=$(id -un)
Environment="PRETTY_URL=http://localhost:7130/?moonraker=7125${panel:+&panel=$panel}"
Environment=XDG_RUNTIME_DIR=/run/user/$(id -u)
ExecStart=/usr/bin/xinit $here/kiosk.py -- :0 -nocursor -nolisten tcp
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
U
sudo systemctl daemon-reload
