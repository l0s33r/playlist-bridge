# Provider integration notes

Reviewed against official documentation on December 28, 2026. This project processes a user's exported playlist metadata locally. Direct account integration is deliberately absent.

## Spotify

- [Spotify Web API access tiers](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers): Personal apps are for a limited authorized user group (owner plus up to five additional users), and the owner needs Spotify Premium.
- [PKCE authorization flow](https://developer.spotify.com/business/documentation/web-api/concepts/authorization-code-pkce-flow): user-facing browser/desktop apps can use Authorization Code with PKCE without a client secret, but need a registered application/client ID, exact registered HTTPS redirect URI and user authorization; scopes must cover the desired playlist operations.
- [Playlist add-items endpoint](https://developer.spotify.com/personal/documentation/web-api/reference/add-items-to-playlist) allows authorized playlist mutations.
- [December 2026 developer updates](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers): Business tier requires business verification and approval. Public multi-user use cannot assume Personal tier will suffice.
- [Developer Policy](https://developer.spotify.com/policy): user data and the metadata of a user's own playlists may be portable subject to applicable terms; no streaming integration or audio transfer is implemented here.
- [Data export](https://support.spotify.com/us/article/understanding-your-data/) includes playlists in JSON; [official mobile import](https://support.spotify.com/us/article/importing-your-playlists-to-spotify/) uses Spotify's partner flow.

A future authorized implementation should register an appropriate app, verify current scopes/access, use state and PKCE, avoid storing credentials persistently, honor rate/quota limits, preserve explicit user approval and never claim metadata equals catalog availability. It should not embed a secret in the Pages repository.

## Apple Music

- [MusicKit](https://developer.apple.com/musickit/) and [media identifier/private key](https://developer.apple.com/help/account/capabilities/create-a-media-identifier-and-private-key/) document the developer-token signing setup.
- [User authentication](https://developer.apple.com/documentation/applemusicapi/user-authentication-for-musickit) requires a Music User Token for personal library requests; MusicKit can obtain this only with user authorization.
- [Playlist export](https://support.apple.com/en-tj/guide/music/mus27cd5060f/1.6/mac/26) supports metadata-only copies on Mac.
- [Official transfer](https://support.apple.com/en-gb/118249) requires Apple Music subscription and supported regions/services; the current Apple guide excludes China mainland, Myanmar and Russia for the transfer feature.

A private signing key belongs on an authorized server, never in GitHub Pages. A site cannot pretend to securely issue developer tokens without appropriate credentials and signing infrastructure. This version supports file import and user-clicked public search links instead.

## Yandex Music

- [Collection transfer documentation](https://yandex.ru/support/music/ru/collection/sync-and-transfer) links to the official import workflow.
- [Yandex API registration guidance](https://www.yandex.com/dev/id/doc/en/register-api) describes generic API registration and requiring documented service-specific APIs.
- [Playlist management](https://yandex.ru/support/music/ru/collection/playlists-and-uploading) documents the user-facing add/edit flow.

A documented public consumer Music playlist-writing API appropriate for an anonymous GitHub Pages application was not identified in official developer documentation. Yandex OAuth itself is not a Music API grant. No undocumented endpoints, scraping, borrowed tokens, cookie extraction, regional restriction bypass or credential capture are used.

## Scope of this version

This project does not use provider API credentials at all. It accepts only metadata the user explicitly provides and opens normal provider links when the user chooses. It does not fetch tracks, streaming URLs, lyrics, audio files or cover art from services, train models on provider content, or manipulate anyone's library. The uploaded destination reference is not a complete service inventory: matching is deterministic comparison of local records. A user can choose a candidate, open it or search manually and mark an item added after actually adding it. Native official imports are separate from this checklist.

Provider requirements change. Revisit current official terms, API docs, consent, quotas, market eligibility and data policy before any future OAuth integration.
