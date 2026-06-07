// Reversible day/night theming. We snapshot each base layer's paint value the
// first time we touch it, recolor for night, and restore the snapshot for day.

export type Theme = "day" | "night";

const snapshot: Record<string, any> = {};
function snap(map: any, id: string, prop: string) {
  const k = id + "|" + prop;
  if (!(k in snapshot)) {
    try {
      snapshot[k] = map.getPaintProperty(id, prop);
    } catch {
      snapshot[k] = undefined;
    }
  }
}
function setP(map: any, id: string, prop: string, val: any) {
  try {
    map.setPaintProperty(id, prop, val);
  } catch {
    /* layer lacks this prop — ignore */
  }
}
function restoreP(map: any, id: string, prop: string) {
  const k = id + "|" + prop;
  if (k in snapshot) setP(map, id, prop, snapshot[k]);
}

const DAY_BUILDINGS = [
  "interpolate", ["linear"], ["coalesce", ["get", "render_height"], 6],
  0, "#ece6da", 30, "#ddd4c2", 90, "#cabd9f", 200, "#b6a47c",
];
const NIGHT_BUILDINGS = [
  "interpolate", ["linear"], ["coalesce", ["get", "render_height"], 6],
  0, "#10182e", 30, "#172541", 90, "#26396a", 160, "#3c569a", 240, "#d8b06b",
];

// Lower Broadway centerline (river end → Bridgestone end) for the neon strip.
const BROADWAY: [number, number][] = [
  [-86.77205, 36.1617],
  [-86.7743, 36.1611],
  [-86.7764, 36.16045],
  [-86.7782, 36.1598],
  [-86.7798, 36.1592],
];

export function addNeonBroadway(map: any) {
  if (map.getSource("neon-broadway")) return;
  map.addSource("neon-broadway", {
    type: "geojson",
    data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: BROADWAY } },
  });
  map.addLayer({
    id: "neon-broadway-glow",
    type: "line",
    source: "neon-broadway",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ff2db7", "line-width": 12, "line-blur": 9, "line-opacity": 0 },
  });
  map.addLayer({
    id: "neon-broadway-core",
    type: "line",
    source: "neon-broadway",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffd9f6", "line-width": 2.6, "line-opacity": 0 },
  });
}

export function applyTheme(map: any, mode: Theme) {
  const night = mode === "night";
  const layers = map.getStyle().layers || [];

  for (const l of layers) {
    const id: string = l.id;
    if (/^(cruise-|landmark|traffic|neon-|mission|signal)/.test(id)) continue; // our own layers

    if (l.type === "background") {
      snap(map, id, "background-color");
      night ? setP(map, id, "background-color", "#0a0d18") : restoreP(map, id, "background-color");
    } else if (l.type === "fill") {
      snap(map, id, "fill-color");
      if (night) {
        const dark = /water/i.test(id)
          ? "#070b1c"
          : /(park|wood|grass|forest|golf|cemetery|landcover|landuse|green|pitch|sand)/i.test(id)
            ? "#0d1a14"
            : "#11151f";
        setP(map, id, "fill-color", dark);
      } else restoreP(map, id, "fill-color");
    } else if (l.type === "line") {
      snap(map, id, "line-color");
      if (night) {
        const major = /(motorway|trunk|primary|secondary)/i.test(id);
        setP(map, id, "line-color", major ? "#4a5270" : "#262c41");
      } else restoreP(map, id, "line-color");
    } else if (l.type === "symbol") {
      snap(map, id, "text-color");
      snap(map, id, "text-halo-color");
      if (night) {
        setP(map, id, "text-color", "#aab4d6");
        setP(map, id, "text-halo-color", "#05070f");
      } else {
        restoreP(map, id, "text-color");
        restoreP(map, id, "text-halo-color");
      }
    }
  }

  // our 3D buildings
  setP(map, "cruise-buildings", "fill-extrusion-color", night ? (NIGHT_BUILDINGS as any) : (DAY_BUILDINGS as any));
  setP(map, "cruise-buildings", "fill-extrusion-opacity", night ? 0.96 : 0.92);

  // neon Broadway
  setP(map, "neon-broadway-glow", "line-opacity", night ? 0.9 : 0);
  setP(map, "neon-broadway-core", "line-opacity", night ? 1 : 0);

  // sky / atmosphere
  try {
    map.setSky(
      night
        ? { "sky-color": "#070a14", "horizon-color": "#1b2540", "fog-color": "#0a0e1c", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.5 }
        : { "sky-color": "#bcd6f2", "horizon-color": "#dce8f4", "fog-color": "#eaf0f7", "sky-horizon-blend": 0.8, "horizon-fog-blend": 0.6 },
    );
  } catch {
    /* setSky unavailable — fine */
  }
}
