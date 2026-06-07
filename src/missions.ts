import { type Ctx, type Landmark, distM, bearingTo, angleDiff } from "./core";

/* Three mission types over the real landmark set:
 *  - delivery:  drive to a pickup, then a dropoff
 *  - timetrial: hit 4 checkpoints in order against the clock
 *  - scavenger: visit 5 landmarks in any order
 * A nav arrow + map markers point the way; best times persist in localStorage. */

const ARRIVE = 40; // m

type Kind = "delivery" | "timetrial" | "scavenger";
type Mission =
  | { kind: "delivery"; stage: 0 | 1; pickup: Landmark; dropoff: Landmark; t: number }
  | { kind: "timetrial"; pts: Landmark[]; i: number; t: number }
  | { kind: "scavenger"; pts: Landmark[]; done: boolean[]; t: number };

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

export function createMissions(ctx: Ctx) {
  const map = ctx.map;
  const L = ctx.landmarks;
  let m: Mission | null = null;

  const panel = document.getElementById("mission-panel")!;
  const titleEl = document.getElementById("mission-title")!;
  const objEl = document.getElementById("mission-objective")!;
  const metaEl = document.getElementById("mission-meta")!;
  const arrow = document.getElementById("nav-arrow")!;

  map.addSource("mission-pts", { type: "geojson", data: fc([]) });
  map.addLayer({
    id: "mission-ring",
    type: "circle",
    source: "mission-pts",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 8, 17, 26],
      "circle-color": ["get", "color"],
      "circle-opacity": 0.22,
    },
  });
  map.addLayer({
    id: "mission-core",
    type: "circle",
    source: "mission-pts",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 17, 9],
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: "mission-label",
    type: "symbol",
    source: "mission-pts",
    layout: {
      "text-field": ["get", "label"],
      "text-size": 12,
      "text-font": ["Noto Sans Bold"],
      "text-offset": [0, -1.4],
      "text-anchor": "bottom",
    },
    paint: { "text-color": "#ffd84d", "text-halo-color": "#000", "text-halo-width": 2 },
  });

  function fc(features: any[]) {
    return { type: "FeatureCollection", features } as any;
  }
  function pt(l: Landmark, color: string, label: string) {
    return { type: "Feature", properties: { color, label }, geometry: { type: "Point", coordinates: [l.lng, l.lat] } };
  }

  // pick n distinct landmarks, preferring spots far from `near`
  function pick(n: number, near?: { lng: number; lat: number }, minD = 150) {
    const pool = [...L];
    if (near) pool.sort((a, b) => distM(near.lng, near.lat, b.lng, b.lat) - distM(near.lng, near.lat, a.lng, a.lat));
    const far = near ? pool.filter((l) => distM(near.lng, near.lat, l.lng, l.lat) > minD) : pool;
    const src = far.length >= n ? far : pool;
    const out: Landmark[] = [];
    const used = new Set<number>();
    while (out.length < n && used.size < src.length) {
      const i = (Math.random() * src.length) | 0;
      if (used.has(i)) continue;
      used.add(i);
      out.push(src[i]);
    }
    return out;
  }

  function target(): Landmark | null {
    if (!m) return null;
    if (m.kind === "delivery") return m.stage === 0 ? m.pickup : m.dropoff;
    if (m.kind === "timetrial") return m.pts[m.i] ?? null;
    // scavenger: nearest unvisited
    let best: Landmark | null = null;
    let bd = Infinity;
    m.pts.forEach((l, i) => {
      if (m!.kind === "scavenger" && m.done[i]) return;
      const d = distM(ctx.player.lng, ctx.player.lat, l.lng, l.lat);
      if (d < bd) {
        bd = d;
        best = l;
      }
    });
    return best;
  }

  function refreshMarkers() {
    if (!m) {
      map.getSource("mission-pts")?.setData(fc([]));
      return;
    }
    const feats: any[] = [];
    if (m.kind === "delivery") {
      feats.push(pt(m.pickup, m.stage === 0 ? "#ffd84d" : "#3a6fd8", m.stage === 0 ? "Pickup" : "✓"));
      feats.push(pt(m.dropoff, m.stage === 1 ? "#ffd84d" : "#888", "Dropoff"));
    } else if (m.kind === "timetrial") {
      m.pts.forEach((l, i) => feats.push(pt(l, i === m!.i ? "#ffd84d" : i < (m as any).i ? "#2bb673" : "#888", `${i + 1}`)));
    } else {
      m.pts.forEach((l, i) => feats.push(pt(l, m!.kind === "scavenger" && m.done[i] ? "#2bb673" : "#ffd84d", m!.kind === "scavenger" && m.done[i] ? "✓" : l.short)));
    }
    map.getSource("mission-pts")?.setData(fc(feats));
  }

  function start(kind: Kind) {
    const here = { lng: ctx.player.lng, lat: ctx.player.lat };
    if (kind === "delivery") {
      const [pickup] = pick(1, here, 200);
      const [dropoff] = pick(1, pickup, 400);
      m = { kind, stage: 0, pickup, dropoff, t: 0 };
      ctx.flashPlace(`🚕 Delivery: pick up at ${pickup.short}`);
    } else if (kind === "timetrial") {
      m = { kind, pts: pick(4, here, 180), i: 0, t: 0 };
      ctx.flashPlace("⏱️ Time Trial — hit all 4 checkpoints!");
    } else {
      const pts = pick(5, here, 120);
      m = { kind, pts, done: pts.map(() => false), t: 0 };
      ctx.flashPlace("🔎 Scavenger Hunt — find all 5!");
    }
    refreshMarkers();
    panel.classList.add("show");
  }

  function best(kind: Kind) {
    return Number(localStorage.getItem("cruise-best-" + kind) || 0);
  }
  function complete() {
    if (!m) return;
    const time = m.t;
    const prev = best(m.kind);
    const isBest = !prev || time < prev;
    if (isBest) localStorage.setItem("cruise-best-" + m.kind, String(time));
    ctx.flashPlace(`✓ Complete in ${fmt(time)}${isBest ? " — new best!" : ""}`);
    m = null;
    refreshMarkers();
    panel.classList.remove("show");
    arrow.classList.remove("show");
  }
  function abort() {
    m = null;
    refreshMarkers();
    panel.classList.remove("show");
    arrow.classList.remove("show");
  }

  function update(dt: number) {
    if (!m) return;
    m.t += dt;
    const tgt = target();
    if (!tgt) {
      complete();
      return;
    }
    const d = distM(ctx.player.lng, ctx.player.lat, tgt.lng, tgt.lat);

    if (d < ARRIVE) {
      if (m.kind === "delivery") {
        if (m.stage === 0) {
          m.stage = 1;
          ctx.flashPlace(`📦 Got it — deliver to ${m.dropoff.short}`);
          refreshMarkers();
        } else complete();
      } else if (m.kind === "timetrial") {
        m.i++;
        if (m.i >= m.pts.length) complete();
        else {
          ctx.flashPlace(`✓ Checkpoint ${m.i}/${m.pts.length}`);
          refreshMarkers();
        }
      } else {
        const idx = m.pts.indexOf(tgt);
        if (idx >= 0 && !m.done[idx]) {
          m.done[idx] = true;
          const left = m.done.filter((x) => !x).length;
          ctx.flashPlace(left ? `🔎 Found ${tgt.short} — ${left} to go` : `🔎 Found ${tgt.short}`);
          refreshMarkers();
          if (!left) complete();
        }
      }
      if (!m) return;
    }

    // panel + arrow
    const t2 = target();
    if (!t2) return;
    const dist = distM(ctx.player.lng, ctx.player.lat, t2.lng, t2.lat);
    titleEl.textContent =
      m.kind === "delivery" ? "🚕 Delivery" : m.kind === "timetrial" ? "⏱️ Time Trial" : "🔎 Scavenger Hunt";
    objEl.textContent =
      m.kind === "delivery"
        ? (m.stage === 0 ? `Pick up at ${t2.name}` : `Deliver to ${t2.name}`)
        : m.kind === "timetrial"
          ? `Checkpoint ${m.i + 1}/${m.pts.length}: ${t2.name}`
          : `Find: ${t2.name}  (${m.done.filter((x) => x).length}/${m.pts.length})`;
    metaEl.textContent = `${fmt(m.t)}   •   ${dist < 1000 ? Math.round(dist) + " m" : (dist / 1000).toFixed(1) + " km"}`;

    const brg = bearingTo(ctx.player.lng, ctx.player.lat, t2.lng, t2.lat);
    arrow.style.transform = `rotate(${angleDiff(ctx.player.heading, brg)}deg)`;
    arrow.classList.add("show");
  }

  // wire the buttons
  document.getElementById("m-delivery")?.addEventListener("click", () => start("delivery"));
  document.getElementById("m-timetrial")?.addEventListener("click", () => start("timetrial"));
  document.getElementById("m-scavenger")?.addEventListener("click", () => start("scavenger"));
  document.getElementById("mission-end")?.addEventListener("click", abort);

  return { update, start, abort, active: () => !!m };
}
