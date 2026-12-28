#!/usr/bin/env python3
"""Pretty Screen host: serves the screen page on localhost and offers the printer over MQTT behind an access code."""
import argparse, asyncio, json, logging, math, os, re, secrets, shlex, signal, socket, subprocess, sys, time
from aiohttp import ClientSession, ClientTimeout, WSMsgType, web
import paho.mqtt.client as mqtt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wifi as wifimod

log = logging.getLogger("host")
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
HOST_USER, MAKER = "pretty_host", "maker"
FAMILY = {"PLA+": "PLA", "PLA-Silk": "PLA", "PLA Luminous": "PLA", "PLA-Marble": "PLA", "ABS+": "ABS", "PETG": "PETG", "eTPU-95A": "TPU",
          "eFlex TPU 87A": "TPU", "eLastic TPU 83A": "TPU", "PA-CF": "PA", "ePA12-CF": "PA"}
SPEEDS = {"silent": 50, "standard": 100, "sport": 124, "ludicrous": 166}
SERIAL_RE = re.compile(r"[A-Za-z0-9_-]{1,32}")
SEQ_RE = re.compile(r"[A-Za-z0-9_.-]{1,32}")
TEXT_RE = re.compile(r"[^\x00-\x1f\x7f]{1,32}")
COLOUR_RE = re.compile(r"#[0-9A-Fa-f]{6}")
SPOOL_KEYS = {"brand", "type", "colourName", "colour", "nozzle"}
COMMANDS = {"get": ((), ()), "files": ((), ()), "print": (("file",), ()), "pause": ((), ()), "resume": ((), ()), "stop": ((), ()),
            "set_nozzle": (("temp",), ()), "set_bed": (("temp",), ()), "set_fan": (("percent",), ()), "set_speed": (("mode",), ()), "set_light": (("on",), ()), "set_filament": (("filament",), ())}


class Refuse(Exception):
    pass


def family(f):
    m = re.match(r"[A-Z]+", (f or "").strip().upper())
    return m.group(0) if m else ""


def file_family(meta):
    return family(str(meta.get("filament_type") or "").replace(",", ";").split(";")[0])


def clean_spool(v, strict=False):
    """A Spool, or None when v is not one."""
    if not isinstance(v, dict) or not SPOOL_KEYS <= set(v) or (strict and set(v) != SPOOL_KEYS):
        return None
    n = v["nozzle"]
    if isinstance(n, float) and n.is_integer():
        n = int(n)
    if not (isinstance(n, int) and not isinstance(n, bool) and 150 <= n <= 270) or v["type"] not in FAMILY:
        return None
    for k in ("brand", "colourName"):
        if not isinstance(v[k], str) or not TEXT_RE.fullmatch(v[k]):
            return None
    if not isinstance(v["colour"], str) or not COLOUR_RE.fullmatch(v["colour"]):
        return None
    return {"brand": v["brand"], "type": v["type"], "colourName": v["colourName"], "colour": v["colour"], "nozzle": n}


def atomic_write(path, text, mode):
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w") as f:
        f.write(text)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def new_code():
    return "".join(secrets.choice(ALPHABET) for _ in range(8))


class Store:
    """The access code and the broker's password and ACL files."""

    def __init__(self, cfg):
        self.cfg = cfg
        self.broker = os.path.join(cfg.data, "broker")
        self.lock = asyncio.Lock()
        self.addr_at, self.addr = 0.0, ""

    def read(self, name):
        try:
            return open(os.path.join(self.cfg.data, name)).read().strip()
        except OSError:
            return ""

    def hash_pw(self, file, user, pw):
        tmp = file + ".new"
        atomic_write(tmp, f"{user}:{pw}\n", 0o640)
        subprocess.run(["mosquitto_passwd", "-U", tmp], check=True, capture_output=True)
        os.replace(tmp, file)

    def ensure(self):
        os.makedirs(self.broker, exist_ok=True)
        d, b, s = self.cfg.data, self.broker, self.cfg.serial
        if not self.read("access"):
            atomic_write(os.path.join(d, "access"), new_code() + "\n", 0o600)
        if not self.read("host_pw"):
            atomic_write(os.path.join(d, "host_pw"), secrets.token_urlsafe(24) + "\n", 0o600)
        if not os.path.exists(os.path.join(b, "maker.pw")):
            self.hash_pw(os.path.join(b, "maker.pw"), MAKER, self.read("access"))
        if not os.path.exists(os.path.join(b, "host.pw")):
            self.hash_pw(os.path.join(b, "host.pw"), HOST_USER, self.read("host_pw"))
        atomic_write(os.path.join(b, "maker.acl"), f"user {MAKER}\ntopic read device/{s}/report\ntopic write device/{s}/request\n", 0o640)
        atomic_write(os.path.join(b, "host.acl"), f"user {HOST_USER}\ntopic write device/{s}/report\ntopic read device/{s}/request\n", 0o640)

    def address(self):
        if time.time() - self.addr_at > 30:
            try:
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                    s.connect(("203.0.113.1", 9))  # a UDP connect sends nothing; it only picks the outgoing address
                    self.addr = s.getsockname()[0]
            except OSError:
                self.addr = socket.gethostname()
            self.addr_at = time.time()
        return self.addr

    def access(self):
        return {"code": self.read("access"), "address": self.address(), "port": self.cfg.mqtt_port, "user": MAKER, "serial": self.cfg.serial}

    async def renew(self):
        async with self.lock:
            acc, mk = os.path.join(self.cfg.data, "access"), os.path.join(self.broker, "maker.pw")
            old, keep = self.read("access"), open(mk).read()
            try:
                atomic_write(acc, new_code() + "\n", 0o600)
                self.hash_pw(mk, MAKER, self.read("access"))
                # A restart always drops clients that signed in with the old code (a reload did too on 2.0.11, but a restart does not depend on that).
                p = await asyncio.create_subprocess_exec(*shlex.split(self.cfg.restart_cmd))
                if await asyncio.wait_for(p.wait(), 40) != 0:
                    raise RuntimeError("broker restart failed")
            except Exception:
                atomic_write(acc, old + "\n", 0o600)
                atomic_write(mk, keep, 0o640)
                log.exception("new code failed")
                raise
        return self.access()


class Bridge:
    """Moonraker in, device/<serial>/report out, device/<serial>/request in."""

    def __init__(self, cfg, store):
        self.cfg, self.store = cfg, store
        self.t_report = f"device/{cfg.serial}/report"
        self.t_request = f"device/{cfg.serial}/request"
        self.st, self.ws, self.klippy, self.spool = {}, None, None, None
        self.strip, self.light = None, None  # the chamber strip's own address, and what it last said
        self.rid, self.futs, self.meta = 0, {}, {}
        self.last, self.last_at, self.last_full = None, 0.0, 0.0
        self.cmd_lock = asyncio.Lock()
        self.pending, self.tokens, self.tok_t = 0, 10.0, time.monotonic()
        self.init_task = None
        self.connected = False
        self.loop = asyncio.get_running_loop()
        self.mq = self.make_client()

    def make_client(self):
        cid = f"pretty-host-{self.cfg.serial}"
        try:
            c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION1, cid)
        except AttributeError:
            c = mqtt.Client(cid)
        c.username_pw_set(HOST_USER, self.store.read("host_pw"))
        c.will_set(self.t_report, json.dumps({"online": False, "serial": self.cfg.serial}), 1, True)
        c.reconnect_delay_set(1, 10)
        c.on_connect = self.on_connect
        c.on_disconnect = lambda *a: setattr(self, "connected", False)
        c.on_message = lambda cl, u, m: self.loop.call_soon_threadsafe(self.on_request, m.payload, m.retain)
        c.connect_async(self.cfg.mqtt_host, self.cfg.mqtt_local_port, 30)
        c.loop_start()
        return c

    def on_connect(self, c, u, flags, rc):
        if rc != 0:
            log.warning("broker refused us (%s)", rc)
            return
        self.connected = True
        c.subscribe(self.t_request, 1)
        self.loop.call_soon_threadsafe(lambda: self.publish(force=True))

    def stop(self):
        self.mq.publish(self.t_report, json.dumps({"online": False, "serial": self.cfg.serial}), 1, True).wait_for_publish(3)
        self.mq.disconnect()
        self.mq.loop_stop()

    # Moonraker
    async def run(self):
        asyncio.create_task(self.ticker())
        asyncio.create_task(self.light_loop())
        while True:
            try:
                await self.session()
            except Exception as e:
                log.warning("moonraker: %s", e)
            self.ws, self.klippy, self.st = None, None, {}
            if self.last is None or self.last.get("online"):
                self.publish(force=True)
            await asyncio.sleep(2)

    async def session(self):
        async with ClientSession() as cs, cs.ws_connect(self.cfg.moonraker, heartbeat=20, max_msg_size=8_000_000) as ws:
            self.ws = ws
            self.start_init()
            try:
                async for m in ws:
                    if m.type == WSMsgType.TEXT:
                        try:
                            self.on_msg(json.loads(m.data))
                        except Exception:
                            log.exception("bad message")
            finally:
                self.ws = None
                if self.init_task:
                    self.init_task.cancel()
                for f in self.futs.values():
                    if not f.done():
                        f.set_exception(ConnectionError("moonraker went away"))
                self.futs.clear()

    def start_init(self):
        if self.init_task:
            self.init_task.cancel()
        self.init_task = asyncio.create_task(self.init())

    async def init(self):
        try:
            while True:
                try:
                    self.klippy = (await self.rpc("server.info")).get("klippy_state")
                    if self.klippy == "ready":
                        break
                except ConnectionError:
                    return
                except Exception as e:
                    log.info("waiting for klipper: %s", e)
                self.publish_soon()
                await asyncio.sleep(3)
            names = ("print_stats", "virtual_sdcard", "display_status", "extruder", "heater_bed", "fan", "gcode_move", "toolhead", "idle_timeout", "pause_resume", "webhooks")
            self.st = (await self.rpc("printer.objects.subscribe", {"objects": {k: None for k in names}})).get("status", {})
            await self.read_spool()
            await self.find_strip()
            self.publish_soon()
        except (ConnectionError, RuntimeError) as e:
            log.info("init: %s", e)

    def on_msg(self, m):
        if "id" in m and m["id"] in self.futs:
            f = self.futs.pop(m["id"])
            if not f.done():
                if "error" in m:
                    f.set_exception(RuntimeError(str(m["error"].get("message", "error"))[:120]))
                else:
                    f.set_result(m.get("result"))
            return
        meth, p = m.get("method"), m.get("params") or []
        if meth == "notify_status_update" and p and isinstance(p[0], dict):
            for k, v in p[0].items():
                self.st.setdefault(k, {}).update(v)
        elif meth == "notify_klippy_ready":
            self.start_init()
        elif meth == "notify_klippy_shutdown":
            self.klippy = "shutdown"
        elif meth == "notify_klippy_disconnected":
            self.klippy = "disconnected"
            self.start_init()

    async def rpc(self, method, params=None, timeout=15):
        if not self.ws or self.ws.closed:
            raise ConnectionError("moonraker is not connected")
        self.rid += 1
        rid = self.rid
        f = self.loop.create_future()
        self.futs[rid] = f
        msg = {"jsonrpc": "2.0", "method": method, "id": rid}
        if params is not None:
            msg["params"] = params
        try:
            await self.ws.send_json(msg)
            return await asyncio.wait_for(f, timeout)
        finally:
            self.futs.pop(rid, None)

    async def read_spool(self):
        try:
            self.spool = clean_spool((await self.rpc("server.database.get_item", {"namespace": "pretty_screen", "key": "spool"})).get("value"))
        except ConnectionError:
            raise
        except Exception:
            self.spool = None

    async def read_light(self):
        """Asks the strip's controller itself: Moonraker only remembers what it last sent, even when nothing received it. None: no answer."""
        try:
            async with ClientSession(timeout=ClientTimeout(total=2)) as cs, cs.get(self.strip + "/json/state") as r:
                on = (await r.json(content_type=None)).get("on")
            self.light = on if isinstance(on, bool) else None
        except Exception:
            self.light = None

    async def find_strip(self):
        """The chamber strip from Moonraker's own settings, if it is one we can ask."""
        try:
            c = ((await self.rpc("server.config")).get("config") or {}).get("wled chamber") or {}
        except RuntimeError:
            c = {}
        self.strip = f"{c.get('protocol', 'http')}://{c['address']}:{c.get('port', 80)}" if c.get("address") else None

    async def light_loop(self):
        while True:
            if self.strip and self.ws:
                await self.read_light()
            await asyncio.sleep(3 if self.light is not None else 10)

    async def get_meta(self, path):
        if path not in self.meta:
            m = await self.rpc("server.files.metadata", {"filename": path})
            if len(self.meta) > 300:
                self.meta.clear()
            self.meta[path] = m
        return self.meta[path]

    # State
    def g(self, obj, key, default=None):
        v = (self.st.get(obj) or {}).get(key)
        return default if v is None else v

    def homed(self):
        return len(self.g("toolhead", "homed_axes", "")) >= 3

    def phase_stage(self):
        if self.klippy != "ready" or self.g("webhooks", "state", "ready") in ("shutdown", "error"):
            return "error", None
        ps = self.g("print_stats", "state", "standby")
        if ps == "paused" or self.g("pause_resume", "is_paused", False):
            return "paused", None
        if ps != "printing":
            return {"complete": "done", "cancelled": "cancelled", "error": "error"}.get(ps, "idle"), None
        if self.g("virtual_sdcard", "progress", 0) < 0.01:
            msg = self.g("display_status", "message", "")
            if msg == "QGL":
                return "preparing", "Levelling gantry"
            if msg == "Bed mesh":
                return "preparing", "Bed mesh"
            if msg.startswith("Hotend"):
                return "preparing", "Heating nozzle"
            if not self.homed():
                return "preparing", "Homing"
            if self.g("heater_bed", "target", 0) - self.g("heater_bed", "temperature", 0) > 3:
                return "preparing", "Heating bed"
            if self.g("extruder", "target", 0) - self.g("extruder", "temperature", 0) > 3:
                return "preparing", "Heating nozzle"
        return "printing", None

    def busy(self):
        return self.g("idle_timeout", "state", "Idle") == "Printing" and self.g("print_stats", "state", "standby") not in ("printing", "paused")

    def report(self):
        phase, stage = self.phase_stage()
        fname = self.g("print_stats", "filename", "") or None
        prog = max(0.0, min(1.0, float(self.g("virtual_sdcard", "progress", 0))))
        elapsed = int(self.g("print_stats", "print_duration", 0))
        meta = self.meta.get(fname) or {}
        info = self.g("print_stats", "info", None) or {}
        layers = info.get("total_layer") or meta.get("layer_count")
        layer = info.get("current_layer") or (round(prog * layers) if layers else None)
        remaining = None
        if phase in ("printing", "paused") and prog >= 0.02:
            remaining = max(0, int(elapsed / prog - elapsed))
        elif phase in ("printing", "paused", "preparing") and meta.get("estimated_time"):
            remaining = int(meta["estimated_time"])
        pos = self.g("toolhead", "position", None)
        pct = round(self.g("gcode_move", "speed_factor", 1) * 100)
        heat = lambda o: {"now": round(self.g(o, "temperature", 0), 1), "target": round(self.g(o, "target", 0))}
        return {"online": True, **({"light": self.light} if self.strip else {}), "serial": self.cfg.serial, "state": phase, "stage": stage,
                "error": (self.g("webhooks", "state_message", None) or self.g("print_stats", "message", None) or "Klipper is not ready") if phase == "error" else None,
                "progress": round(prog, 3), "layer": layer, "layers": layers, "elapsed": elapsed, "remaining": remaining, "file": fname,
                "nozzle": heat("extruder"), "bed": heat("heater_bed"), "fan": round(self.g("fan", "speed", 0) * 100),
                "speed": {"percent": pct, "mode": next((k for k, v in SPEEDS.items() if v == pct), None)},
                "position": {"x": round(pos[0], 1), "y": round(pos[1], 1), "z": round(pos[2], 1)} if pos and self.homed() else None,
                "filament": dict(self.spool, family=FAMILY[self.spool["type"]]) if self.spool else None}

    def publish_soon(self):
        self.last_at = 0.0

    def publish(self, force=False):
        if not self.connected:
            return
        now = time.monotonic()
        r = self.report() if self.ws else {"online": False, "serial": self.cfg.serial}
        if not force and ((r == self.last and now - self.last_full < 300) or now - self.last_at < 1):
            return
        self.last, self.last_at, self.last_full = r, now, now
        self.mq.publish(self.t_report, json.dumps(dict(r, time=int(time.time())), separators=(",", ":")), 0, True)

    async def ticker(self):
        n = 0
        while True:
            await asyncio.sleep(1)
            n += 1
            try:
                if self.ws and self.klippy == "ready":
                    if n % 3 == 0:
                        await self.read_spool()
                    fn = self.g("print_stats", "filename", "")
                    if fn and fn not in self.meta:
                        try:
                            await self.get_meta(fn)
                        except ConnectionError:
                            raise
                        except Exception:
                            self.meta[fn] = {}
                self.publish()
            except Exception as e:
                log.debug("tick: %s", e)

    # Requests
    def on_request(self, payload, retained):
        if retained or len(payload) > 4096:
            return
        now = time.monotonic()
        self.tokens = min(10.0, self.tokens + (now - self.tok_t) * 5)
        self.tok_t = now
        if self.tokens < 1 or self.pending >= 16:
            return
        self.tokens -= 1
        try:
            msg = json.loads(payload)
        except Exception:
            return
        if isinstance(msg, dict):
            self.pending += 1
            asyncio.create_task(self.handle(msg))

    def reply(self, seq, command, ok, message, data=None):
        r = {"sequence_id": seq, "command": command, "ok": ok, "message": message}
        if data is not None:
            r["data"] = data
        self.mq.publish(self.t_report, json.dumps({"reply": r}, separators=(",", ":")), 1, False)

    async def handle(self, msg):
        seq, cmd = msg.get("sequence_id"), msg.get("command")
        seq = seq if isinstance(seq, str) and SEQ_RE.fullmatch(seq) else None
        cmd = cmd if isinstance(cmd, str) and cmd in COMMANDS else None
        try:
            async with self.cmd_lock:
                if not seq or not cmd:
                    raise Refuse("Bad request.")
                req, opt = COMMANDS[cmd]
                keys = set(msg) - {"sequence_id", "command"}
                if keys - set(req) - set(opt) or set(req) - keys:
                    raise Refuse("Bad fields.")
                out = await getattr(self, "c_" + cmd)(msg)
            data = None
            if isinstance(out, tuple):
                out, data = out
            self.reply(seq, cmd, True, out or "Done.", data)
        except Refuse as e:
            self.reply(seq, cmd, False, str(e))
        except Exception as e:
            self.reply(seq, cmd, False, str(e)[:120] or "Failed.")
        finally:
            self.pending -= 1
            self.publish_soon()

    def need_ready(self):
        if not self.ws or self.klippy != "ready":
            raise Refuse("Printer is not ready.")

    async def script(self, g):
        self.need_ready()
        await self.rpc("printer.gcode.script", {"script": g})

    @staticmethod
    def whole(v, lo, hi):
        if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
            raise Refuse(f"Use {lo} to {hi}.")
        return v

    async def c_get(self, m):
        self.publish(force=True)
        return "State sent."

    async def c_files(self, m):
        self.need_ready()
        res = sorted(await self.rpc("server.files.list", {"root": "gcodes"}), key=lambda f: -f.get("modified", 0))[:100]
        out = []
        for i, f in enumerate(res):
            meta = {}
            if i < 30:
                try:
                    meta = await self.get_meta(f["path"])
                except ConnectionError:
                    raise
                except Exception:
                    pass
            out.append({"path": f["path"], "modified": int(f.get("modified", 0)), "size": f.get("size"), "estimate": meta.get("estimated_time"), "family": file_family(meta) or None})
        return f"{len(out)} files.", {"files": out}

    async def c_print(self, m):
        f = m["file"]
        if not isinstance(f, str) or not 0 < len(f) < 256:
            raise Refuse("Bad fields.")
        self.need_ready()
        if self.phase_stage()[0] not in ("idle", "done", "cancelled") or self.busy():
            raise Refuse("The printer is busy.")
        await self.read_spool()
        if not self.spool:
            raise Refuse("No filament is set.")
        if f not in {x["path"] for x in await self.rpc("server.files.list", {"root": "gcodes"})}:
            raise Refuse("No such file.")
        want, have = file_family(await self.get_meta(f)), FAMILY[self.spool["type"]]
        await self.rpc("printer.print.start", {"filename": f})
        return f"Started. File is made for {want}, {have} is loaded." if want and want != family(have) else "Started."

    async def c_pause(self, m):
        self.need_ready()
        if self.phase_stage()[0] != "printing":
            raise Refuse("Not printing.")
        await self.rpc("printer.print.pause")

    async def c_resume(self, m):
        self.need_ready()
        if self.phase_stage()[0] != "paused":
            raise Refuse("Not paused.")
        await self.rpc("printer.print.resume")

    async def c_stop(self, m):
        self.need_ready()
        if self.phase_stage()[0] not in ("preparing", "printing", "paused"):
            raise Refuse("Nothing to stop.")
        await self.rpc("printer.print.cancel")

    async def c_set_nozzle(self, m):
        await self.script(f"M104 S{self.whole(m['temp'], 0, 270)}")

    async def c_set_bed(self, m):
        await self.script(f"M140 S{self.whole(m['temp'], 0, 120)}")

    async def c_set_fan(self, m):
        await self.script(f"M106 S{math.floor(self.whole(m['percent'], 0, 100) * 255 / 100 + 0.5)}")

    async def c_set_speed(self, m):
        if not isinstance(m["mode"], str) or m["mode"] not in SPEEDS:
            raise Refuse("Unknown mode.")
        await self.script(f"M220 S{SPEEDS[m['mode']]}")

    async def c_set_light(self, m):
        if not isinstance(m["on"], bool):
            raise Refuse("Use true or false.")
        self.need_ready()
        if not self.strip:
            raise Refuse("No light to switch.")
        await self.read_light()
        if self.light is None:
            raise Refuse("The chamber light does not answer. Check that its controller has power.")
        if m["on"]:
            await self.script("PRINTING_CHAMBER_LIGHT" if self.phase_stage()[0] in ("preparing", "printing") else "IDLE_CHAMBER_LIGHT")
        else:
            try:
                await self.rpc("machine.wled.off", {"chamber": ""})
            except RuntimeError as e:
                if "brightness" not in str(e):  # Moonraker trips over reading the strip back, after it has gone off
                    raise
        await self.read_light()

    async def c_set_filament(self, m):
        self.need_ready()
        if self.phase_stage()[0] in ("preparing", "printing"):
            raise Refuse("Pause the print first.")
        v = m["filament"]
        if v is None:
            try:
                await self.rpc("server.database.delete_item", {"namespace": "pretty_screen", "key": "spool"})
            except RuntimeError:
                pass
            self.spool = None
            return "Cleared."
        s = clean_spool(v, strict=True)
        if not s:
            raise Refuse("Bad filament.")
        await self.rpc("server.database.post_item", {"namespace": "pretty_screen", "key": "spool", "value": s})
        self.spool = s
        return "Saved."


# HTTP, loopback only
def make_app(cfg, store, wifi):
    ok_hosts = {f"127.0.0.1:{cfg.port}", f"localhost:{cfg.port}"}
    ok_origins = {"http://" + h for h in ok_hosts} | set(cfg.allow_origin)

    @web.middleware
    async def guard(req, handler):
        if req.headers.get("Host", "") not in ok_hosts:
            return web.Response(status=403, text="Wrong host.")
        o = req.headers.get("Origin")
        if o is not None and o not in ok_origins:
            return web.Response(status=403, text="Wrong origin.")
        r = await handler(req)
        if req.path.startswith("/host/") or req.path == "/":
            r.headers["Cache-Control"] = "no-store"
        r.headers["X-Content-Type-Options"] = "nosniff"
        return r

    def err(msg, status):
        return web.json_response({"error": msg}, status=status)

    async def body(req, keys):
        try:
            b = await req.json()
        except ValueError:
            raise web.HTTPBadRequest(text='{"error":"Bad request."}', content_type="application/json")
        if not isinstance(b, dict) or set(b) - keys:
            raise web.HTTPBadRequest(text='{"error":"Bad request."}', content_type="application/json")
        return b

    async def get_access(req):
        return web.json_response(store.access())

    async def new_access(req):
        try:
            return web.json_response(await store.renew())
        except Exception:
            return err("Could not make a new code.", 500)

    async def get_wifi(req):
        j = next((n for n in await wifi.networks() if n["joined"]), None)
        return web.json_response({"ssid": j["ssid"] if j else "", "bars": j["bars"] if j else 0})

    async def get_networks(req):
        return web.json_response(await wifi.networks(scan=req.query.get("scan") == "1"))

    async def post_join(req):
        b = await body(req, {"ssid", "password"})
        # shielded: a dropped request must not stop a join half way, or the old network is not brought back
        task = asyncio.ensure_future(wifi.join(b.get("ssid"), b.get("password")))
        try:
            await asyncio.shield(task)
        except wifimod.Refuse as e:
            return err(str(e), 409)
        return web.json_response({"ok": True})

    async def post_forget(req):
        b = await body(req, {"ssid"})
        try:
            await wifi.forget(b.get("ssid"))
        except wifimod.Refuse as e:
            return err(str(e), 409)
        return web.json_response({"ok": True})

    async def post_backlight(req):
        b = await body(req, {"percent", "on"})
        p, on = b.get("percent"), b.get("on")
        if isinstance(p, bool) or not isinstance(p, (int, float)) or not 0 <= p <= 100 or not isinstance(on, bool):
            return err("Bad request.", 400)
        try:
            mx = int(open(os.path.join(cfg.backlight, "max_brightness")).read().strip() or 255)
            v = 0 if not on else max(1, round(p * mx / 100))
            with open(os.path.join(cfg.backlight, "brightness"), "w") as f:
                f.write(str(v))
        except (OSError, ValueError):
            return err("No backlight.", 503)
        return web.json_response({"brightness": v})

    async def index(req):
        return web.FileResponse(os.path.join(cfg.web, "index.html"))

    app = web.Application(middlewares=[guard], client_max_size=1024)
    app.router.add_get("/host/access", get_access)
    app.router.add_post("/host/access/new", new_access)
    app.router.add_get("/host/wifi", get_wifi)
    app.router.add_get("/host/wifi/networks", get_networks)
    app.router.add_post("/host/wifi/join", post_join)
    app.router.add_post("/host/wifi/forget", post_forget)
    app.router.add_post("/host/backlight", post_backlight)
    app.router.add_get("/", index)
    app.router.add_static("/", cfg.web, follow_symlinks=False)
    return app


async def main(cfg):
    store = Store(cfg)
    store.ensure()
    bridge = Bridge(cfg, store)
    runner = web.AppRunner(make_app(cfg, store, wifimod.Wifi(cfg.nmcli, cfg.join_timeout)), access_log=None)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", cfg.port, reuse_address=True).start()
    task = asyncio.create_task(bridge.run())
    stop = asyncio.Event()
    for s in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(s, stop.set)
    log.info("up on 127.0.0.1:%s for %s", cfg.port, cfg.serial)
    await stop.wait()
    task.cancel()
    await runner.cleanup()
    bridge.stop()


def parse(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--serial", required=True)
    p.add_argument("--web", default="/home/pi/pretty-screen/dist")
    p.add_argument("--data", default="/var/lib/pretty-screen-host")
    p.add_argument("--port", type=int, default=7130)
    p.add_argument("--moonraker", default="ws://127.0.0.1:7125/websocket")
    p.add_argument("--mqtt-host", default="127.0.0.1")
    p.add_argument("--mqtt-local-port", type=int, default=1883)
    p.add_argument("--mqtt-port", type=int, default=8883, help="the port shown to remote clients")
    p.add_argument("--restart-cmd", default="sudo -n /usr/bin/systemctl restart mosquitto")
    p.add_argument("--nmcli", default="sudo -n nmcli")
    p.add_argument("--join-timeout", type=int, default=30)
    p.add_argument("--backlight", default="/sys/class/backlight/rpi_backlight")
    p.add_argument("--allow-origin", action="append", default=[])
    p.add_argument("--init", action="store_true", help="make the code and the broker files, then exit")
    a = p.parse_args(argv)
    if not SERIAL_RE.fullmatch(a.serial):
        p.error("bad serial")
    return a


if __name__ == "__main__":
    cfg = parse()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if cfg.init:
        Store(cfg).ensure()
    else:
        asyncio.run(main(cfg))
