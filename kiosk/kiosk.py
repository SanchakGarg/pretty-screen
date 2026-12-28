#!/usr/bin/python3
"""Shows the screen full size in one WebKit window, on the X server xinit starts."""
import os
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402

URL = os.environ.get("PRETTY_URL", "http://localhost:7130/?moonraker=7125")
DATA = os.path.expanduser("~/.local/share/pretty-screen/web")

# Unhinted text: otherwise every letter snaps to a whole pixel and the spacing comes out uneven.
look = Gtk.Settings.get_default()
look.set_property("gtk-xft-antialias", 1)
look.set_property("gtk-xft-hinting", 0)
look.set_property("gtk-xft-hintstyle", "hintnone")
look.set_property("gtk-xft-rgba", "none")

data = WebKit2.WebsiteDataManager(base_data_directory=DATA, base_cache_directory=DATA + "/cache")
context = WebKit2.WebContext.new_with_website_data_manager(data)
context.set_cache_model(WebKit2.CacheModel.DOCUMENT_VIEWER)
view = WebKit2.WebView.new_with_context(context)
settings = view.get_settings()
settings.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.NEVER)  # these Pis have no GPU driver
settings.set_enable_page_cache(False)
settings.set_enable_webgl(False)
settings.set_enable_webaudio(False)
settings.set_enable_media(False)
settings.set_enable_write_console_messages_to_stdout(True)
view.set_background_color(Gdk.RGBA(0.05, 0.05, 0.06, 1))
view.connect("context-menu", lambda *_: True)

def reload_soon(*_):
    GLib.timeout_add_seconds(3, lambda: view.load_uri(URL) and False)
    return True

view.connect("load-failed", reload_soon)
view.connect("web-process-terminated", reload_soon)

def stay_home(_view, decision, kind):
    if kind == WebKit2.PolicyDecisionType.RESPONSE:
        return False
    uri = decision.get_navigation_action().get_request().get_uri()
    if uri.split("/")[2] == URL.split("/")[2]:
        return False
    decision.ignore()
    return True

view.connect("decide-policy", stay_home)

window = Gtk.Window()
area = Gdk.Display.get_default().get_monitor(0).get_geometry()
window.set_default_size(area.width, area.height)
window.move(0, 0)
window.connect("destroy", Gtk.main_quit)
window.add(view)
window.show_all()
window.fullscreen()
view.load_uri(URL)
view.grab_focus()
Gtk.main()
