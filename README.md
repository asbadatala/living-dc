# Living DC

**A miniature of Washington, DC that runs on the real city's data.** Built on [Living Boston](https://github.com/RealMithrandir/living-boston) by Philip Anderson. Part of [Living World](https://world.pja.fyi).

By [Ankit Badatala](https://github.com/asbadatala). This repository tracks the DC port; the upstream engine is merged from [RealMithrandir/living-boston](https://github.com/RealMithrandir/living-boston) via an `upstream` remote.

https://github.com/user-attachments/assets/df351490-0fdf-45ce-907e-e9026027ff2f

*The in-app tour at 1.4x: the White House, Washington Monument, Jefferson Memorial and Pentagon, a real plane landing at Reagan National, a Metro train over the Potomac, the boats at the Wharf, a summer sunset and the turn to winter. Every vehicle in it is live data.*

**Status:** running locally on a baked tile pack (OpenStreetMap, Overture, DC 3D buildings and USGS LiDAR) with live aircraft, boats, Metrorail, buses, bikeshare, traffic and weather. Not yet deployed to a server.

## Run it

Needs Node 22.12 or newer (20.19+ also works).

```sh
git clone https://github.com/asbadatala/living-dc && cd living-dc
npm install
CITY=dc DISABLE_ADAPTERS=. npm run dev    # http://localhost:5173
```

Without tile assets the UI shows the engine empty state; the server should still start. DC is the default city. Click **Tour** at the left of the toolbar for the guided flight in the video above. Boston is still in the tree:

```sh
CITY=boston npm run dev
```

## Washington DC plug-in

| Path | Purpose |
|------|---------|
| `cities/dc/city.json` | Centre (Washington Monument), bounds, airport, views, the Tour (`showcase`) |
| `cities/dc/bake/` | Offline bake: shell, OSM landmarks, CC3D landmarks |
| `cities/dc/bake/SCHEMA.md` | Frozen neutral landmark mesh contract |
| `cities/dc/bake/landmarks.json` | Nine Mall landmarks: cut radii and source assignment |
| `DECISIONS.md` / `SPEC.md` | Product and licence decisions |

```sh
CITY=dc npm run bake    # the full bake; it normally runs on GitHub Actions (dc-bake workflow)
```

### Record the demo video

With the app running (`npm run dev`), in a second terminal:

```sh
node tools/dev/tour-film.mjs            # demo/living-dc-tour-1.4x-1080p60.mp4, about 10 minutes
node tools/dev/tour-film.mjs --readme   # also a copy under 10 MB for this README
node tools/dev/tour-film.mjs --help     # every flag: --speed, --full, --readme-only, --out, --fps
```

The tour is the `showcase` section of `cities/dc/city.json`. Videos go in `demo/`, which git ignores.

## Licence

MIT — see [LICENSE](LICENSE) (Living Boston contributors and Ankit Badatala).

## Living Boston

The full Boston feature set, deployment guide, and architecture notes remain in this tree from upstream. See Philip's README sections under `docs/` and [boston.pja.fyi](https://boston.pja.fyi) for the reference city.
