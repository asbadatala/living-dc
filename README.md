# Living Washington DC

**A miniature Washington that runs on the real city's data.** Built on [Living Boston](https://github.com/RealMithrandir/living-boston) by Philip Anderson. Part of [Living World](https://world.pja.fyi).

By [Ankit Badatala](https://github.com/asbadatala). This repository tracks the DC port; the upstream engine is merged from [RealMithrandir/living-boston](https://github.com/RealMithrandir/living-boston) via an `upstream` remote.

**Status:** PR1 scaffold — city plug-in under `cities/dc/`, landmark contract, and tests. Baked tiles and live feeds land in parallel streams after PR1 merges.

## Run it

Needs Node 22.12 or newer (20.19+ also works).

```sh
git clone https://github.com/asbadatala/living-dc && cd living-dc
npm install
CITY=dc DISABLE_ADAPTERS=. npm run dev    # http://localhost:5173
```

Without tile assets the UI shows the engine empty state; the server should still start. Boston remains the default `CITY` for this fork until DC tiles ship:

```sh
npm run dev    # CITY=boston when unset
```

## Washington DC plug-in

| Path | Purpose |
|------|---------|
| `cities/dc/city.json` | Centre (Washington Monument), bounds, airport, views |
| `cities/dc/bake/` | Offline bake: shell, OSM landmarks, CC3D landmarks |
| `cities/dc/bake/SCHEMA.md` | Frozen neutral landmark mesh contract |
| `cities/dc/bake/landmarks.json` | Nine Mall landmarks: cut radii and source assignment |
| `DECISIONS.md` / `SPEC.md` | Product and licence decisions |

```sh
CITY=dc npm run bake    # fails at first unimplemented step until stream (a) lands
```

## Licence

MIT — see [LICENSE](LICENSE) (Living Boston contributors and Ankit Badatala).

## Living Boston

The full Boston feature set, deployment guide, and architecture notes remain in this tree from upstream. See Philip's README sections under `docs/` and [boston.pja.fyi](https://boston.pja.fyi) for the reference city.