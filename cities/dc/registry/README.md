# Registry

One JSON file per domain (`transit.json`, `env.json`, …). Each record describes a source the server may load.

Metrorail train positions are the `wmata-rail` adapter. They run when `WMATA_API_KEY` is set on the server and are not stored. The `wmata-bus` record stays a stub; Metrobus is `transit-metrobus`.