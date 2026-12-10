# Pinned post locations

`20261243000000_pinned_post_locations.sql` makes the map pin the only source of a post's location.

- **Pin required for new posts.** Posters must pin a point inside the CvSU Indang campus outline. The existing `posts_campus_coordinates` check rejects points outside it. The web now uses the same tappable map as devices instead of typed coordinates.
- **The server names the location.** The `set_post_location` trigger overwrites `posts.location` from the pin, so the name can't contradict it. Whatever text the client sends is ignored.
  - The name is the campus place containing the pin. Otherwise it is "Near <place>" for the closest place within 40 m, or else "CvSU Indang campus".
  - `describe_campus_location(lat, lon)` gives the app the same name before posting.
- **Optional detail.** `posts.location_detail` (120 characters at most, trimmed, blank stored as null) holds things the map can't show, such as a floor or room. The post page shows it after the place name. It never renames the location.
- **Older posts** keep their typed location. When their owner edits any detail, a pin is required, and the name then comes from it. Removing a pin is refused.
- **Client writes only.** The trigger runs as the caller and only enforces these rules for client writes (role `authenticated`). Administrator, seed and maintenance writes, and functions that run with owner rights, are unaffected, for example status changes and hiding.
- **Campus places.** `private.campus_places` holds 51 named campus areas from OpenStreetMap (ODbL), fetched 2026-12-10. Outlines are stored in metres from 14.2° N, 120.882° E.
  - Clients can't read the table.
  - To add or correct a place, add a migration that inserts or updates rows in that table, and keep the attribution.
  - Some campus places (for example the Student Union Building) exist in OpenStreetMap only as points and are not included yet.

Test: `npm run test:post-locations`. Device checks: tapping the map on Android, iOS and the web; the name shown after tapping; editing an old post with no pin; and slow connections while the name is loading.
