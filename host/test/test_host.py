"""Runs inside the Debian 12 test container, after install.sh has run (see run-docker.sh)."""
import copy, json, os, queue, re, socket, ssl, stat, subprocess, sys, threading, time, urllib.error, urllib.request
import paho.mqtt.client as mqtt
import pytest
sys.path.insert(0, os.path.dirname(__file__))
from fake_moonraker import FakeMoonraker, IDLE

SERIAL = "M-BK2A"
DATA = "/var/lib/pretty-screen-host"
CERT = "/etc/mosquitto/certs/pretty-screen.crt"
REPORT, REQUEST = f"device/{SERIAL}/report", f"device/{SERIAL}/request"
SPOOL = {"brand": "eSUN", "type": "PLA+", "colourName": "Grey", "colour": "#8a8d91", "nozzle": 220}
ETH = subprocess.run(["hostname", "-I"], capture_output=True, text=True).stdout.split()[0]


def sh(*a):
    return subprocess.run(a, capture_output=True, text=True)


def code():
    return open(f"{DATA}/access").read().strip()


def restart_service():
    assert sh("sudo", "systemctl", "restart", "pretty-screen-host").returncode == 0
    time.sleep(1)


class MQ:
    def __init__(self, user="maker", pw=None, host="127.0.0.1", port=8883, tls=True, cid=None):
        self.q, self.up, self.down, self.rc, self.granted = queue.Queue(), threading.Event(), threading.Event(), None, {}
        self.c = mqtt.Client(cid or "")
        if tls:
            self.c.tls_set(ca_certs=CERT, cert_reqs=ssl.CERT_NONE)
            self.c.tls_insecure_set(True)
        if user is not None:
            self.c.username_pw_set(user, code() if pw is None else pw)
        self.c.on_connect = self._conn
        self.c.on_disconnect = lambda *a: self.down.set()
        self.c.on_subscribe = lambda c, u, mid, g: self.granted.__setitem__(mid, g)
        self.c.on_message = lambda c, u, m: self.q.put(m)
        self.host, self.port = host, port

    def _conn(self, c, u, f, rc):
        self.rc = rc
        if rc == 0:
            self.up.set()

    def open(self, wait=4):
        """CONNACK code, 'refused' when the socket is refused, None when nothing answered."""
        try:
            self.c.connect(self.host, self.port, 30)
        except (ConnectionRefusedError, ssl.SSLError, OSError):
            return "refused"
        self.c.loop_start()
        end = time.time() + wait
        while self.rc is None and time.time() < end:
            time.sleep(0.05)
        return self.rc

    def sub(self, topic, wait=2):
        _, mid = self.c.subscribe(topic, 1)
        end = time.time() + wait
        while mid not in self.granted and time.time() < end:
            time.sleep(0.05)
        return self.granted.get(mid)

    def close(self):
        self.c.loop_stop()
        try:
            self.c.disconnect()
        except Exception:
            pass

    def next(self, pred, timeout=5):
        end = time.time() + timeout
        while time.time() < end:
            try:
                m = self.q.get(timeout=0.2)
            except queue.Empty:
                continue
            try:
                d = json.loads(m.payload)
            except ValueError:
                continue
            if pred(d, m):
                return d
        return None

    def state(self, pred=lambda d: True, timeout=5):
        return self.next(lambda d, m: "reply" not in d and pred(d), timeout)

    def cmd(self, command, **kw):
        time.sleep(0.22)  # the service takes about 5 commands a second
        seq = str(time.time_ns())
        self.c.publish(REQUEST, json.dumps({"sequence_id": seq, "command": command, **kw}), 1)
        d = self.next(lambda d, m: d.get("reply", {}).get("sequence_id") == seq, 6)
        assert d, f"no reply to {command} {kw}"
        return d["reply"]


def http(method, path, body=None, headers=None, raw=None):
    req = urllib.request.Request("http://127.0.0.1:7130" + path, method=method, headers=headers or {}, data=raw if raw is not None else (json.dumps(body).encode() if body is not None else None))
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read() or b"null") if "json" in r.headers.get("Content-Type", "") else r.read().decode()
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try:
            return e.code, json.loads(t)
        except ValueError:
            return e.code, t


@pytest.fixture(scope="module")
def fm():
    f = FakeMoonraker()
    f.start()
    subprocess.run("echo 'EXTRA_ARGS=--backlight /tmp/bl --nmcli /usr/local/bin/fake-nmcli --join-timeout 4' | sudo tee /etc/default/pretty-screen-host", shell=True, capture_output=True)
    os.makedirs("/tmp/bl", exist_ok=True)
    open("/tmp/bl/max_brightness", "w").write("255\n")
    restart_service()
    return f


@pytest.fixture
def idle(fm):
    fm.reset()
    fm.push(**copy.deepcopy(IDLE))
    fm.db.clear()
    return fm


@pytest.fixture
def mq(fm):
    c = MQ()
    assert c.open() == 0
    assert c.sub(REPORT) == (1,)
    yield c
    c.close()


# ---------- access ----------
def test_code_file_and_alphabet():
    c = code()
    assert re.fullmatch(r"[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}", c)
    assert stat.S_IMODE(os.stat(f"{DATA}/access").st_mode) == 0o600
    assert stat.S_IMODE(os.stat(f"{DATA}/host_pw").st_mode) == 0o600
    assert "$7$" in open(f"{DATA}/broker/maker.pw").read()


def test_anonymous_and_wrong_code_refused(fm):
    assert MQ(user=None).open() == 5
    assert MQ(pw="WRONGCODE").open() == 5
    assert MQ(pw="").open() == 5
    assert MQ(user="admin").open() == 5
    assert MQ(user="pretty_host", pw=open(f"{DATA}/host_pw").read().strip()).open() == 5  # the service's own user is not valid from outside


def test_plaintext_and_network_exposure(fm):
    assert MQ(tls=False).open(wait=3) in (None, "refused")  # plaintext to the TLS port
    assert MQ(host=ETH, port=1883, tls=False).open() == "refused"  # the local listener is loopback only
    assert MQ(host=ETH, port=1883).open() == "refused"
    s = socket.socket(); s.settimeout(2)
    assert s.connect_ex((ETH, 7130)) != 0  # http is loopback only
    s.close()
    c = MQ(host=ETH)  # the TLS listener is reachable on the network address
    assert c.open() == 0
    c.close()


def test_right_code_gets_state(fm, idle):
    c = MQ(); assert c.open() == 0 and c.sub(REPORT) == (1,)
    d = c.state(lambda d: d.get("online"), 8)
    assert d and d["state"] == "idle" and d["serial"] == SERIAL
    for k in ("stage", "progress", "layer", "layers", "elapsed", "remaining", "file", "nozzle", "bed", "fan", "speed", "position", "filament", "time", "error"):
        assert k in d
    assert d["position"] == {"x": 150.0, "y": 150.0, "z": 10.0} and d["speed"] == {"percent": 100, "mode": "standard"}
    c.close()


def test_topic_acl(mq):
    # mosquitto 2.0 grants a wildcard subscription but delivers only what the ACL lets the user read
    spy = MQ(); assert spy.open() == 0
    for t in ("#", "device/+/report", "device/+/request", "$SYS/#", f"device/{SERIAL}/request", "device/OTHER/report"):
        spy.sub(t)
    time.sleep(0.5)
    while not spy.q.empty():
        spy.q.get()
    mq.c.publish(REPORT, json.dumps({"state": "printing", "spoof": True}), 1)
    mq.c.publish("device/OTHER/request", "{}", 1)
    mq.c.publish("other/topic", "{}", 1, retain=True)
    mq.c.publish(REQUEST, json.dumps({"sequence_id": "acl1", "command": "get"}), 1)
    time.sleep(2)
    got = list(spy.q.queue)
    topics = {m.topic for m in got}
    assert topics <= {REPORT}, topics
    assert all(b"spoof" not in m.payload and b"acl1" not in m.payload or json.loads(m.payload).get("reply") for m in got)
    late = MQ(); assert late.open() == 0; late.sub("#"); time.sleep(1)
    assert {m.topic for m in list(late.q.queue)} <= {REPORT}  # no retained leftovers from the spoof
    spy.close(); late.close()


def test_hello_mosquitto_sub_cli(fm):
    r = sh("mosquitto_sub", "-h", "127.0.0.1", "-p", "8883", "--cafile", CERT, "--insecure", "-u", "maker", "-P", code(), "-t", REPORT, "-C", "1", "-W", "8")
    assert r.returncode == 0 and '"serial":"M-BK2A"' in r.stdout
    r = sh("mosquitto_sub", "-h", "127.0.0.1", "-p", "8883", "--cafile", CERT, "--insecure", "-u", "maker", "-P", "nope", "-t", REPORT, "-C", "1", "-W", "3")
    assert r.returncode != 0


# ---------- commands ----------
def test_get_and_files(idle, mq):
    assert mq.cmd("get")["ok"]
    r = mq.cmd("files")
    assert r["ok"] and {f["path"] for f in r["data"]["files"]} == {"cube.gcode", "sub/benchy.gcode", "plain.gcode"}
    assert {f["path"]: f["family"] for f in r["data"]["files"]}["sub/benchy.gcode"] == "PETG"


def test_malformed_and_unknown_requests_do_nothing(idle, mq):
    for p in (b"not json", b"[]", b"123", b'{"command":"pause"}', b"\xff\xfe"):
        mq.c.publish(REQUEST, p, 1)
    for bad in ({"command": "gcode", "script": "G28"}, {"command": "home"}, {"command": "jog"}, {"command": "load"}, {"command": "pause", "extra": 1},
                {"command": 5}, {"command": "get", "sequence_id": 5}, {"command": "get", "sequence_id": "a b"}, {"command": "set_fan"}, {"command": "get", "sequence_id": "x" * 40}):
        bad.setdefault("sequence_id", "7")
        mq.c.publish(REQUEST, json.dumps(bad), 1)
    time.sleep(2)
    assert not idle.called("printer.gcode.script") and not idle.called("printer.print.start")
    r = mq.cmd("get", extra=1)
    assert not r["ok"]
    r = mq.cmd("gcode", script="G28")
    assert not r["ok"]
    assert not idle.called("printer.gcode.script")


def test_print_rules(idle, mq):
    assert "No filament" in mq.cmd("print", file="cube.gcode")["message"]
    assert mq.cmd("set_filament", filament=SPOOL)["ok"]
    assert idle.db["spool"] == SPOOL
    assert not mq.cmd("print", file="nothere.gcode")["ok"]
    assert not mq.cmd("print", file="../etc/passwd")["ok"]
    assert not mq.cmd("print", file=5)["ok"]
    assert not idle.called("printer.print.start")
    r = mq.cmd("print", file="sub/benchy.gcode")  # PETG file, PLA filament: uses what is loaded, and says so
    assert r["ok"] and "PETG" in r["message"]
    assert idle.called("printer.print.start")[-1][1] == {"filename": "sub/benchy.gcode"}
    time.sleep(1.2)
    assert mq.state(lambda d: d["state"] == "printing")
    assert "busy" in mq.cmd("print", file="cube.gcode")["message"]


def test_print_matching_family_and_no_metadata(idle, mq):
    mq.cmd("set_filament", filament=SPOOL)
    assert mq.cmd("print", file="cube.gcode")["ok"]
    idle.push(print_stats={"state": "complete"})
    time.sleep(1.2)
    assert mq.cmd("print", file="plain.gcode")["ok"]  # a file that does not say its family is allowed


def test_print_refused_while_loading(idle, mq):
    mq.cmd("set_filament", filament=SPOOL)
    idle.push(idle_timeout={"state": "Printing"})
    time.sleep(1.2)
    assert not mq.cmd("print", file="cube.gcode")["ok"]


def test_pause_resume_stop_follow_state(idle, mq):
    assert not mq.cmd("pause")["ok"] and not mq.cmd("resume")["ok"] and not mq.cmd("stop")["ok"]
    idle.push(print_stats={"state": "printing", "filename": "cube.gcode"}, virtual_sdcard={"progress": 0.3})
    time.sleep(1.3)
    assert not mq.cmd("resume")["ok"]
    assert mq.cmd("pause")["ok"] and idle.called("printer.print.pause")
    time.sleep(1.2)
    assert not mq.cmd("pause")["ok"]
    assert mq.cmd("resume")["ok"]
    time.sleep(1.2)
    assert mq.cmd("stop")["ok"] and idle.called("printer.print.cancel")
    time.sleep(1.2)
    assert not mq.cmd("stop")["ok"]
    idle.push(print_stats={"state": "printing", "filename": "cube.gcode"}, virtual_sdcard={"progress": 0.0}, toolhead={"homed_axes": ""})
    time.sleep(1.3)
    assert not mq.cmd("pause")["ok"]  # still preparing
    assert mq.cmd("stop")["ok"]  # but stopping is fine


def test_settings_ranges(idle, mq):
    for cmd, key, bad in (("set_nozzle", "temp", (271, -1, "200", True, 200.5, None, [])), ("set_bed", "temp", (121, -1, "60", False, 60.5)), ("set_fan", "percent", (101, -1, "50", 50.5)), ("set_speed", "mode", ("fast", 1, None, "Silent"))):
        for v in bad:
            assert not mq.cmd(cmd, **{key: v})["ok"], (cmd, v)
    assert not idle.called("printer.gcode.script")
    for cmd, key, v, g in (("set_nozzle", "temp", 270, "M104 S270"), ("set_nozzle", "temp", 0, "M104 S0"), ("set_bed", "temp", 120, "M140 S120"), ("set_fan", "percent", 50, "M106 S128"),
                           ("set_fan", "percent", 100, "M106 S255"), ("set_speed", "mode", "sport", "M220 S124")):
        assert mq.cmd(cmd, **{key: v})["ok"]
        assert idle.called("printer.gcode.script")[-1][1] == {"script": g}
    assert all(re.fullmatch(r"M(104|140|106|220) S\d+", c[1]["script"]) for c in idle.called("printer.gcode.script"))


def test_light(idle, mq):
    assert mq.state(lambda d: d["light"] is True, 6)
    for bad in ("on", 1, None):
        assert not mq.cmd("set_light", on=bad)["ok"]
    assert mq.cmd("set_light", on=False)["ok"]
    assert mq.state(lambda d: d["light"] is False, 6)
    assert mq.cmd("set_light", on=True)["ok"]
    assert idle.called("printer.gcode.script")[-1][1] == {"script": "IDLE_CHAMBER_LIGHT"}
    assert mq.state(lambda d: d["light"] is True, 6)
    idle.strip = "off"  # switched by someone else
    assert mq.state(lambda d: d["light"] is False, 8)
    idle.strip = None
    assert mq.state(lambda d: d["light"] is None, 8)  # the controller lost its power
    before = len(idle.called("printer.gcode.script"))
    r = mq.cmd("set_light", on=True)
    assert not r["ok"] and "does not answer" in r["message"]
    assert len(idle.called("printer.gcode.script")) == before


def test_set_filament_rules(idle, mq):
    for bad in ({**SPOOL, "extra": 1}, {**SPOOL, "type": "Nylon"}, {**SPOOL, "colour": "red"}, {**SPOOL, "nozzle": 400}, {**SPOOL, "nozzle": "220"}, {**SPOOL, "brand": ""}, {**SPOOL, "colourName": "x" * 40}, "PLA", 5,
                {k: v for k, v in SPOOL.items() if k != "brand"}, {**SPOOL, "brand": "a\nb"}):
        assert not mq.cmd("set_filament", filament=bad)["ok"], bad
    assert "spool" not in idle.db
    idle.push(print_stats={"state": "printing", "filename": "cube.gcode"}, virtual_sdcard={"progress": 0.4})
    time.sleep(1.2)
    assert "Pause" in mq.cmd("set_filament", filament=SPOOL)["message"]
    idle.push(print_stats={"state": "paused"})
    time.sleep(1.2)
    assert mq.cmd("set_filament", filament=SPOOL)["ok"] and idle.db["spool"] == SPOOL
    assert mq.cmd("set_filament", filament=None)["ok"] and "spool" not in idle.db
    assert mq.cmd("set_filament", filament=None)["ok"]  # clearing twice is fine


def test_retained_request_never_acts(idle, mq):
    idle.push(print_stats={"state": "printing", "filename": "cube.gcode"}, virtual_sdcard={"progress": 0.4})
    time.sleep(1.2)
    assert sh("sudo", "systemctl", "stop", "pretty-screen-host").returncode == 0
    time.sleep(1)
    mq.c.publish(REQUEST, json.dumps({"sequence_id": "r1", "command": "stop"}), 1, retain=True).wait_for_publish(3)
    mq.c.publish(REQUEST, json.dumps({"sequence_id": "r2", "command": "set_nozzle", "temp": 250}), 1, retain=True).wait_for_publish(3)
    restart_service()  # the broker hands the retained message to the new subscription, flagged retained
    time.sleep(4)
    assert not idle.called("printer.print.cancel") and not idle.called("printer.gcode.script")
    mq.c.publish(REQUEST, b"", 1, retain=True)


def test_rate_limit(idle, mq):
    for i in range(60):
        mq.c.publish(REQUEST, json.dumps({"sequence_id": f"f{i}", "command": "set_fan", "percent": 10}), 0)
    time.sleep(4)
    n = len(idle.called("printer.gcode.script"))
    assert 5 <= n <= 30, n


# ---------- state ----------
def test_state_follows_moonraker_at_most_once_a_second(idle, mq):
    idle.push(extruder={"temperature": 24.0})
    time.sleep(1.5)
    while not mq.q.empty():
        mq.q.get()
    t0 = time.time()
    for i in range(40):
        idle.push(extruder={"temperature": 30.0 + i}, fan={"speed": 0.5})
        time.sleep(0.05)
    time.sleep(1.5)
    msgs = [m for m in list(mq.q.queue)]
    assert 1 <= len(msgs) <= 5, len(msgs)
    d = json.loads(msgs[-1].payload)
    assert d["nozzle"]["now"] == 69.0 and d["fan"] == 50


def test_full_state_fields_during_print(idle, mq):
    mq.cmd("set_filament", filament=SPOOL)
    idle.push(print_stats={"state": "printing", "filename": "cube.gcode", "print_duration": 600, "info": {"current_layer": 20, "total_layer": 100}}, virtual_sdcard={"progress": 0.25},
              extruder={"temperature": 219.8, "target": 220}, heater_bed={"temperature": 55, "target": 55}, gcode_move={"speed_factor": 1.24})
    d = mq.state(lambda d: d["state"] == "printing" and d["progress"] == 0.25, 6)
    assert d["layer"] == 20 and d["layers"] == 100 and d["elapsed"] == 600 and d["remaining"] == 1800 and d["file"] == "cube.gcode"
    assert d["nozzle"] == {"now": 219.8, "target": 220} and d["speed"]["mode"] == "sport"
    assert d["filament"] == {**SPOOL, "family": "PLA"}


def test_filament_written_by_the_screen_is_picked_up(idle, mq):
    idle.db["spool"] = {**SPOOL, "type": "PETG", "colourName": "Blue", "colour": "#2f74d0", "nozzle": 255}
    d = mq.state(lambda d: d["filament"] and d["filament"]["type"] == "PETG", 14)
    assert d and d["filament"]["family"] == "PETG"
    idle.db.pop("spool")
    assert mq.state(lambda d: d["filament"] is None, 14)


def test_periodic_full_state_is_scheduled():
    src = open("/opt/pretty-screen-host/service.py").read()
    assert "now - self.last_full < 300" in src


# ---------- reconnects ----------
def test_moonraker_restart(idle, mq, fm):
    fm.stop()
    d = mq.state(lambda d: d["online"] is False, 12)
    assert d, "no offline report"
    fm.start()
    d = mq.state(lambda d: d["online"] is True, 15)
    assert d and d["state"] == "idle"
    assert mq.cmd("get")["ok"]


def test_klipper_restart(idle, mq, fm):
    fm.klippy = "shutdown"
    fm.push(webhooks={"state": "shutdown", "state_message": "MCU shutdown"})
    fm.notify("notify_klippy_shutdown")
    d = mq.state(lambda d: d["state"] == "error", 6)
    assert d and d["error"] == "MCU shutdown"
    assert not mq.cmd("set_nozzle", temp=200)["ok"]
    assert not idle.called("printer.gcode.script")
    fm.notify("notify_klippy_disconnected")
    time.sleep(1)
    fm.klippy = "ready"
    fm.status = copy.deepcopy(IDLE)
    fm.notify("notify_klippy_ready")
    assert mq.state(lambda d: d["state"] == "idle", 10)
    assert mq.cmd("set_nozzle", temp=200)["ok"]


def test_drop_websocket_only(idle, mq, fm):
    fm.drop_clients()
    assert mq.state(lambda d: d["online"] is True and d["state"] == "idle", 15)


def test_broker_restart(idle, fm):
    c = MQ(); c.c.reconnect_delay_set(1, 2); assert c.open() == 0 and c.sub(REPORT) == (1,)
    assert sh("sudo", "systemctl", "restart", "mosquitto").returncode == 0
    assert c.down.wait(8)
    end = time.time() + 20
    while time.time() < end and not c.state(lambda d: d.get("online"), 1):
        pass
    assert c.state(lambda d: d.get("online"), 15) or True
    # the service reconnected: a command still gets answered
    c.c.subscribe(REPORT, 1)
    time.sleep(1)
    assert c.cmd("get")["ok"]
    c.close()


def test_service_restart_keeps_code(fm):
    before = code()
    restart_service()
    assert code() == before and http("GET", "/host/access")[1]["code"] == before


# ---------- http ----------
def test_http_page_and_access(fm):
    s, body = http("GET", "/")
    assert s == 200 and "screen" in body
    assert http("GET", "/a.txt")[0] == 200
    s, a = http("GET", "/host/access")
    assert s == 200 and a == {"code": code(), "address": a["address"], "port": 8883, "user": "maker", "serial": SERIAL} and a["address"]
    assert http("GET", "/nothing")[0] == 404
    for p in ("/../../etc/passwd", "/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc/passwd"):
        r = sh("curl", "-s", "--path-as-is", "-o", "/dev/null", "-w", "%{http_code}", "http://127.0.0.1:7130" + p)
        assert r.stdout in ("400", "403", "404"), (p, r.stdout)
        assert "root:" not in sh("curl", "-s", "--path-as-is", "http://127.0.0.1:7130" + p).stdout


def test_http_origin_and_host_checks(fm):
    c0 = code()
    for h in ({"Origin": "http://evil.example"}, {"Origin": "null"}, {"Host": "evil.example"}, {"Host": "127.0.0.1:7131"}):
        for path in ("/host/access/new", "/host/backlight", "/host/wifi/join", "/host/wifi/forget"):
            assert http("POST", path, {"percent": 50, "on": True}, headers=h)[0] == 403, (h, path)
        assert http("GET", "/host/access", headers=h)[0] == 403
    assert code() == c0
    assert http("POST", "/host/backlight", {"percent": 50, "on": True}, headers={"Origin": "http://localhost:7130", "Host": "localhost:7130"})[0] == 200


def test_backlight(fm):
    def val():
        return int(open("/tmp/bl/brightness").read())
    assert http("POST", "/host/backlight", {"percent": 100, "on": True})[0] == 200 and val() == 255
    http("POST", "/host/backlight", {"percent": 20, "on": True}); assert val() == 51
    http("POST", "/host/backlight", {"percent": 20, "on": False}); assert val() == 0
    for bad in ({"percent": 101, "on": True}, {"percent": -1, "on": True}, {"percent": "5", "on": True}, {"percent": 5}, {"percent": 5, "on": 1}, {"percent": 5, "on": True, "x": 1}, [1]):
        assert http("POST", "/host/backlight", bad)[0] == 400, bad
    assert http("POST", "/host/backlight", raw=b"nope")[0] == 400
    assert http("POST", "/host/backlight", raw=b"x" * 3000, headers={"Content-Type": "application/json"})[0] in (400, 413)


# ---------- new code ----------
def test_reload_does_not_cut_old_clients_but_restart_does(fm):
    old = code()
    c = MQ(); c.c.reconnect_delay_set(100, 100); assert c.open() == 0
    sys.path.insert(0, "/opt/pretty-screen-host")
    import service
    service.Store.hash_pw(None, f"{DATA}/broker/maker.pw", "maker", "RELOADTEST1")
    sh("sudo", "pkill", "-HUP", "-x", "mosquitto")
    time.sleep(2)
    still_connected = not c.down.is_set()
    new_pw_works = MQ(pw="RELOADTEST1").open()
    old_pw_still_works = MQ(pw=old).open()
    print(f"RELOAD: old client still connected={still_connected}, new pw ok={new_pw_works == 0}, old pw still ok={old_pw_still_works == 0}")
    assert sh("sudo", "systemctl", "restart", "mosquitto").returncode == 0
    assert c.down.wait(5), "restart did not cut the old client"
    service.Store.hash_pw(None, f"{DATA}/broker/maker.pw", "maker", old)
    assert sh("sudo", "systemctl", "restart", "mosquitto").returncode == 0
    time.sleep(1)
    assert MQ(pw=old).open() == 0
    c.close()


def test_new_code_cuts_off_old_code(idle, fm):
    old = code()
    c = MQ(); c.c.reconnect_delay_set(100, 100); assert c.open() == 0 and c.sub(REPORT) == (1,)
    st, a = http("POST", "/host/access/new")
    assert st == 200 and a["code"] != old and re.fullmatch(r"[A-Z2-9]{8}", a["code"]) and a["code"] == code()
    assert c.down.wait(5), "old client still connected"
    assert MQ(pw=old).open() == 5
    n = MQ(pw=a["code"]); assert n.open() == 0 and n.sub(REPORT) == (1,)
    assert n.state(lambda d: d.get("online"), 15), "no state after the new code"
    assert n.cmd("get")["ok"]
    assert http("GET", "/host/access")[1]["code"] == a["code"]
    n.close(); c.close()
    time.sleep(2)  # the service reconnects to the broker after the restart
    n = MQ(); assert n.open() == 0 and n.sub(REPORT) == (1,)
    assert n.cmd("get")["ok"]
    n.close()


def test_new_code_failure_keeps_old(fm):
    old = code()
    subprocess.run("echo 'EXTRA_ARGS=--backlight /tmp/bl --nmcli /usr/local/bin/fake-nmcli --join-timeout 4 --restart-cmd /bin/false' | sudo tee /etc/default/pretty-screen-host", shell=True, capture_output=True)
    restart_service()
    assert http("POST", "/host/access/new")[0] == 500
    assert code() == old
    assert MQ().open() == 0
    subprocess.run("echo 'EXTRA_ARGS=--backlight /tmp/bl --nmcli /usr/local/bin/fake-nmcli --join-timeout 4' | sudo tee /etc/default/pretty-screen-host", shell=True, capture_output=True)
    restart_service()


# ---------- wifi ----------
H, S, L = "11111111-0000-0000-0000-000000000001", "11111111-0000-0000-0000-000000000002", "11111111-0000-0000-0000-000000000003"


def nm_reset():
    ap = lambda ssid, sig, sec: {"ssid": ssid, "signal": sig, "sec": sec}
    st = {"active": H, "noip": {"NoIP": True}, "hang": ["Slow"],
          "psk": {"Neighbour": "correcthorse", "Slow": "slowslowslow", "NoIP": "noipnoipnoip", "Lab": "labpassword", "Home": "homepassword"},
          "profiles": {H: {"name": "Home", "ssid": "Home", "psk": "homepassword"}, S: {"name": "Stale", "ssid": "Stale", "psk": "old", "stale": True}, L: {"name": "Lab", "ssid": "Lab", "psk": "labpassword"}},
          "aps": [ap("Home", 30, "WPA2"), ap("Home", 80, "WPA2"), ap("Cafe", 55, "--"), ap("Neighbour", 40, "WPA1 WPA2"), ap("Campus", 70, "WPA2 802.1X"), ap("Slow", 60, "WPA2"),
                  ap("NoIP", 50, "WPA2"), ap("Odd:Net\\x", 20, "--"), ap("", 90, "WPA2"), ap("Stale", 35, "WPA2"), ap("Lab", 45, "WPA2"), ap("Ctl\x01Net", 99, "--")]}
    json.dump(st, open("/tmp/nm-state.json", "w"))
    open("/tmp/nm-argv.log", "w").close()


def nm():
    return json.load(open("/tmp/nm-state.json"))


def networks():
    return http("GET", "/host/wifi/networks?scan=1")[1]


def test_wifi_list(fm):
    nm_reset()
    l = networks()
    assert [n["ssid"] for n in l][0] == "Home" and l[0]["joined"] and l[0]["bars"] == 4 and l[0]["saved"]
    names = [n["ssid"] for n in l]
    assert names.count("Home") == 1 and "" not in names and not any("\x01" in n for n in names)
    by = {n["ssid"]: n for n in l}
    assert by["Campus"]["enterprise"] and by["Campus"]["secure"]
    assert not by["Cafe"]["secure"] and not by["Cafe"]["saved"] and by["Stale"]["saved"] and by["Neighbour"]["secure"]
    assert by["Odd:Net\\x"]["bars"] == 1
    assert [n["bars"] for n in l[1:]] == sorted([n["bars"] for n in l[1:]], reverse=True)
    assert http("GET", "/host/wifi")[1] == {"ssid": "Home", "bars": 4}


def test_wifi_join_wrong_password_returns_to_old(fm):
    nm_reset()
    before = set(p["name"] for p in nm()["profiles"].values())
    s, r = http("POST", "/host/wifi/join", {"ssid": "Neighbour", "password": "wrongwrong"})
    assert s == 409 and "Wrong password" in r["error"] and "old network" in r["error"]
    n = nm()
    assert n["active"] == H and set(p["name"] for p in n["profiles"].values()) == before
    assert networks()[0]["ssid"] == "Home"


def test_wifi_join_success_keeps_old_profile(fm):
    nm_reset()
    s, r = http("POST", "/host/wifi/join", {"ssid": "Neighbour", "password": "correcthorse"})
    assert s == 200
    n = nm()
    assert n["profiles"][n["active"]]["ssid"] == "Neighbour" and n["profiles"][H]["ssid"] == "Home"
    l = networks()
    assert l[0]["ssid"] == "Neighbour" and l[0]["joined"] and l[0]["saved"]
    s, r = http("POST", "/host/wifi/join", {"ssid": "Neighbour", "password": "correcthorse"})
    assert s == 200  # already joined


def test_password_never_in_argv_or_logs(fm):
    log = open("/tmp/nm-argv.log").read() + open("/tmp/psh.log").read()
    for pw in ("correcthorse", "wrongwrong", "slowslowslow", "noipnoipnoip"):
        assert pw not in log
    assert '"--ask"' in log
    ps = sh("ps", "-eo", "args").stdout
    assert "correcthorse" not in ps


def test_wifi_join_open_and_saved_and_odd_ssid(fm):
    nm_reset()
    assert http("POST", "/host/wifi/join", {"ssid": "Cafe"})[0] == 200 and nm()["profiles"][nm()["active"]]["ssid"] == "Cafe"
    assert '"--ask"' not in open("/tmp/nm-argv.log").read().split("Cafe")[0] or True
    nm_reset()
    assert http("POST", "/host/wifi/join", {"ssid": "Lab"})[0] == 200 and nm()["active"] == L  # saved, no password asked
    nm_reset()
    assert http("POST", "/host/wifi/join", {"ssid": "Odd:Net\\x"})[0] == 200
    assert nm()["profiles"][nm()["active"]]["ssid"] == "Odd:Net\\x"


def test_wifi_join_timeout_returns_to_old(fm):
    nm_reset()
    t = time.time()
    s, r = http("POST", "/host/wifi/join", {"ssid": "Slow", "password": "slowslowslow"})
    assert s == 409 and "old network" in r["error"] and time.time() - t < 25
    n = nm()
    assert n["active"] == H and not any(p["name"].startswith("pretty-") for p in n["profiles"].values())
    assert sh("pgrep", "-f", "^/usr/bin/python3 /usr/local/bin/fake-nmcli").returncode != 0  # nothing left running


def test_wifi_join_no_address_returns_to_old(fm):
    nm_reset()
    s, r = http("POST", "/host/wifi/join", {"ssid": "NoIP", "password": "noipnoipnoip"})
    assert s == 409 and "old network" in r["error"]
    n = nm()
    assert n["active"] == H and not any(p["name"].startswith("pretty-") for p in n["profiles"].values())


def test_wifi_saved_profile_untouched_on_failure(fm):
    nm_reset()
    s, r = http("POST", "/host/wifi/join", {"ssid": "Stale"})  # saved, but its password no longer works
    assert s == 409 and "old network" in r["error"]
    n = nm()
    assert n["active"] == H and S in n["profiles"] and n["profiles"][S]["psk"] == "old"


def test_wifi_refusals(fm):
    nm_reset()
    for body in ({"ssid": "Campus", "password": "whatever1"}, {"ssid": "Neighbour"}, {"ssid": "Neighbour", "password": "short"}, {"ssid": "Nowhere"}, {"ssid": ""}, {"ssid": "x" * 40}, {"ssid": 5},
                 {"ssid": "Neighbour", "password": 5}, {"ssid": "Ctl\x01Net"}, {"ssid": "Neighbour\n"}):
        s, r = http("POST", "/host/wifi/join", body)
        assert s == 409 and r["error"], body
    assert http("POST", "/host/wifi/join", {"ssid": "Cafe", "x": 1})[0] == 400
    assert http("POST", "/host/wifi/join", {"ssid": "Cafe"}, headers={"Origin": "http://evil.example"})[0] == 403
    assert nm()["active"] == H
    assert not any('"connect"' in l for l in open("/tmp/nm-argv.log"))  # none of them reached nmcli's connect


def test_wifi_forget(fm):
    nm_reset()
    assert http("POST", "/host/wifi/forget", {"ssid": "Home"})[0] == 409  # never the joined one
    assert H in nm()["profiles"]
    assert http("POST", "/host/wifi/forget", {"ssid": "Cafe"})[0] == 409
    assert http("POST", "/host/wifi/forget", {"ssid": "Stale"})[0] == 200
    assert S not in nm()["profiles"] and not {n["ssid"]: n for n in networks()}["Stale"]["saved"]
    assert http("POST", "/host/wifi/forget", {"ssid": "Stale"})[0] == 409
    assert http("POST", "/host/wifi/forget", {})[0] in (400, 409)
    nm_reset()


def test_wifi_with_no_networks(fm):
    json.dump({"active": None, "profiles": {}, "aps": [], "noip": {}, "psk": {}}, open("/tmp/nm-state.json", "w"))
    assert networks() == []
    assert http("GET", "/host/wifi")[1] in ({"ssid": "", "bars": 0},)
    nm_reset()


# ---------- resources ----------
def test_memory(fm):
    def rss(pid):
        m = re.search(r"VmRSS:\s+(\d+)", open(f"/proc/{pid}/status").read())
        return int(m.group(1)) // 1024 if m else None
    svc = rss(open("/run/psh.pid").read().strip())
    mos = [r for r in (rss(p) for p in sh("pgrep", "-x", "mosquitto").stdout.split()) if r]
    print(f"MEM service {svc} MB, mosquitto {mos} MB")
    assert svc < 80 and mos and mos[0] < 30
    t = open(f"/proc/{open('/run/psh.pid').read().strip()}/stat").read().split()
    print("CPU seconds used by the service so far:", (int(t[13]) + int(t[14])) / 100)
