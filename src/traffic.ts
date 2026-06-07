import { type Ctx, type Seg, M_LAT, mPerLng, DEG, distM } from "./core";

/* Ambient traffic: AI cars walk the real road segments near the player (no
 * global graph — they hop to a connecting segment at each end), rendered as
 * flat, map-aligned car sprites. Traffic lights cycle at detected intersections
 * and the AI cars stop on red. */

type AICar = {
  from: [number, number];
  to: [number, number];
  t: number; // 0..1 along the current segment
  len: number; // segment length (m)
  base: number; // cruise speed (m/s)
  icon: string;
};
type Light = { lng: number; lat: number; off: number };

const TARGET = 20; // cars to keep alive near the player
const LANE = 3.0; // m to the right of centerline
const CAR_COLORS = ["#3a6fd8", "#e9e9ef", "#c7ccd6", "#f2c14e", "#2bb673", "#d24b4b"];
const CYCLE = 17; // s: 7 green, 2 yellow, 8 red

const near = (p: [number, number], q: [number, number]) => distM(p[0], p[1], q[0], q[1]) < 5;

function makeCarIcon(color: string): any {
  const w = 26, h = 44;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const c = cv.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  // body
  c.fillStyle = color;
  c.strokeStyle = "rgba(0,0,0,0.35)";
  c.lineWidth = 1.5;
  roundRect(c, 3, 3, 20, 38, 7);
  c.fill();
  c.stroke();
  // windows
  c.fillStyle = "rgba(20,22,30,0.85)";
  roundRect(c, 6, 9, 14, 9, 3);
  c.fill();
  roundRect(c, 6, 27, 14, 8, 3);
  c.fill();
  // headlights
  c.fillStyle = "#fff6cf";
  c.beginPath();
  c.arc(7, 5, 1.4, 0, 7);
  c.arc(19, 5, 1.4, 0, 7);
  c.fill();
  return c.getImageData(0, 0, w, h);
}
function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export function createTraffic(ctx: Ctx) {
  const map = ctx.map;
  let theme: "day" | "night" = "day";
  let clock = 0;
  let lightTimer = 0;
  const cars: AICar[] = [];
  let lights: Light[] = [];

  // icons
  CAR_COLORS.forEach((col, i) => {
    const id = "car-" + i;
    if (!map.hasImage(id)) map.addImage(id, makeCarIcon(col), { pixelRatio: 2 });
  });

  map.addSource("traffic-cars", { type: "geojson", data: empty() });
  map.addSource("signals", { type: "geojson", data: empty() });

  map.addLayer({
    id: "signal-glow",
    type: "circle",
    source: "signals",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 4, 17, 11],
      "circle-color": ["get", "color"],
      "circle-blur": 1,
      "circle-opacity": 0,
    },
  });
  map.addLayer({
    id: "signal-dots",
    type: "circle",
    source: "signals",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 2.5, 17, 5.5],
      "circle-color": ["get", "color"],
      "circle-stroke-color": "rgba(0,0,0,0.5)",
      "circle-stroke-width": 1,
    },
  });
  map.addLayer({
    id: "traffic-cars",
    type: "symbol",
    source: "traffic-cars",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.42, 17, 0.72],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map",
      "icon-pitch-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });

  function empty() {
    return { type: "FeatureCollection", features: [] } as any;
  }

  // pick a connecting segment at `node`, preferring to keep going straight.
  function continueFrom(node: [number, number], cameFrom: [number, number]): AICar | null {
    const segs = ctx.roadSegs();
    const want = [
      (node[0] - cameFrom[0]) * mPerLng(node[1]),
      (node[1] - cameFrom[1]) * M_LAT,
    ];
    const wl = Math.hypot(want[0], want[1]) || 1;
    const opts: { to: [number, number]; dot: number }[] = [];
    for (const s of segs) {
      let other: [number, number] | null = null;
      if (near(s.a, node)) other = s.b;
      else if (near(s.b, node)) other = s.a;
      if (!other || near(other, cameFrom)) continue;
      const vx = (other[0] - node[0]) * mPerLng(node[1]);
      const vy = (other[1] - node[1]) * M_LAT;
      const vl = Math.hypot(vx, vy) || 1;
      opts.push({ to: other, dot: (want[0] * vx + want[1] * vy) / (wl * vl) });
    }
    if (!opts.length) return null;
    opts.sort((a, b) => b.dot - a.dot);
    const pick = opts[Math.min(opts.length - 1, Math.random() < 0.78 ? 0 : 1)];
    return mkCar(node, pick.to);
  }

  function mkCar(from: [number, number], to: [number, number]): AICar {
    return {
      from,
      to,
      t: 0,
      len: Math.max(1, distM(from[0], from[1], to[0], to[1])),
      base: 6 + Math.random() * 7,
      icon: "car-" + ((Math.random() * CAR_COLORS.length) | 0),
    };
  }

  function spawn() {
    const segs = ctx.roadSegs();
    if (!segs.length) return;
    for (let tries = 0; tries < 12; tries++) {
      const s = segs[(Math.random() * segs.length) | 0];
      const mid: [number, number] = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      const d = distM(ctx.player.lng, ctx.player.lat, mid[0], mid[1]);
      if (d < 45 || d > 200) continue;
      const fwd = Math.random() < 0.5;
      const car = mkCar(fwd ? s.a : s.b, fwd ? s.b : s.a);
      car.t = Math.random();
      cars.push(car);
      return;
    }
  }

  function redAhead(node: [number, number]): boolean {
    for (const li of lights) {
      if (distM(node[0], node[1], li.lng, li.lat) < 11) {
        const phase = (clock + li.off) % CYCLE;
        if (phase >= 9) return true; // red window
      }
    }
    return false;
  }

  function rebuildLights() {
    const segs = ctx.roadSegs();
    const deg = new Map<string, { lng: number; lat: number; n: number }>();
    const key = (p: [number, number]) => p[0].toFixed(5) + "," + p[1].toFixed(5);
    for (const s of segs) {
      for (const p of [s.a, s.b]) {
        const k = key(p);
        const e = deg.get(k) || { lng: p[0], lat: p[1], n: 0 };
        e.n++;
        deg.set(k, e);
      }
    }
    const cand = [...deg.values()].filter((e) => e.n >= 3);
    cand.sort(
      (a, b) =>
        distM(ctx.player.lng, ctx.player.lat, a.lng, a.lat) -
        distM(ctx.player.lng, ctx.player.lat, b.lng, b.lat),
    );
    lights = cand.slice(0, 16).map((e) => ({
      lng: e.lng,
      lat: e.lat,
      off: (Math.abs(Math.round(e.lng * 1e4) + Math.round(e.lat * 1e4)) % CYCLE),
    }));
  }

  function setTheme(m: "day" | "night") {
    theme = m;
    try {
      map.setPaintProperty("signal-glow", "circle-opacity", m === "night" ? 0.55 : 0);
    } catch {
      /* ignore */
    }
  }

  function update(dt: number) {
    clock += dt;
    lightTimer += dt;
    if (lightTimer > 1.2) {
      rebuildLights();
      lightTimer = 0;
    }

    // keep the pool full
    let guard = 0;
    while (cars.length < TARGET && guard++ < 6) spawn();

    const carFeatures: any[] = [];
    for (let i = cars.length - 1; i >= 0; i--) {
      const car = cars[i];
      // stop on red just before the node
      const remaining = car.len * (1 - car.t);
      const stopping = remaining < 16 && redAhead(car.to);
      const spd = stopping ? 0 : car.base;
      car.t += (spd * dt) / car.len;

      if (car.t >= 1) {
        const next = continueFrom(car.to, car.from);
        if (next) {
          cars[i] = Object.assign(next, { icon: car.icon, base: car.base });
        } else {
          cars.splice(i, 1);
          continue;
        }
      }

      const c = cars[i];
      const lng = c.from[0] + (c.to[0] - c.from[0]) * c.t;
      const lat = c.from[1] + (c.to[1] - c.from[1]) * c.t;
      // despawn if it wandered too far
      if (distM(ctx.player.lng, ctx.player.lat, lng, lat) > 240) {
        cars.splice(i, 1);
        continue;
      }
      // lane offset + bearing
      const mlng = mPerLng(lat);
      const vx = (c.to[0] - c.from[0]) * mlng;
      const vy = (c.to[1] - c.from[1]) * M_LAT;
      const vl = Math.hypot(vx, vy) || 1;
      const ux = vx / vl;
      const uy = vy / vl;
      const bearing = (Math.atan2(ux, uy) * DEG + 360) % 360;
      carFeatures.push({
        type: "Feature",
        properties: { bearing, icon: c.icon },
        geometry: { type: "Point", coordinates: [lng + (uy * LANE) / mlng, lat + (-ux * LANE) / M_LAT] },
      });
    }

    map.getSource("traffic-cars")?.setData({ type: "FeatureCollection", features: carFeatures });

    const sigFeatures = lights.map((li) => {
      const phase = (clock + li.off) % CYCLE;
      const color = phase < 7 ? "#26d07c" : phase < 9 ? "#ffd23f" : "#ff3b3b";
      return { type: "Feature", properties: { color }, geometry: { type: "Point", coordinates: [li.lng, li.lat] } };
    });
    map.getSource("signals")?.setData({ type: "FeatureCollection", features: sigFeatures });
  }

  return { update, setTheme, debug: () => ({ cars: cars.length, lights: lights.length }) };
}
