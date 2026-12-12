import type { App } from "./app";
import { AU_KM, DEG } from "./astro/constants";
import { KeplerOrbit } from "./astro/kepler";
import { twist } from "./astro/galactic";
import { InputController } from "./view/input";
import "./skydex.css";

type Report = {
  slug: string;
  name: string;
  team: string;
  description: string;
  date: string;
  model: string;
  kind: string;
  status: string;
  batch: number | null;
};
type Elements = {
  a: number;
  e: number;
  i: number;
  node: number;
  peri: number;
  M0?: number;
  epoch?: number;
  n?: number;
};
type Item = {
  name: string;
  report: number;
  sky: [number, number] | null;
  el: Elements | null;
  obs: string | null;
};
type Entry = Item & {
  id: number;
  orbit: KeplerOrbit | null;
  path: Float64Array | null;
  meta: Report;
  search: string;
  pos: number[];
  featured: boolean;
};
type Dot = { item: Entry; x: number; y: number };
const $ = (id: string) => document.getElementById(id)!;
const escape = (s: unknown) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const clean = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
const gold = "#ffb657";
const fmt = (n: number) => n.toLocaleString("en-US");
const timed = (d: Item) => d.el?.M0 != null;

// Equal-area Hammer map, right ascension increasing to the left.
function hammer(ra: number, dec: number) {
  const l = ((180 - ra) * DEG) / 2,
    b = dec * DEG;
  const k = Math.sqrt(1 + Math.cos(b) * Math.cos(l));
  return [(Math.cos(b) * Math.sin(l)) / k, -Math.sin(b) / (2 * k)];
}

function orbitFor(el: Elements) {
  // Path-only rows never call positionAt. Their shapes don't depend on the time origin.
  const orbit = new KeplerOrbit({
    a: el.a * AU_KM,
    e: el.e,
    i: el.i * DEG,
    node: el.node * DEG,
    argPeri: el.peri * DEG,
    meanAnomaly: (el.M0 ?? 0) * DEG,
    meanMotion: (el.n ?? 0) * DEG,
    epoch: el.epoch ?? 0,
  });
  const path = new Float64Array(720);
  orbit.samplePath(
    el.epoch ?? 0,
    path.length / 2,
    path,
    undefined,
    undefined,
    true,
  );
  return { orbit, path };
}

export async function installSkydex(app: App) {
  const response = await fetch("data/skydex.json");
  if (!response.ok) throw Error("Catalog unavailable");
  const { reports, items, commit } = (await response.json()) as {
    reports: Report[];
    items: Item[];
    commit: string;
  };
  const entries: Entry[] = items.map((item, id) => {
    const meta = reports[item.report];
    return {
      ...item,
      id,
      meta,
      ...(item.el ? orbitFor(item.el) : { orbit: null, path: null }),
      pos: [0, 0, 0],
      featured: [
        "2017-ht119",
        "2022-tw58",
        "gct0098",
        "decam-etno-psdn01",
        "gct0053",
        "tess-ztf-p9c0002",
      ].includes(meta.slug),
      search: clean(
        [
          item.name,
          meta.name,
          meta.slug,
          meta.team,
          meta.description,
          meta.model,
          meta.kind,
          meta.status,
        ].join(" "),
      ),
    };
  });
  const orbits = entries.filter((d) => d.el),
    moving = orbits.filter(timed),
    sky = entries.filter((d) => d.sky);
  const skyPoints = sky.map((d) => hammer(...d.sky!));
  const canvas = $("discoveries") as HTMLCanvasElement,
    ctx = canvas.getContext("2d")!;
  const sheet = $("sheet"),
    detail = $("detail"),
    cam = app.camera;
  let celestial = false,
    selected: Entry | null = null,
    hot: Entry | null = null,
    dots: Dot[] = [],
    boxes: number[][] = [];
  let sx = 0,
    sy = 0,
    scale = 1,
    w = 0,
    h = 0,
    ratio = 1,
    dirty = true;
  let showPaths = false,
    showReference = true,
    view = "home",
    filter = "All",
    query = "";
  let historyList = entries;
  $("total").textContent = fmt(reports.length);
  function reset() {
    hot = null;
    if (celestial) {
      sx = w / 2;
      sy = h / 2;
      scale = Math.min(w * 0.46, h * 0.78);
    } else {
      app.unfollow();
      const zoom = Math.min(w / 131, Math.max(105, h - 213) / 155) / AU_KM;
      cam.setView(
        -cam.originX,
        -cam.originY + Math.min(22, h * 0.025) / zoom,
        zoom,
      );
    }
    dirty = true;
  }
  function mode(isSky: boolean) {
    celestial = isSky;
    document.body.classList.toggle("sky-mode", isSky);
    $("sky").setAttribute("aria-pressed", String(isSky));
    $("orbits").setAttribute("aria-pressed", String(!isSky));
    $("legend").textContent = isSky
      ? fmt(sky.length) + " sky positions"
      : moving.length + " timed orbits";
    app.select(null);
    reset();
  }
  function path(d: Entry, alpha: number, line: number) {
    const p = d.path!;
    ctx.strokeStyle = gold;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = line;
    ctx.beginPath();
    for (let j = 0; j < p.length; j += 2)
      ctx.lineTo(cam.worldToScreenX(p[j]), cam.worldToScreenY(p[j + 1]));
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function grid() {
    ctx.strokeStyle = "#24272c";
    ctx.lineWidth = 1;
    function trace(at: (n: number) => number[]) {
      ctx.beginPath();
      for (let j = 0; j <= 180; j++) {
        const [x, y] = at(j);
        ctx.lineTo(sx + scale * x, sy + scale * y);
      }
      ctx.stroke();
    }
    for (let i = 0; i <= 360; i += 30) trace((j) => hammer(i, j - 90));
    for (let i = -75; i <= 75; i += 15) trace((j) => hammer(j * 2, i));
    ctx.fillStyle = "#85868c";
    ctx.font = "11px 'Space Mono',monospace";
    for (let i = 0; i <= 300; i += 60) {
      const [x] = hammer(i, 0);
      ctx.fillText(i / 15 + "h", sx + scale * x + 3, sy - 4);
    }
  }
  function collision(x: number, y: number, width: number, height: number) {
    return (
      x < 5 ||
      x + width > w - 5 ||
      y < 64 ||
      y + height > h - (celestial ? 40 : 125) ||
      boxes.some(
        ([a, b, c, d]) => a < x + width && b < y + height && c > x && d > y,
      )
    );
  }
  function label({ item, x, y }: Dot, force: boolean) {
    const name =
      item.name.length > 29 ? item.name.slice(0, 28) + "…" : item.name;
    ctx.font = (force ? "bold 13" : "12") + "px 'Space Mono',monospace";
    const width = ctx.measureText(name).width;
    for (const [left, top] of [
      [x + 11, y - 10],
      [x - width - 11, y - 10],
      [x - width / 2, y - 30],
      [x - width / 2, y + 10],
    ]) {
      if (collision(left, top, width, 20)) continue;
      if (
        !celestial &&
        dots.some(
          (d) =>
            d.x > left - 5 &&
            d.x < left + width + 5 &&
            d.y > top - 4 &&
            d.y < top + 24,
        )
      )
        continue;
      ctx.strokeStyle = "#000";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeText(name, left, top + 14);
      ctx.fillStyle = force ? "#fff2da" : "#ffc57d";
      ctx.fillText(name, left, top + 14);
      boxes.push([left - 3, top, left + width + 3, top + 20, item.id]);
      return true;
    }
    return false;
  }
  function render() {
    if (w !== cam.width || h !== cam.height || ratio !== cam.pixelRatio) {
      w = cam.width;
      h = cam.height;
      ratio = cam.pixelRatio;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      reset();
    }
    if (celestial && !dirty) return;
    dirty = false;
    ctx.clearRect(0, 0, w, h);
    dots = [];
    boxes = [];
    if (celestial) {
      grid();
      sky.forEach((item, i) => {
        const [u, v] = skyPoints[i],
          x = sx + u * scale,
          y = sy + v * scale;
        if (x >= 0 && x <= w && y >= 0 && y <= h) dots.push({ item, x, y });
      });
    } else {
      const px = cam.zoom * AU_KM;
      if (px < 0.025) return;
      if (px < 2500) {
        for (const d of orbits) {
          if (d === selected || d === hot) continue;
          if (d.featured) path(d, 0.45, 1.25);
          else if (showPaths) path(d, 0.035, 0.7);
        }
      }
      const active = hot || selected;
      if (active?.path) path(active, 0.9, 1.7);
      for (const item of moving) {
        item.orbit!.positionAt(app.clock.julianDate, item.pos);
        twist(item.pos);
        const x = cam.worldToScreenX(item.pos[0]),
          y = cam.worldToScreenY(item.pos[1]);
        if (x >= 0 && x <= w && y >= 0 && y <= h) dots.push({ item, x, y });
      }
    }
    const emphasis = (item: Entry) =>
      item === hot
        ? 4
        : item === selected
          ? 3
          : item.meta.slug === "2017-ht119"
            ? 2.5
            : item.featured
              ? 2
              : item.meta.batch
                ? 0
                : 1;
    dots.sort((a, b) => emphasis(a.item) - emphasis(b.item));
    for (const { item, x, y } of dots) {
      const active = item === selected || item === hot;
      const r = active
        ? 5
        : celestial
          ? item.meta.batch
            ? 1.65
            : 2.7
          : item.featured
            ? 4.8
            : 3.1;
      ctx.fillStyle = active ? "#fff1ce" : gold;
      ctx.globalAlpha = active || item.featured ? 1 : celestial ? 0.67 : 0.91;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (active || item.featured) {
        ctx.strokeStyle = active ? "#ffcf89" : "#ffb65780";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, active ? 11 : 8, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
    const limit = celestial
      ? scale > 2 * w
        ? 18
        : 4
      : cam.zoom * AU_KM > 16
        ? 26
        : w < 600
          ? 5
          : 12;
    for (let i = dots.length - 1; i >= 0 && boxes.length < limit; i--) {
      const d = dots[i];
      if (
        !celestial &&
        d.item !== hot &&
        d.item !== selected &&
        Math.hypot(d.x - cam.worldToScreenX(0), d.y - cam.worldToScreenY(0)) <
          70
      )
        continue;
      label(d, d.item === hot || d.item === selected);
    }
  }
  function hit(x: number, y: number) {
    let result: Entry | null = null,
      best = 12;
    for (const dot of dots) {
      const distance = Math.hypot(x - dot.x, y - dot.y);
      if (distance <= best) {
        result = dot.item;
        best = distance;
      }
    }
    if (result) return result;
    const box = boxes.find(
      ([l, t, r, b]) => x >= l && y >= t && x <= r && y <= b,
    );
    if (box) return entries[box[4]];
    // When all tracks are visible, paths without a published epoch are selectable too.
    if (
      !celestial &&
      showPaths &&
      cam.zoom * AU_KM >= 0.025 &&
      cam.zoom * AU_KM < 2500
    ) {
      const u = cam.screenToWorldX(x),
        v = cam.screenToWorldY(y);
      let limit = (3 / cam.zoom) ** 2;
      for (const d of orbits) {
        const p = d.path!;
        let a = p[p.length - 2],
          b = p[p.length - 1];
        for (let j = 0; j < p.length; j += 2) {
          const dx = p[j] - a,
            dy = p[j + 1] - b;
          const t = Math.max(
            0,
            Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy)),
          );
          const dist = (a + t * dx - u) ** 2 + (b + t * dy - v) ** 2;
          if (dist < limit) {
            limit = dist;
            result = d;
          }
          a = p[j];
          b = p[j + 1];
        }
      }
    }
    return result;
  }
  function hover(x: number, y: number) {
    const d = hit(x, y);
    if (d !== hot) {
      hot = d;
      dirty = true;
    }
    return !!d;
  }
  function openSheet(kind: string, html: string) {
    app.select(null);
    view = kind;
    sheet.className = kind;
    sheet.hidden = false;
    detail.innerHTML = html;
    sheet.scrollTop = 0;
  }
  function close() {
    sheet.hidden = true;
    view = "home";
    selected = null;
    hot = null;
    dirty = true;
    if (location.hash.startsWith("#finding="))
      history.replaceState(null, "", location.pathname);
  }
  function focus(d: Entry) {
    const centerX = w > 730 ? (w - 354) / 2 : w / 2,
      centerY = w > 730 ? h * 0.47 : h * 0.26;
    if (celestial && d.sky) {
      const [x, y] = hammer(...d.sky);
      scale = Math.max(2 * w, scale);
      sx = centerX - x * scale;
      sy = centerY - y * scale;
    } else if (d.el) {
      app.unfollow();
      let x = 0,
        y = 0,
        z = cam.zoom;
      if (timed(d)) {
        d.orbit!.positionAt(app.clock.julianDate, d.pos);
        twist(d.pos);
        [x, y] = d.pos;
        z = Math.min(w, h) / Math.max(3 * AU_KM, Math.hypot(x, y) * 1.45);
      } else {
        z = (Math.min(w, h) * 0.32) / (d.el.a * AU_KM * (1 + d.el.e));
      }
      cam.setView(
        x - cam.originX + (w / 2 - centerX) / z,
        y - cam.originY + (h / 2 - centerY) / z,
        z,
      );
    }
    dirty = true;
  }
  function select(d: Entry, locate = false) {
    hot = null;
    selected = d;
    dirty = true;
    if (celestial && !d.sky && d.el) mode(false);
    else if (!celestial && !d.el && d.sky) mode(true);
    if (locate) focus(d);
    const m = d.meta;
    const field = (title: string, v: unknown) =>
      v ? "<dt>" + title + "</dt><dd>" + escape(v) + "</dd>" : "";
    let extra = "";
    if (d.el)
      extra =
        field(
          "Orbit",
          d.el.a.toFixed(2) +
            " AU · e " +
            d.el.e.toFixed(3) +
            " · i " +
            d.el.i.toFixed(2) +
            "°",
        ) +
        (timed(d)
          ? field(
              "Orbital period",
              fmt(Math.round((360 / d.el.n! / 365.25) * 10) / 10) + " years",
            )
          : "<p>Orbit shape only. The catalog omits the timing needed for a current position.</p>");
    if (d.sky)
      extra += field(
        d.obs ? "Observed " + d.obs.slice(0, 10) : "Reported sky position",
        "RA " + d.sky[0].toFixed(5) + "° · Dec " + d.sky[1].toFixed(5) + "°",
      );
    if (!d.el && !d.sky)
      extra = "<p>This report has no usable map position in the index.</p>";
    const noView = !d.el && !d.sky;
    openSheet(
      "finding",
      '<button class="back" id="back">‹ All findings</button><h2>' +
        escape(d.name) +
        "</h2><small>" +
        escape(
          [m.kind.replaceAll("-", " "), m.status].filter(Boolean).join(" · "),
        ) +
        "</small><p>" +
        escape(m.description) +
        "</p><dl>" +
        field("Discoverer / team", m.team) +
        field("AI tools mentioned", m.model || "Not specified in report") +
        field("Discovery date", m.date) +
        field("Report", d.name !== m.name ? m.name : null) +
        extra +
        '</dl><div class="actions"><a href="https://skydex.org/' +
        encodeURIComponent(m.slug) +
        '" target="_blank" rel="noopener">Open Skydex ↗</a>' +
        (noView ? "" : '<button id="focus">Center</button>') +
        "</div>" +
        (d.sky && d.el
          ? '<button id="other">Show ' +
            (celestial ? "orbit" : "sky position") +
            " →</button>"
          : "") +
        '<div class="actions pager"><button id="prev">← Previous</button><button id="next">Next →</button></div>',
    );
    $("back").onclick = browse;
    if (!noView) $("focus").onclick = () => focus(d);
    if (d.sky && d.el)
      $("other").onclick = () => {
        mode(!celestial);
        select(d, true);
      };
    function move(delta: number) {
      const i = historyList.indexOf(d);
      if (i === -1) historyList = entries;
      select(
        historyList[
          (historyList.indexOf(d) + delta + historyList.length) %
            historyList.length
        ],
        true,
      );
    }
    $("prev").onclick = () => move(-1);
    $("next").onclick = () => move(1);
    history.replaceState(
      null,
      "",
      "#finding=" +
        encodeURIComponent(m.slug) +
        "/" +
        encodeURIComponent(d.name),
    );
  }
  function browse() {
    close();
    openSheet(
      "browse",
      '<h2>Findings</h2><input id="search" autocomplete="off" type="search" placeholder="Object, discoverer or AI tool" aria-label="Search findings"><div id="filters"></div><small id="matches"></small><div id="rows"></div>',
    );
    const input = $("search") as HTMLInputElement;
    input.value = query;
    const choices = ["All", "Orbits", "Sky", "Unplaced"];
    function list() {
      const q = clean(query);
      const found = entries.filter(
        (d) =>
          d.search.includes(q) &&
          (filter === "Orbits"
            ? d.el
            : filter === "Sky"
              ? d.sky
              : filter === "Unplaced"
                ? !d.el && !d.sky
                : true),
      );
      const groups = new Map<number, Entry[]>();
      for (const d of found) {
        if (!groups.has(d.report)) groups.set(d.report, []);
        groups.get(d.report)!.push(d);
      }
      historyList = found;
      $("filters").innerHTML = choices
        .map(
          (k) =>
            '<button aria-pressed="' + (filter === k) + '">' + k + "</button>",
        )
        .join("");
      $("filters")
        .querySelectorAll("button")
        .forEach(
          (b, i) =>
            (b.onclick = () => {
              filter = choices[i];
              list();
            }),
        );
      $("matches").textContent =
        fmt(groups.size) + " reports · " + fmt(found.length) + " entries";
      let html = "";
      for (const group of groups.values()) {
        const m = group[0].meta;
        if (group.length > 1)
          html +=
            "<details><summary>" +
            escape(m.name) +
            " <b>" +
            group.length +
            "</b><small>" +
            escape(m.team) +
            "</small></summary>";
        for (const d of group) {
          const type = timed(d)
            ? "Orbit"
            : d.el
              ? "Path"
              : d.sky
                ? "Sky"
                : "Report";
          html +=
            '<button data-id="' +
            d.id +
            '"><span>' +
            escape(d.name) +
            "<small>" +
            escape(m.team) +
            "</small></span><b>" +
            type +
            "</b></button>";
        }
        if (group.length > 1) html += "</details>";
      }
      $("rows").innerHTML =
        html || "<p>No matches. Try a different filter or name.</p>";
    }
    $("rows").onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-id]");
      if (b) select(entries[Number(b.dataset.id)], true);
    };
    input.oninput = () => {
      query = input.value;
      list();
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && historyList.length) select(historyList[0], true);
    };
    list();
    input.focus();
  }
  function about() {
    close();
    openSheet(
      "about",
      "<h2>Skydex × Sol</h2><p>Amber marks community findings. Gray shows the original Sol catalog. Drag to pan and scroll or pinch to zoom. Select a dot, or search with /.</p>" +
        "<p>" +
        fmt(reports.length) +
        " Skydex reports include " +
        moving.length +
        " timed orbits and " +
        (orbits.length - moving.length) +
        " path-only entries. Select a path by name in Findings. These two-body estimates become less reliable away from the observation dates.</p>" +
        '<button id="paths"></button><button id="reference"></button>' +
        "<p>Sky shows " +
        fmt(sky.length) +
        " reported positions in an equal-area projection. A point can represent a field or a batch. The index also includes studies without coordinates, candidates, and follow-up work. AI credits reflect names mentioned in reports.</p>" +
        '<p><a href="https://github.com/louislva/sol" target="_blank" rel="noopener">Sol by Louis Arge ↗</a><br><a href="https://github.com/macrogrants/skydex/tree/' +
        commit +
        '/findings" target="_blank" rel="noopener">Skydex snapshot ↗</a></p>',
    );
    function sync() {
      $("paths").textContent =
        (showPaths ? "Hide" : "Show") + " all orbital paths";
      $("reference").textContent =
        (showReference ? "Hide" : "Show") + " Sol reference layer";
      document.body.classList.toggle("no-reference", !showReference);
    }
    $("paths").onclick = () => {
      showPaths = !showPaths;
      sync();
    };
    $("reference").onclick = () => {
      showReference = !showReference;
      sync();
    };
    sync();
  }
  function click(x: number, y: number) {
    const d = hit(x, y);
    if (d) {
      historyList = celestial ? sky : showPaths ? orbits : moving;
      select(d, w <= 730 || x > w - 370);
      return true;
    }
    const wasOpen = !sheet.hidden;
    close();
    return wasOpen || !showReference;
  }
  function zoom(factor: number, x = w / 2, y = h / 2) {
    if (celestial) {
      const next = Math.max(
        Math.min(w, h) * 0.2,
        Math.min(2e8, scale * factor),
      );
      sx = x + ((sx - x) * next) / scale;
      sy = y + ((sy - y) * next) / scale;
      scale = next;
      dirty = true;
    } else cam.zoomAt(factor, x, y);
  }
  function pan(x: number, y: number) {
    sx += x;
    sy += y;
    dirty = true;
  }
  new InputController(canvas, {
    click,
    hover: (p) => {
      canvas.style.cursor = p && hover(p.x, p.y) ? "pointer" : "grab";
      if (!p) {
        hot = null;
        dirty = true;
      }
    },
    doubleClick: (x, y) => zoom(2, x, y),
    zoom,
    pan,
    pinch: (f, a, b) => {
      pan(b.x - a.x, b.y - a.y);
      zoom(f, b.x, b.y);
    },
  });
  app.discoveryClick = click;
  app.discoveryHit = hover;
  app.discoveryDraw = render;
  $("canvas").addEventListener("pointerleave", () => {
    hot = null;
  });
  $("home").onclick = $("reset").onclick = () => {
    app.select(null);
    close();
    reset();
  };
  $("more").onclick = () => zoom(1.8);
  $("less").onclick = () => zoom(1 / 1.8);
  $("dismiss").onclick = close;
  $("browse").onclick = () => (view === "browse" ? close() : browse());
  $("sky").onclick = () => {
    close();
    mode(true);
  };
  $("orbits").onclick = () => {
    close();
    mode(false);
  };
  $("help").onclick = () => (view === "about" ? close() : about());
  $("missions-button").addEventListener("click", close);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !sheet.hidden) {
        close();
        e.stopImmediatePropagation();
        return;
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.key === "/") {
        e.preventDefault();
        browse();
      }
      if (e.key === "0") $("reset").click();
      if (e.key === "+" || e.key === "=") zoom(1.8);
      if (e.key === "-") zoom(1 / 1.8);
      if (celestial && ["ArrowLeft", "ArrowRight", " "].includes(e.key))
        e.stopImmediatePropagation();
    },
    true,
  );
  app.setSpeed("realtime");
  render();
  mode(false);
  const route = new URLSearchParams(location.hash.slice(1)).get("finding");
  const match = entries.find((d) => d.meta.slug + "/" + d.name === route);
  if (match) select(match, true);
}
