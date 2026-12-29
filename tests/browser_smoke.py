"""Real browser smoke tests against the static site; no provider accounts."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import re
import threading
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
APPLE_XML = b'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Tracks</key><dict>
<key>7</key><dict><key>Name</key><string>Window</string><key>Artist</key><string>Fiction</string><key>Total Time</key><integer>120000</integer><key>Track ID</key><integer>7</integer><key>Location</key><string>file:///private/music.m4a</string></dict>
<key>8</key><dict><key>Name</key><string>Echo</string><key>Artist</key><string>Fiction</string></dict>
</dict><key>Playlists</key><array>
<dict><key>Name</key><string>Second first</string><key>Playlist Items</key><array><dict><key>Track ID</key><integer>8</integer></dict><dict><key>Track ID</key><integer>7</integer></dict></array></dict>
<dict><key>Name</key><string>One track</string><key>Playlist Items</key><array><dict><key>Track ID</key><integer>7</integer></dict></array></dict>
</array></dict></plist>'''

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

def no_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Horizontal overflow"

def check_layout(browser, base, width, height):
    context = browser.new_context(viewport={"width": width, "height": height}, locale="en-US", reduced_motion="reduce", accept_downloads=True)
    page = context.new_page()
    errors, external = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda request: external.append(request.url) if not request.url.startswith(base) else None)
    page.route(re.compile(r"^https?://(?!127\.0\.0\.1:)"), lambda route: route.abort())
    page.goto(base)
    expect(page.locator("h1")).to_contain_text("Keep the music.")
    expect(page.locator("#motion")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#signalArt")).not_to_have_text("")
    no_overflow(page)
    page.locator("#demo").click()
    expect(page.locator("#statTotal")).to_have_text("6")
    expect(page.locator("#statSelected")).to_have_text("5")
    expect(page.locator("#statDuplicates")).to_have_text("1")
    expect(page.locator("#trackList .track-row")).to_have_count(6)
    expect(page.locator("#row-0")).to_contain_text("SAME ISRC")
    expect(page.locator("#row-4")).to_contain_text("REVIEW CANDIDATES")
    expect(page.locator("#row-5")).to_contain_text("NOT IN REFERENCE")
    no_overflow(page)
    page.locator("#row-0 [data-action=mark]").click()
    expect(page.locator("#statDone")).to_have_text("1")
    page.locator("#filter").select_option("done")
    expect(page.locator(".track-row")).to_have_count(1)
    page.locator("#filter").select_option("all")
    page.locator("#row-1 [data-action=candidate]").select_option("1")
    expect(page.locator("#row-1")).to_contain_text("Archive Current")
    href = page.locator("#row-1 [data-action=open]").get_attribute("href")
    assert href.startswith("https://music.apple.com/us/search?term=")
    page.locator("#dedup").uncheck()
    expect(page.locator("#statSelected")).to_have_text("6")
    page.locator("#dedup").check()
    expect(page.locator("#statSelected")).to_have_text("5")
    with page.expect_download() as info:
        page.locator("#csv").click()
    download = info.value
    assert download.suggested_filename.endswith(".csv")
    text = Path(download.path()).read_text(encoding="utf-8-sig")
    assert '"target_search"' in text and '"confirmed_added"' in text and "Paper Satellites" in text
    with page.expect_download() as info:
        page.locator("#json").click()
    data = json.loads(Path(info.value.path()).read_text())
    assert data["schema"] == "playlist-bridge/v1" and len(data["tracks"]) == 5 and data["tracks"][0]["confirmed_added"]
    page.locator("#lang").click()
    expect(page.locator("h1")).to_contain_text("Музыка остаётся.")
    expect(page.locator("#statDone")).to_have_text("1")
    no_overflow(page)
    page.locator("#lang").click()
    page.locator("#sourceClear").click()
    expect(page.locator("#empty")).to_be_visible()
    page.locator("#sourceFile").set_input_files({"name": "saved.json", "mimeType": "application/json", "buffer": json.dumps(data).encode()})
    expect(page.locator("#statTotal")).to_have_text("5")
    expect(page.locator("#statDone")).to_have_text("1")
    # Actual DOMParser and playlist order/selection.
    page.locator("#sourceFile").set_input_files({"name": "music.xml", "mimeType": "application/xml", "buffer": APPLE_XML})
    expect(page.locator("#sourceGroupRow")).to_be_visible()
    expect(page.locator("#playlistTitle")).to_have_text("Second first")
    expect(page.locator("#row-0 h5")).to_have_text("Echo")
    page.locator("#row-0 [data-action=mark]").click()
    page.locator("#sourceGroup").select_option("1")
    expect(page.locator("#statTotal")).to_have_text("1")
    expect(page.locator("#row-0 h5")).to_have_text("Window")
    page.locator("#sourceGroup").select_option("0")
    expect(page.locator("#statDone")).to_have_text("1")
    page.locator("#targetService").select_option("yandex")
    expect(page.locator("#statDone")).to_have_text("0")
    expect(page.locator("#nativeImport")).to_have_attribute("href","https://music.yandex.ru/import")
    expect(page.locator("#nativeImport")).to_be_visible()
    expect(page.locator("#row-0 [data-action=open]")).to_have_attribute("href",re.compile(r"^https://music\.yandex\.ru/search\?text="))
    # Imported strings remain text; no injected elements/network.
    page.locator("#sourcePaste").fill("Fiction — <img src=x onerror=alert(1)>")
    page.locator("#sourceImport").click()
    expect(page.locator("#row-0 h5")).to_have_text("<img src=x onerror=alert(1)>")
    expect(page.locator("#trackList img")).to_have_count(0)
    page.locator("#sourcePaste").fill(" ")
    page.locator("#sourceImport").click()
    expect(page.locator("#sourceStatus")).to_contain_text("Could not import")
    expect(page.locator("#statTotal")).to_have_text("1")
    no_overflow(page)
    assert not errors, errors
    assert not external, external
    context.close()
    print(f"Browser flow passed at {width}×{height}")

def check_link_import(browser, base):
    context=browser.new_context(locale="en-US")
    page=context.new_page()
    # Synthetic Apple API fixture through the actual app entrypoint.
    page.route("https://api.music.apple.com/**", lambda route: route.fulfill(headers={"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Authorization", "Access-Control-Allow-Methods":"GET, OPTIONS"}, json={"data":[{"attributes":{"name":"Example playlist"},"relationships":{"tracks":{"data":[{"type":"songs","attributes":{"name":"Mock song","artistName":"Mock artist"}}]}}}]}))
    page.goto(base)
    page.locator("#playlistLink").fill("https://music.apple.com/us/playlist/example/pl.example")
    page.locator("#loadLink").click()
    expect(page.locator("#linkStatus")).to_contain_text("developer token")
    page.locator("#appleToken").fill("a.b.c")
    page.locator("#loadLink").click()
    expect(page.locator("#playlistTitle")).to_have_text("Example playlist")
    expect(page.locator("#row-0 h5")).to_have_text("Mock song")
    expect(page.locator("#appleToken")).to_have_value("")
    page.locator("#playlistLink").fill("https://music.yandex.ru/users/example/playlists/123")
    page.locator("#loadLink").click()
    expect(page.locator("#yandexLink")).to_be_visible()
    expect(page.locator("#yandexLink")).to_have_attribute("href","https://music.yandex.ru/users/example/playlists/123")
    context.close()

def check_quick_start(browser, base):
    context=browser.new_context(locale="en-US")
    page=context.new_page()
    page.goto(base)
    page.locator("#quickInput").fill("https://open.spotify.com/playlist/1234567890123456789012")
    page.locator("#quickTarget").select_option("yandex")
    page.locator("#quickContinue").click()
    expect(page.locator("#quickNative")).to_have_attribute("href","https://music.yandex.ru/import")
    expect(page.locator("#quickSource")).to_have_attribute("href","https://open.spotify.com/playlist/1234567890123456789012")
    expect(page.locator("#linkCredentials")).not_to_have_attribute("open","")
    # Current first-party Yandex URL shapes; no provider page or API request.
    for url in ["https://music.yandex.ru/playlists/c6d6c277-ba3a-dbe4-88f8-76da502fa02c",
                "https://music.yandex.ru/playlists/lk.71baaa42-0bf5-4183-8bb6-85de810301cb",
                "https://music.yandex.kz/playlists/ps.6a098c6c-be76-4e0f-813a-8963bab7c78e",
                "https://music.yandex.ru/users/music-blog/playlists/2542"]:
        page.locator("#quickInput").fill(url+"?utm_source=share")
        page.locator("#quickTarget").select_option("spotify")
        page.locator("#quickContinue").click()
        expect(page.locator("#quickStatus")).to_contain_text("Yandex Music")
        expect(page.locator("#quickSource")).to_have_attribute("href",url)
        expect(page.locator("#quickNative")).to_have_attribute("href","https://support.spotify.com/article/importing-your-playlists-to-spotify/")
    page.locator("#quickInput").fill("https://music.apple.com/ru/playlist/sample/pl.9ab8947a745d4f1ca98f3b533ac646a0")
    page.locator("#quickTarget").select_option("yandex")
    page.locator("#quickContinue").click()
    expect(page.locator("#quickStatus")).to_contain_text("Apple Music")
    expect(page.locator("#quickNative")).to_have_attribute("href","https://music.yandex.ru/import")
    page.locator("#quickInput").fill("https://example.com/playlist/evil")
    page.locator("#quickContinue").click()
    expect(page.locator("#quickStatus")).to_contain_text("not a supported")
    expect(page.locator("#quickResult")).to_be_hidden()
    page.locator("#quickInput").fill("Example artist — Fictional track")
    page.locator("#quickContinue").click()
    expect(page.locator("#statTotal")).to_have_text("1")
    expect(page.locator("#row-0 h5")).to_have_text("Fictional track")
    context.close()
    context=browser.new_context(locale="ru-RU", viewport={"width":390,"height":844})
    page=context.new_page()
    page.goto(base)
    if page.locator("#quickStatus").inner_text().startswith("Paste "):
        page.locator("#lang").click()
    page.locator("#quickInput").fill("https://music.yandex.ru/playlists/c6d6c277-ba3a-dbe4-88f8-76da502fa02c")
    page.locator("#quickTarget").select_option("spotify")
    page.locator("#quickContinue").click()
    expect(page.locator("#quickStatus")).to_contain_text("Источник")
    expect(page.locator("#quickSource")).to_be_visible()
    expect(page.locator("#quickNative")).to_have_attribute("href","https://support.spotify.com/article/importing-your-playlists-to-spotify/")
    context.close()

def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch()
            for width,height in [(1366, 900), (390, 844), (768, 900)]:
                check_layout(browser, base, width, height)
            check_link_import(browser, base)
            check_quick_start(browser,base)
            browser.close()
    finally:
        server.shutdown()

if __name__ == "__main__":
    main()
