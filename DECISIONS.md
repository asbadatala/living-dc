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