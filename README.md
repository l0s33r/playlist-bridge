<p align="center">
  <img src="assets/header.svg" alt="playlist.bridge — keep the music, change the service" width="900">
</p>

# Playlist Bridge

**[Open the free workspace →](https://l0s33r.github.io/playlist-bridge/)**

[![Checks](https://github.com/l0s33r/playlist-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/l0s33r/playlist-bridge/actions/workflows/ci.yml)
![Runtime](https://img.shields.io/badge/runtime-vanilla%20JS-728e85)
![Privacy](https://img.shields.io/badge/data-local%20only-728e85)

A local-first, bilingual (English / Russian) workspace for rebuilding your own playlists between Spotify, Apple Music and Yandex Music. It accepts music **metadata**, compares an optional destination reference, and produces a clear manual migration checklist.

**This is not an account-connected transfer service.** It neither streams/downloads audio nor modifies your streaming accounts. It offers prepared search links, human-confirmed checklist statuses and links to the destination service's official import instructions.

## Workflow

1. Choose source and destination.
2. Drop or paste an exported metadata list. Pick a playlist when the export contains multiple lists.
3. Optionally load an exported destination playlist or library to compare against that local reference.
4. Review exact ISRC clues, title/artist matches, alternative versions and duplicates.
5. Open a destination search, add the correct track in the service, then mark it added in Bridge.
6. Copy pending tracks, or export included tracks to CSV, TXT or JSON (plain text uses the destination candidate when explicitly selected). Reimport Bridge JSON to restore the route and marked-added flags.

The sample uses fictional artist and track names. No network request to a music service is made by the app.

## Supported inputs

| Format | What is read |
|---|---|
| Spotify Playlist JSON | Playlist groups and nested track name, artist, album, URI |
| Apple Music / iTunes XML plist | Local track dictionary and playlist item references, in original order |
| CSV / TSV | Header-mapped fields; quoted records, comma/semicolon/tab, UTF-8 BOM |
| Generic JSON | An array of track objects, or tracks/items/data/playlists containers |
| Plain text | One artist — title pair per line (title-only is allowed for searching) |
| M3U / M3U8 | Extended EXTINF metadata; file paths and URLs ignored |

Only UTF-8 plaintext metadata is accepted (up to 8 MiB and 10,000 rows per import). Extract an individual playlist export from downloaded archives on your device first. Do not select Spotify account history, binary audio or protected downloads. Yandex Music users can bring a personally prepared list; Bridge does not scrape a playlist URL or assume a consumer API is publicly available.

### CSV example

    title,artist,album,isrc,duration_ms
    Glass Echo,Paper Satellites,Signal Room,USAAA2600001,192000
    North Window,Archive Current,Winter Logic,USAAA2600002,224000

Title / Track Name / Name / Название is required. Artist, album, ISRC, duration and provider track link are optional. Duration (ms) uses milliseconds; Duration or Time uses seconds or MM:SS. Plain-text separators need spaces around a dash, em dash or pipe.

## Matching and duplicate semantics

- ISRC: valid identifiers are normalized to twelve alphanumeric characters. One equal identifier within the uploaded reference is a strong metadata clue, not a claim that a track is available or identical in a catalog.
- Title + artist: normalized exact text, optionally ranked with album and duration. Conflicting ISRCs, different durations and multiple versions require review.
- Alternatives: title-variant or same-title candidates are suggestions only. Each indexed key retains a bounded candidate sample; up to eight are shown.
- Duplicate flags: equal ISRC or equal available title/artist/album/duration fields. The first item remains in order; the rest are visible and excluded by default. You can keep intentional repetitions.
- Missing: no candidate in the **reference the user loaded**, not a service-wide search.
- Marked added: solely a user-controlled checklist status. Search links never change a library.

## Official service routes

| Service | Official route | Why Bridge does not silently transfer |
|---|---|---|
| Spotify | [Import playlists on mobile](https://support.spotify.com/us/article/importing-your-playlists-to-spotify/) · [Playlist data export](https://support.spotify.com/us/article/understanding-your-data/) | A registered Spotify app/client ID, scopes and user authorization are required; Personal tier is limited. |
| Apple Music | [Transfer your library](https://support.apple.com/en-gb/118249) · [Export a playlist on Mac](https://support.apple.com/en-tj/guide/music/mus27cd5060f/1.6/mac/26) | Official API requires a developer token and user authorization; native transfer depends on subscription and region. |
| Yandex Music | [Official collection transfer guide](https://yandex.ru/support/music/ru/collection/sync-and-transfer) | Yandex provides its own import flow. A documented public consumer playlist-write API for this static app was not identified. |

The official routes are separate services; any supported sources, authorization requirements, availability, subscription or regional limits are their responsibility. See [integration notes](docs/API.md) for the researched constraints and future architecture.

## Architecture

    local metadata file / clipboard
        │
        ▼
    bounded parsers → normalized tracks
        │
        ├─ duplicate flags (preserve order)
        └─ optional reference index → candidate suggestions
        │
        ▼
    local review UI → CSV / JSON / TXT + destination links

- Vanilla ES modules; zero runtime dependencies, no analytics, no persistent browser storage.
- CSP denies all network connections, framing, workers, forms and third-party scripts; imported strings are rendered with textContent, never HTML.
- Imported track URLs are reduced to recognized HTTPS track URLs. Destination searches are encoded and only opened by the user. CSV export neutralizes formula-leading cells; JSON preserves metadata.
- XML DTD/entity declarations are rejected except the standard Apple plist declaration, which is stripped before parsing. No external entities or network calls.
- A user-selected file stays in tab memory. Reload clears the workspace. Explicit local downloads and clipboard exports stay under the user's control; treat them as potentially private.
- Original ASCII signal animation stops when paused, outside the viewport, when the tab is hidden, or when reduced motion is preferred.
- Mobile-first cards, labelled controls, keyboard focus, visible motion pause and EN/RU language switch.

## Run locally

No npm installation is necessary to use the app:

    python3 -m http.server 8080

Open http://localhost:8080 (ES modules require HTTP(S), not a file URL).

Run the dependency-free logic and static checks with Node.js 22+:

    node --test tests/core.test.mjs
    node --check app.mjs
    node --check i18n.mjs
    python3 tests/check_static.py

The browser test suite uses Playwright only as a development dependency:

    python3 -m pip install playwright
    python3 -m playwright install chromium
    python3 tests/browser_smoke.py

GitHub Pages serves the root directory directly. No build pipeline, app secrets, proxy, API keys or backend are needed.

## Limits

This tool is intentionally metadata-only. It does not claim direct migration, a complete destination catalog search, perfect matching, DRM access or playback. Service names are used descriptively; this project is not affiliated with Spotify, Apple or Yandex.

---

Made by [los33r](https://github.com/l0s33r).
