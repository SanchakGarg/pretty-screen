#!/bin/bash
# Removes what install.sh made. The apt packages stay.
set -uo pipefail
sudo systemctl disable --now pretty-screen-host >/dev/null 2>&1
sudo rm -f /etc/systemd/system/pretty-screen-host.service /etc/sudoers.d/pretty-screen-host /etc/mosquitto/conf.d/pretty-screen.conf /etc/mosquitto/certs/pretty-screen.* /etc/default/pretty-screen-host
sudo rm -rf /opt/pretty-screen-host /var/lib/pretty-screen-host
sudo systemctl daemon-reload
sudo systemctl restart mosquitto
echo "Removed."
