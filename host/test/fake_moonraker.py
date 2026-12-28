"""A fake Moonraker (JSON-RPC over a websocket) for the tests. Runs in its own thread."""
import asyncio, copy, json, threading
from aiohttp import web

IDLE = {"print_stats": {"state": "standby", "filename": "", "print_duration": 0, "message": ""}, "virtual_sdcard": {"progress": 0},
        "display_status": {"message": ""}, "extruder": {"temperature": 24.0, "target": 0}, "heater_bed": {"temperature": 23.0, "target": 0}, "fan": {"speed": 0},
        "gcode_move": {"speed_factor": 1.0}, "toolhead": {"position": [150, 150, 10, 0], "homed_axes": "xyz"}, "idle_timeout": {"state": "Idle"},
        "pause_resume": {"is_paused": False}, "webhooks": {"state": "ready", "state_message": "Printer is ready"}}


class FakeMoonraker:
    def __init__(self, port=7125):
        self.port, self.loop, self.runner = port, None, None
        self.reset()
        self.clients, self.ready = set(), threading.Event()
        t = threading.Thread(target=self._run, daemon=True)
        t.start()
        self.ready.wait()

    def reset(self):
        self.status = copy.deepcopy(IDLE)
        self.files = {"cube.gcode": {"filament_type": "PLA", "estimated_time": 3600, "layer_count": 100}, "sub/benchy.gcode": {"filament_type": "PETG;PETG", "estimated_time": 7200},
                      "plain.gcode": {}}
        self.db, self.calls, self.klippy, self.strip = {}, [], "ready", "on"

    def _run(self):
        self.loop = asyncio.new_event_loop()
        self.loop.call_soon(self.ready.set)
        self.loop.run_forever()

    def do(self, coro):
        return asyncio.run_coroutine_threadsafe(coro, self.loop).result(15)

    def start(self):
        async def go():
            app = web.Application()
            app.router.add_get("/websocket", self.ws)
            app.router.add_get("/json/state", self.light)  # stands in for the strip's controller
            self.runner = web.AppRunner(app)
            await self.runner.setup()
            await web.TCPSite(self.runner, "127.0.0.1", self.port, reuse_address=True).start()
        self.do(go())

    def stop(self):
        async def go():
            for c in list(self.clients):
                await c.close()
            await self.runner.cleanup()
        self.do(go())

    def push(self, **objs):
        """set fields on status objects and notify, e.g. push(extruder={"temperature": 30})"""
        async def go():
            for k, v in objs.items():
                self.status.setdefault(k, {}).update(v)
            for c in list(self.clients):
                await c.send_json({"jsonrpc": "2.0", "method": "notify_status_update", "params": [objs, 1.0]})
        self.do(go())

    def notify(self, method):
        async def go():
            for c in list(self.clients):
                await c.send_json({"jsonrpc": "2.0", "method": method})
        self.do(go())

    def drop_clients(self):
        async def go():
            for c in list(self.clients):
                await c.close()
        self.do(go())

    def called(self, method):
        return [c for c in self.calls if c[0] == method]

    async def light(self, req):
        return web.json_response({"on": self.strip == "on"}) if self.strip else web.Response(status=502, text="gone")

    async def ws(self, req):
        ws = web.WebSocketResponse()
        await ws.prepare(req)
        self.clients.add(ws)
        try:
            async for m in ws:
                d = json.loads(m.data)
                try:
                    res = self.handle(d["method"], d.get("params") or {})
                    await ws.send_json({"jsonrpc": "2.0", "id": d["id"], "result": res})
                except KeyError as e:
                    await ws.send_json({"jsonrpc": "2.0", "id": d["id"], "error": {"code": 400, "message": f"unknown {e}"}})
                for note in getattr(self, "_after", []):
                    await ws.send_json(note)
                self._after = []
        finally:
            self.clients.discard(ws)
        return ws

    def handle(self, method, p):
        self.calls.append((method, p))
        ps = self.status["print_stats"]
        if method == "server.info":
            return {"klippy_state": self.klippy}
        if self.klippy != "ready" and method.startswith("printer."):
            raise KeyError("klippy not ready")
        if method == "printer.objects.subscribe":
            return {"status": copy.deepcopy(self.status)}
        if method == "server.database.get_item":
            return {"value": self.db[p["key"]]}
        if method == "server.database.post_item":
            self.db[p["key"]] = p["value"]
            return {"value": p["value"]}
        if method == "server.database.delete_item":
            return {"value": self.db.pop(p["key"])}
        if method == "server.files.list":
            return [{"path": k, "modified": 1000 + i, "size": 10} for i, k in enumerate(self.files)]
        if method == "server.files.metadata":
            return self.files[p["filename"]]
        if method == "printer.print.start":
            self.files[p["filename"]]
            self.status["print_stats"].update(state="printing", filename=p["filename"])
            self._after = [{"jsonrpc": "2.0", "method": "notify_status_update", "params": [{"print_stats": ps}, 1.0]}]
            return "ok"
        if method in ("printer.print.pause", "printer.print.resume", "printer.print.cancel"):
            ps["state"] = {"pause": "paused", "resume": "printing", "cancel": "cancelled"}[method.split(".")[-1]]
            self.status["pause_resume"]["is_paused"] = ps["state"] == "paused"
            self._after = [{"jsonrpc": "2.0", "method": "notify_status_update", "params": [{"print_stats": ps, "pause_resume": self.status["pause_resume"]}, 1.0]}]
            return "ok"
        if method == "server.config":
            return {"config": {"wled chamber": {"address": "127.0.0.1", "port": self.port, "protocol": "http"}}}
        if method == "machine.wled.off":
            self.strip = "off"
            raise KeyError("'StripHttp' object has no attribute 'brightness'")
        if method == "printer.gcode.script":
            if p["script"].endswith("_CHAMBER_LIGHT"):
                self.strip = "on"
            return "ok"
        raise KeyError(method)
