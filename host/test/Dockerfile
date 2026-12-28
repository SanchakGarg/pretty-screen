FROM debian:12
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends sudo procps python3 python3-pytest python3-aiohttp python3-paho-mqtt mosquitto-clients ca-certificates curl iproute2 && rm -rf /var/lib/apt/lists/*
# The image has aiohttp and paho for the tests; install.sh is still run for real and installs mosquitto.
RUN useradd -m -s /bin/bash pi && usermod -aG video pi && echo 'pi ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/pi-all
COPY shims/systemctl /usr/bin/systemctl
COPY shims/fake-nmcli /usr/local/bin/fake-nmcli
RUN chmod +x /usr/bin/systemctl /usr/local/bin/fake-nmcli && mkdir -p /srv/web && echo '<!doctype html><title>screen</title>' > /srv/web/index.html && echo 'x' > /srv/web/a.txt
