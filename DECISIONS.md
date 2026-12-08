# Living Washington DC — decisions

These override generic plan text where they differ. Source: Ankit, Dec 8, 2026.

- **Repo:** public [asbadatala/living-dc](https://github.com/asbadatala/living-dc). Every PR targets `main` on this repo, never upstream [RealMithrandir/living-boston](https://github.com/RealMithrandir/living-boston).
- **Upstream:** engine changes stay generic and outside `cities/dc/` so they can merge to Living Boston later. DC-specific code stays under `cities/dc/`.
- **Timeline:** ship the full DC port in one push (Dec 8, 2026); usage overage approved.
- **WMATA:** excluded this round. No WMATA adapter; registry records exist only as disabled stubs until authorization.
- **Data terms:** free, non-commercial hobby project. Use adsb.fi and AIS patterns like Boston where terms allow display with attribution; do not drop features on strict readings unless legally necessary.
- **Hard limits:** no paid data (no Cityweft, no Google 3D Tiles). Never commit `cityweft/` or `dc3d` caches. Crime as day-old aggregates only. No 311 free text.
- **License and credit:** keep MIT with Philip's notice plus Ankit's copyright line; README credits "Built on Living Boston".
- **Commits:** author `asbadatala <ankitbadatala2019@gmail.com>` only. No strategy.com or mstr emails.
- **UI:** engine panel UI unchanged for V1.
- **Screenshots:** none unless Ankit approves; verify with numeric and headless checks.

## Landmark mesh sources (integration a3, Dec 8, 2026)

The numeric gate in `cities/dc/bake/landmark_decision.py` chooses between OSM and CC3D only for the U.S. Capitol and the Washington Monument, where both streams emit a mesh. It scores bbox error against published dimensions and a light volume plausibility term. The picked source and the candidate metrics are written to `cities/dc/bake/landmarks.json` and mirrored at `cities/dc/landmarks.json`.

Integrated bake (a3) results:

| Landmark | Picked | OSM score | CC3D score | Notes |
|----------|--------|-----------|------------|-------|
| U.S. Capitol | **osm** | 0.3501 | 0.4828 | OSM height 87.78 m, footprint 26,766 m², bbox 137.8 × 265.0 m vs CC3D 72.79 m and 14,894 m². |
| Washington Monument | **osm** | 0.1622 | 0.1701 | OSM 169.16 m (555 ft) and 380 m² footprint vs CC3D 168.90 m and 356 m². |

All other landmarks use the only mesh available (OSM for Lincoln, Jefferson, White House; CC3D for Castle, National Cathedral, LOC). Union Station stays shell-only until an OSM mesh lands. White House CC3D redaction fill remains off (`CC3D_REDACTION_FILL` unset).

The hard limits above stay standing for this landmark pass: no paid data (no Cityweft, no Google 3D Tiles), no data caches in the repo, crime only as day-old aggregates, no 311 free text, MIT with the Living Boston credit, WMATA off.

## National Cathedral stays CyberCity3D (Dec 8, 2026)

The office-complex reading was an I3S shell left beside the mesh, drawn with the window-grid shader. The CC3D mesh itself is the cathedral.

Checked against `cities/dc/landmarks.json` and the offline fixture `cities/dc/tests/fixtures/cc3d/national-cathedral.i3s.gz`: 279 vertices, 422 triangles, height 82.95 m, footprint 7,629 m², bbox 147.7 × 140.9 m, tip about 22 m. `passes("cathedral")` accepts that shape. A slab with the same height and footprint fails the gate, because the tip must stay under 40 m and under 0.35 of the long side. `landmarks_osm` has no cathedral target, so there is no OSM mesh to switch to. Source stays `cc3d`.

## Layers, Places, and About as modals (proposed, not adopted)

Ankit's modal-first rule would turn Layers, Places, and About into modals. They are side panels today. This is a proposal only. Not adopted, and not built.