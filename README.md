# 🎸 Nashville Cruise

Drive a car across an accurate, stylized 3D **Nashville / Davidson County**, rendered
from real OpenStreetMap data. Built for the "would a native recognize this?" test.

## How it works

- **[MapLibre GL JS](https://maplibre.org/)** renders real OSM streets + building
  footprints, extruded into stylized 3D.
- **[OpenFreeMap](https://openfreemap.org/)** serves the vector tiles — free, no API
  key, the whole county available on demand.
- A chase-cam car stays pinned to the focal point while a virtual position is integrated
  each frame and the camera is slammed to it (center + bearing) at 60fps.
- A landmark layer drops labeled beacons on the marquee spots and a **Warp to** menu lets
  you teleport-test each one.

## Controls

| Key | Action |
| --- | --- |
| ↑ / W | Accelerate |
| ↓ / S | Brake / reverse |
| ← → / A D | Steer |
| Space | Handbrake |
| R | Reset to Lower Broadway |

## Run

```bash
npm install
npm run dev
```

## Deploy

Static build (`npm run build` → `dist/`), deploys to Vercel as-is.

## Roadmap

- Snap the car to the real road graph (lane-accurate driving)
- Building collisions + traffic
- Night mode (Broadway neon)
- Hand-modeled hero landmarks (Batman Building, Ryman, Parthenon)
- Missions / pedal-tavern dodging / radio
- Touch controls for mobile

Map data © OpenStreetMap contributors, served by OpenFreeMap.
