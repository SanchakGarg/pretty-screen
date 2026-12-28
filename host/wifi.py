"""Wi-Fi through NetworkManager's nmcli. Never a shell, never the password in argv or logs.
A failed join deletes only the profile it made and brings the old connection back."""
import asyncio, logging, re, secrets, shlex, time

log = logging.getLogger("wifi")
CTRL = re.compile(r"[\x00-\x1f\x7f]")


class Refuse(Exception):
    pass


def fields(line):
    """Split one nmcli -t line; \\: and \\\\ are escapes."""
    out, cur, i = [], [], 0
    while i < len(line):
        c = line[i]
        if c == "\\" and i + 1 < len(line):
            cur.append(line[i + 1])
            i += 2
            continue
        if c == ":":
            out.append("".join(cur))
            cur = []
        else:
            cur.append(c)
        i += 1
    out.append("".join(cur))
    return out


def bars(sig):
    return 0 if sig <= 0 else 1 if sig < 25 else 2 if sig < 45 else 3 if sig < 65 else 4


class Wifi:
    def __init__(self, cmd="sudo -n nmcli", join_timeout=30):
        self.cmd, self.timeout = shlex.split(cmd), join_timeout
        self.lock = asyncio.Lock()
        self.busy = False
        self.cache, self.cache_at = [], 0.0
        self.saved_cache, self.saved_at = {}, 0.0

    async def run(self, *args, stdin=None, timeout=20):
        try:
            p = await asyncio.create_subprocess_exec(*self.cmd, *args, stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
                                                     stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        except OSError:
            return 127, ""
        try:
            out, _ = await asyncio.wait_for(p.communicate(stdin), timeout)
        except asyncio.TimeoutError:
            p.terminate()  # sudo passes SIGTERM on, not SIGKILL
            try:
                await asyncio.wait_for(p.wait(), 3)
            except asyncio.TimeoutError:
                p.kill()
                await p.wait()
            return 124, ""
        return p.returncode, out.decode(errors="replace")

    async def active(self):
        """(uuid, device) of the active Wi-Fi connection, or None."""
        rc, out = await self.run("-t", "-f", "UUID,TYPE,DEVICE", "connection", "show", "--active", timeout=8)
        for line in out.splitlines() if rc == 0 else []:
            f = fields(line)
            if len(f) >= 3 and f[1] == "802-11-wireless":
                return f[0], f[2]
        return None

    async def saved(self, fresh=False):
        """ssid -> [uuid] of saved Wi-Fi profiles."""
        if not fresh and time.monotonic() - self.saved_at < 30:
            return self.saved_cache
        rc, out = await self.run("-t", "-f", "UUID,TYPE", "connection", "show", timeout=8)
        if rc != 0:
            return self.saved_cache
        res = {}
        for line in out.splitlines():
            f = fields(line)
            if len(f) >= 2 and f[1] == "802-11-wireless":
                rc2, o2 = await self.run("-t", "-f", "802-11-wireless.ssid", "connection", "show", "uuid", f[0], timeout=8)
                if rc2 == 0 and o2.strip():
                    f2 = fields(o2.strip().splitlines()[0])
                    if len(f2) >= 2 and f2[1]:
                        res.setdefault(f2[1], []).append(f[0])
        self.saved_cache, self.saved_at = res, time.monotonic()
        return res

    async def networks(self, scan=False):
        if self.busy:
            return self.cache
        if not scan and time.monotonic() - self.cache_at < 10:
            return self.cache
        cols = ("-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan")
        rc, out = 1, ""
        if scan:
            rc, out = await self.run(*cols, "yes", timeout=25)
        if rc != 0:
            rc, out = await self.run(*cols, "no", timeout=8)
        if rc != 0:
            return self.cache
        saved = await self.saved(fresh=scan)
        by = {}
        for line in out.splitlines():
            f = fields(line)
            if len(f) < 4:
                continue
            ssid = f[1]
            if not ssid or CTRL.search(ssid) or len(ssid.encode("utf-8", "replace")) > 32:
                continue
            sig = int(f[2]) if f[2].isdigit() else 0
            n = by.setdefault(ssid, {"ssid": ssid, "bars": 0, "secure": False, "saved": ssid in saved, "joined": False, "enterprise": False})
            n["bars"] = max(n["bars"], bars(sig))
            n["secure"] |= f[3] not in ("", "--")
            n["enterprise"] |= "802.1X" in f[3]
            n["joined"] |= f[0] == "*"
        self.cache = sorted(by.values(), key=lambda n: (not n["joined"], -n["bars"], n["ssid"]))
        self.cache_at = time.monotonic()
        return self.cache

    async def ready(self, until):
        """On Wi-Fi with an address before the time `until`."""
        while True:
            a = await self.active()
            if a:
                rc, out = await self.run("-t", "-f", "IP4.ADDRESS", "device", "show", a[1], timeout=8)
                if rc == 0 and any(len(f := fields(l)) > 1 and f[1] for l in out.splitlines()):
                    return True
            if time.monotonic() >= until:
                return False
            await asyncio.sleep(1)

    async def join(self, ssid, password=None):
        if not isinstance(ssid, str) or not 0 < len(ssid.encode("utf-8", "replace")) <= 32 or CTRL.search(ssid):
            raise Refuse("Bad network name.")
        if password is not None and (not isinstance(password, str) or CTRL.search(password)):
            raise Refuse("Bad password.")
        async with self.lock:
            try:
                await self._join(ssid, password or None)
            finally:
                self.busy = False
                self.cache_at = self.saved_at = 0.0

    async def _join(self, ssid, password):
        nets = await self.networks()
        net = next((n for n in nets if n["ssid"] == ssid), None)
        if not net:
            raise Refuse("Network not in range.")
        if net["enterprise"]:
            raise Refuse("Company logins can't be joined here.")
        if net["joined"]:
            return
        saved = (await self.saved()).get(ssid)
        if net["secure"] and not password and not saved:
            raise Refuse("Password needed.")
        if net["secure"] and password and not (8 <= len(password) <= 63 or re.fullmatch(r"[0-9A-Fa-f]{64}", password)):
            raise Refuse("Password must be 8 to 63 characters.")
        old = await self.active()
        self.busy = True
        created = None
        t = str(self.timeout)
        deadline = time.monotonic() + self.timeout
        if saved and not password:
            rc, out = await self.run("-w", t, "connection", "up", "uuid", saved[0], timeout=self.timeout + 5)
        else:
            created = "pretty-" + secrets.token_hex(4)
            args = ["-w", t] + (["--ask"] if net["secure"] else []) + ["device", "wifi", "connect", ssid, "name", created]
            rc, out = await self.run(*args, stdin=(password + "\n").encode() if net["secure"] else None, timeout=self.timeout + 5)
        if rc == 0 and await self.ready(deadline + 5):
            log.info("joined a network")
            return
        why = "Wrong password." if re.search(r"secrets were required|password|802-1x", out, re.I) else "Could not join."
        if created:
            await self.run("connection", "delete", "id", created, timeout=10)
        if old:
            for _ in range(2):
                await self.run("-w", t, "connection", "up", "uuid", old[0], timeout=self.timeout + 5)
                if await self.ready(time.monotonic() + 8):
                    raise Refuse(f"{why} Back on the old network.")
            raise Refuse(f"{why} Could not return to the old network.")
        raise Refuse(why)

    async def forget(self, ssid):
        if not isinstance(ssid, str) or not ssid or CTRL.search(ssid):
            raise Refuse("Bad network name.")
        async with self.lock:
            nets = await self.networks()
            if any(n["joined"] and n["ssid"] == ssid for n in nets):
                raise Refuse("That network is joined.")
            uuids = (await self.saved(fresh=True)).get(ssid)
            if not uuids:
                raise Refuse("Not saved.")
            act = await self.active()
            if act and act[0] in uuids:
                raise Refuse("That network is joined.")
            for u in uuids:
                await self.run("connection", "delete", "uuid", u, timeout=10)
            self.cache_at = self.saved_at = 0.0
