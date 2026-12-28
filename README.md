# Pretty Screen

A touchscreen for Klipper printers, laid out like a Bambu Lab one: 800x480, talks to Moonraker, made for the makerspace's Voron 2.4 350s.

- `npm install && npm run dev` opens the simulation on a pretend Voron, at http://localhost:5180. Add `?device=1` for the bare screen.
- `npm test`, `npm run typecheck` and `npm run build`.

## What is where
- `src/ui`: the screens. `src/logic`: filaments, checks, settings and the shared interface in `contract.ts`.
- `src/link`: the Moonraker connection. `src/sim`: the pretend printer.
- `host`: the service on the printer. It serves the page to the screen, and offers MQTT over TLS behind an access code. See `host/README.md`.
- `kiosk`: the full-screen WebKit window.

## Put it on a printer
Build, copy `dist`, `host` and `kiosk` to `~/pretty-screen`, then on the printer:

    ./host/install.sh SERIAL ~/pretty-screen/dist
    ./kiosk/install.sh pi7      # leave pi7 out unless it is the official Raspberry Pi 7-inch display
    sudo systemctl disable --now KlipperScreen
    sudo systemctl enable --now pretty-screen

A print does not start from this screen or over MQTT until the loaded filament is saved. Other programs that talk to Moonraker directly are not held to that.

HarmonyOS Sans in `public/fonts` is © Huawei Device Co., Ltd., shipped unmodified under the licence beside it.
