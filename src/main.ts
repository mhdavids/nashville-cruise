import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { LANDMARKS } from "./landmarks";
import { RAD, DEG, M_LAT, mPerLng, type Seg, type CarState, type Ctx } from "./core";
import { applyTheme, addNeonBroadway, type Theme } from "./night";
import { createTraffic } from "./traffic";
import { createMissions } from "./missions";

/* ------------------------------------------------------------------ *
 * Nashville Cruise — drive a chase-cam car over real OSM map data.
 * World model (roads + buildings) is read live from the vector tiles;
 * the car aligns to the street it's on and treats buildings as solid.
 * ------------------------------------------------------------------ */

const START = { ...LANDMARKS[0] };
const player: CarState = { lng: START.lng, lat: START.lat, heading: START.heading!, speed: 0 };

// camera: a close, low chase view so the car reads at realistic scale
const ZOOM = 18;
const PITCH = 66;

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/liberty",
  center: [START.lng, START.lat],
  zoom: ZOOM,
  pitch: PITCH,
  bearing: START.heading!,
  interactive: false,
  maxPitch: 75,
});

map.on("styleimagemissing", (e) => {
  const id = (e as any).id as string;
  if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
});

// driving tuning
const ACCEL = 9, BRAKE = 16, FRICTION = 0.8, MAX_SPEED = 33, MAX_REVERSE = 8, TURN_RATE = 95;
const SNAP_R = 24, LANE = 2.6, ALIGN = 3.0, LATERAL = 3.0, ALONG_MIN = 0.4, HARVEST_R = 180;

function closestOnSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx, cy = ay + t * dy, ex = px - cx, ey = py - cy;
  return { d2: ex * ex + ey * ey, cx, cy, dx, dy };
}
function blendAngle(a: number, b: number, t: number) {
  return (a + (((b - a + 540) % 360) - 180) * t + 360) % 360;
}

// ---- player car sprite (a flat, map-aligned symbol, like the AI cars) ----
function playerFeature(): any {
  return { type: "Feature", properties: { bearing: player.heading }, geometry: { type: "Point", coordinates: [player.lng, player.lat] } };
}
function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function makePlayerIcon(): any {
  const w = 34, h = 60;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const c = cv.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  c.fillStyle = "rgba(0,0,0,0.30)";
  c.beginPath();
  c.ellipse(w / 2, h - 8, 14, 6, 0, 0, 7);
  c.fill();
  c.fillStyle = "#e23330";
  c.strokeStyle = "#ffffff";
  c.lineWidth = 2.5;
  rr(c, 5, 5, 24, 50, 10);
  c.fill();
  c.stroke();
  c.fillStyle = "#b8201d";
  rr(c, 10, 23, 14, 17, 5);
  c.fill();
  c.fillStyle = "#1b1d27";
  rr(c, 9, 10, 16, 10, 4);
  c.fill();
  rr(c, 9, 42, 16, 9, 4);
  c.fill();
  c.fillStyle = "#fff6cf";
  c.beginPath();
  c.arc(10, 7, 2.2, 0, 7);
  c.arc(24, 7, 2.2, 0, 7);
  c.fill();
  return c.getImageData(0, 0, w, h);
}

// ---- world cache, harvested from the loaded vector tiles ----
let VSRC = "";
type Poly = { ring: [number, number][]; minx: number; miny: number; maxx: number; maxy: number };
let roadSegs: Seg[] = [];
let bldgs: Poly[] = [];
let harvestRef = { lng: START.lng, lat: START.lat };
let lastHarvest = 0;

function harvest() {
  if (!VSRC) return;
  const ref = { lng: player.lng, lat: player.lat };
  const mlng = mPerLng(ref.lat);
  const R2 = HARVEST_R * HARVEST_R;

  const segs: Seg[] = [];
  for (const f of map.querySourceFeatures(VSRC, { sourceLayer: "transportation" })) {
    const g = (f as any).geometry;
    if (!g) continue;
    const lines: any[] = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const line of lines) {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i] as [number, number];
        const b = line[i + 1] as [number, number];
        const mx = ((a[0] + b[0]) / 2 - ref.lng) * mlng;
        const my = ((a[1] + b[1]) / 2 - ref.lat) * M_LAT;
        if (mx * mx + my * my < R2) segs.push({ a, b });
      }
    }
  }
  roadSegs = segs;

  const polys: Poly[] = [];
  for (const f of map.querySourceFeatures(VSRC, { sourceLayer: "building" })) {
    const g = (f as any).geometry;
    if (!g) continue;
    const rings: any[] = g.type === "Polygon" ? [g.coordinates[0]] : g.type === "MultiPolygon" ? g.coordinates.map((p: any) => p[0]) : [];
    for (const ring of rings) {
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const p of ring) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < miny) miny = p[1];
        if (p[1] > maxy) maxy = p[1];
      }
      const mx = ((minx + maxx) / 2 - ref.lng) * mlng;
      const my = ((miny + maxy) / 2 - ref.lat) * M_LAT;
      if (mx * mx + my * my < (HARVEST_R + 40) * (HARVEST_R + 40)) polys.push({ ring, minx, miny, maxx, maxy });
    }
  }
  bldgs = polys;
  harvestRef = ref;
}

function inAnyBuilding(lng: number, lat: number) {
  for (const b of bldgs) {
    if (lng < b.minx || lng > b.maxx || lat < b.miny || lat > b.maxy) continue;
    const r = b.ring;
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

function nearestRoad(maxR = SNAP_R) {
  const ref = { lng: player.lng, lat: player.lat };
  const mlng = mPerLng(ref.lat);
  const lim = maxR + 6;
  let best: { d2: number; cx: number; cy: number; dx: number; dy: number } | null = null;
  for (const s of roadSegs) {
    const ax = (s.a[0] - ref.lng) * mlng, ay = (s.a[1] - ref.lat) * M_LAT;
    const bx = (s.b[0] - ref.lng) * mlng, by = (s.b[1] - ref.lat) * M_LAT;
    if (Math.min(ax, bx) > lim || Math.max(ax, bx) < -lim) continue;
    if (Math.min(ay, by) > lim || Math.max(ay, by) < -lim) continue;
    const c = closestOnSeg(0, 0, ax, ay, bx, by);
    if (!best || c.d2 < best.d2) best = { d2: c.d2, cx: c.cx, cy: c.cy, dx: c.dx, dy: c.dy };
  }
  return best;
}

function snapSpawn(preferred?: number) {
  const best = nearestRoad(90);
  if (!best || best.d2 > 90 * 90) return;
  player.lng += best.cx / mPerLng(player.lat);
  player.lat += best.cy / M_LAT;
  let rdx = best.dx, rdy = best.dy;
  const rl = Math.hypot(rdx, rdy) || 1;
  rdx /= rl;
  rdy /= rl;
  const opt1 = (Math.atan2(rdx, rdy) * DEG + 360) % 360;
  const opt2 = (opt1 + 180) % 360;
  const pref = preferred ?? player.heading;
  const da = Math.abs(((opt1 - pref + 540) % 360) - 180);
  const db = Math.abs(((opt2 - pref + 540) % 360) - 180);
  player.heading = da <= db ? opt1 : opt2;
}

function respawn(preferred?: number) {
  map.jumpTo({ center: [player.lng, player.lat], bearing: player.heading, pitch: PITCH, zoom: ZOOM });
  map.once("idle", () => {
    harvest();
    snapSpawn(preferred);
  });
}

// ---- input ----
const keys: Record<string, boolean> = {};
const DRIVE_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d", "W", "A", "S", "D", " "]);
addEventListener("keydown", (e) => {
  if (DRIVE_KEYS.has(e.key)) e.preventDefault();
  keys[e.key] = true;
  if (e.key === "r" || e.key === "R") resetToStart();
  if (e.key === "n" || e.key === "N") toggleTheme();
});
addEventListener("keyup", (e) => (keys[e.key] = false));
const down = (...k: string[]) => k.some((x) => keys[x]);

function resetToStart() {
  player.lng = START.lng;
  player.lat = START.lat;
  player.heading = START.heading!;
  player.speed = 0;
  respawn(START.heading);
}

// ---- HUD ----
const mphEl = document.getElementById("mph")!;
const placeEl = document.getElementById("place")!;
const warpEl = document.getElementById("warp") as HTMLSelectElement;
const themeBtn = document.getElementById("theme-btn")!;

for (const lm of LANDMARKS) {
  const opt = document.createElement("option");
  opt.value = lm.name;
  opt.textContent = lm.name;
  warpEl.appendChild(opt);
}
warpEl.addEventListener("change", () => {
  const lm = LANDMARKS.find((l) => l.name === warpEl.value);
  if (lm) {
    player.lng = lm.lng;
    player.lat = lm.lat;
    player.heading = lm.heading ?? player.heading;
    player.speed = 0;
    respawn(lm.heading);
    flashPlace(lm.name);
  }
  warpEl.blur();
});

let placeTimer: number | undefined;
function flashPlace(text: string) {
  placeEl.textContent = text;
  placeEl.classList.add("show");
  clearTimeout(placeTimer);
  placeTimer = window.setTimeout(() => placeEl.classList.remove("show"), 2600);
}

let nearby: string | null = null;
function checkProximity() {
  let closest: { name: string; d: number } | null = null;
  for (const lm of LANDMARKS) {
    const dx = (lm.lng - player.lng) * mPerLng(player.lat);
    const dy = (lm.lat - player.lat) * M_LAT;
    const d = Math.hypot(dx, dy);
    if (!closest || d < closest.d) closest = { name: lm.name, d };
  }
  if (closest && closest.d < 170) {
    if (nearby !== closest.name) {
      nearby = closest.name;
      flashPlace("📍 " + closest.name);
    }
  } else if (closest && closest.d > 270) {
    nearby = null;
  }
}

// ---- subsystems (created on load) ----
let traffic: ReturnType<typeof createTraffic> | null = null;
let missions: ReturnType<typeof createMissions> | null = null;
let theme: Theme = "day";
function toggleTheme() {
  theme = theme === "day" ? "night" : "day";
  applyTheme(map, theme);
  traffic?.setTheme(theme);
  themeBtn.textContent = theme === "day" ? "🌙 Night" : "☀️ Day";
}
themeBtn.addEventListener("click", toggleTheme);

// ---- build the world on load ----
map.on("load", () => {
 try {
  const style = map.getStyle();
  for (const [id, s] of Object.entries(style.sources || {})) {
    if ((s as any).type === "vector") {
      VSRC = id;
      break;
    }
  }
  for (const l of style.layers || []) {
    if (/build/i.test(l.id)) {
      try {
        map.removeLayer(l.id);
      } catch {
        /* ignore */
      }
    }
  }
  const firstSymbol = (style.layers || []).find((l) => l.type === "symbol")?.id;

  if (VSRC) {
    map.addLayer(
      {
        id: "cruise-buildings",
        type: "fill-extrusion",
        source: VSRC,
        "source-layer": "building",
        minzoom: 13,
        paint: {
          "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 6], 0, "#ece6da", 30, "#ddd4c2", 90, "#cabd9f", 200, "#b6a47c"],
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.92,
        } as any,
      },
      firstSymbol,
    );
  }

  addNeonBroadway(map);

  map.addSource("landmarks", {
    type: "geojson",
    data: { type: "FeatureCollection", features: LANDMARKS.map((l) => ({ type: "Feature", properties: { name: l.name }, geometry: { type: "Point", coordinates: [l.lng, l.lat] } })) } as any,
  });
  map.addLayer({
    id: "landmark-dots",
    type: "circle",
    source: "landmarks",
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 7], "circle-color": "#e2342f", "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "landmark-labels",
    type: "symbol",
    source: "landmarks",
    minzoom: 12,
    layout: { "text-field": ["get", "name"], "text-size": 12.5, "text-font": ["Noto Sans Bold"], "text-anchor": "bottom", "text-offset": [0, -0.7], "text-allow-overlap": false },
    paint: { "text-color": "#1a1320", "text-halo-color": "#fff", "text-halo-width": 2 },
  });

  const ctx: Ctx = { map, player, landmarks: LANDMARKS, roadSegs: () => roadSegs, nearestRoad, inAnyBuilding, flashPlace };
  traffic = createTraffic(ctx);
  missions = createMissions(ctx);

  // the player's car — a real, ground-aligned sprite on top of traffic
  map.addImage("player-car", makePlayerIcon(), { pixelRatio: 2 });
  map.addSource("player", { type: "geojson", data: playerFeature() });
  map.addLayer({
    id: "player-car",
    type: "symbol",
    source: "player",
    layout: {
      "icon-image": "player-car",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 15, 0.45, 18, 1.0, 19.5, 1.6],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map",
      "icon-pitch-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });

  // chase framing: push the car toward the lower third so more road shows ahead
  const setPad = () => map.setPadding({ top: Math.round(window.innerHeight * 0.3), bottom: 0, left: 0, right: 0 });
  setPad();
  addEventListener("resize", setPad);

  applyTheme(map, "day");

  map.once("idle", () => {
    harvest();
    snapSpawn(START.heading);
  });
  requestAnimationFrame(loop);
 } catch (e) {
  console.error("Nashville Cruise — load error:", e);
 }
});

// ---- the game loop ----
let last = performance.now();
function loop(now: number) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const prevLng = player.lng, prevLat = player.lat;

  if (down("ArrowUp", "w", "W")) player.speed += ACCEL * dt;
  else if (down("ArrowDown", "s", "S")) player.speed -= BRAKE * dt;
  else player.speed -= player.speed * FRICTION * dt;
  if (down(" ")) player.speed -= Math.sign(player.speed) * BRAKE * 1.5 * dt;
  player.speed = Math.max(-MAX_REVERSE, Math.min(MAX_SPEED, player.speed));
  if (Math.abs(player.speed) < 0.06 && !down("ArrowUp", "w", "W", "ArrowDown", "s", "S")) player.speed = 0;

  const steerInput = (down("ArrowLeft", "a", "A") ? 1 : 0) - (down("ArrowRight", "d", "D") ? 1 : 0);
  const grip = Math.min(1, Math.abs(player.speed) / 7);
  player.heading -= steerInput * TURN_RATE * dt * grip * Math.sign(player.speed || 1);
  player.heading = (player.heading + 360) % 360;

  let postLng = player.lng, postLat = player.lat;
  const best = Math.abs(player.speed) > 0.3 ? nearestRoad() : null;
  if (best && best.d2 < SNAP_R * SNAP_R) {
    let rdx = best.dx, rdy = best.dy;
    const rl = Math.hypot(rdx, rdy) || 1;
    rdx /= rl;
    rdy /= rl;
    const hx = Math.sin(player.heading * RAD), hy = Math.cos(player.heading * RAD);
    if (rdx * hx + rdy * hy < 0) {
      rdx = -rdx;
      rdy = -rdy;
    }
    const along = rdx * hx + rdy * hy;
    if (along > ALONG_MIN) {
      const turning = steerInput !== 0;
      const roadHeading = (Math.atan2(rdx, rdy) * DEG + 360) % 360;
      player.heading = blendAngle(player.heading, roadHeading, Math.min(1, (turning ? 0.25 : 1) * along * ALIGN * dt));
      const tx = best.cx + hy * LANE, ty = best.cy - hx * LANE;
      const pull = Math.min(1, (turning ? 0.3 : 1) * along * LATERAL * dt);
      postLng += (tx * pull) / mPerLng(player.lat);
      postLat += (ty * pull) / M_LAT;
    }
  }

  const dist = player.speed * dt;
  const hr = player.heading * RAD;
  const candLng = postLng + (Math.sin(hr) * dist) / mPerLng(postLat);
  const candLat = postLat + (Math.cos(hr) * dist) / M_LAT;
  if (!inAnyBuilding(candLng, candLat)) {
    player.lng = candLng;
    player.lat = candLat;
  } else {
    const fLng = prevLng + (Math.sin(hr) * dist) / mPerLng(prevLat);
    const fLat = prevLat + (Math.cos(hr) * dist) / M_LAT;
    if (!inAnyBuilding(fLng, fLat)) {
      player.lng = fLng;
      player.lat = fLat;
    } else {
      player.lng = prevLng;
      player.lat = prevLat;
      player.speed *= -0.1;
    }
  }
  if (inAnyBuilding(player.lng, player.lat)) {
    const b = nearestRoad(130);
    if (b) {
      player.lng += b.cx / mPerLng(player.lat);
      player.lat += b.cy / M_LAT;
      player.speed = 0;
    }
  }

  const movedM = Math.hypot((player.lng - harvestRef.lng) * mPerLng(player.lat), (player.lat - harvestRef.lat) * M_LAT);
  if (now - lastHarvest > 700 || movedM > 50) {
    harvest();
    lastHarvest = now;
  }

  traffic?.update(dt);
  missions?.update(dt);

  map.jumpTo({ center: [player.lng, player.lat], bearing: player.heading, pitch: PITCH, zoom: ZOOM });
  (map.getSource("player") as any)?.setData(playerFeature());
  mphEl.textContent = String(Math.round(Math.abs(player.speed) * 2.23694));
  if (!missions?.active()) checkProximity();
  requestAnimationFrame(loop);
}

// debug hook for verification
(window as any).__cruise = {
  player,
  roads: () => roadSegs.length,
  bldgs: () => bldgs.length,
  stuck: () => inAnyBuilding(player.lng, player.lat),
  traffic: () => traffic?.debug(),
  startMission: (k: any) => missions?.start(k),
  toggleTheme,
};

flashPlace("Welcome to Lower Broadway 🤠");
