// กราฟเส้นหนึ่งชุดข้อมูลต่อหนึ่งกราฟ มีเส้นเล็งตามเมาส์ นิ้ว หรือปุ่มลูกศร
import { h, fmt } from "./ui.js";
const NS = "http://www.w3.org/2000/svg";
const s = (tag, a, t) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };

function ticks(lo, hi, n = 4) {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw);
  const a = Math.floor(lo / st) * st, out = [];
  for (let v = a; ; v += st) { out.push(+v.toFixed(6)); if (v >= hi) break; }
  return out;
}

/** opt: {title, unit, color(css var), min, max, minSpan, height} */
export function lineChart(opt) {
  const H = opt.height || 220, P = { l: 40, r: 16, t: 14, b: 26 };
  const svg = s("svg", { tabindex: "0", role: "img", height: H, width: "100%" });
  const tip = h("div", { class: "tip", hidden: true });
  const el = h("div", { class: "chart" }, svg, tip);
  let data = [], refs = [], range = [0, 1], gap = 1.5e6, W = 0, geo = null, at = -1;

  function draw() {
    W = el.clientWidth;
    if (!W) return;
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const pts = data.filter((d) => d.v != null);
    if (!pts.length) { svg.append(s("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "ax" }, "ยังไม่มีข้อมูลในช่วงนี้")); geo = null; tip.hidden = true; return; }
    let lo = opt.min ?? Math.min(...pts.map((d) => d.v)), hi = opt.max ?? Math.max(...pts.map((d) => d.v));
    if (opt.min == null && hi - lo < (opt.minSpan || 4)) { const m = (hi + lo) / 2; lo = m - (opt.minSpan || 4) / 2; hi = m + (opt.minSpan || 4) / 2; }
    const ys = ticks(lo, hi); lo = ys[0]; hi = ys.at(-1);
    const x = (t) => P.l + ((t - range[0]) / (range[1] - range[0])) * (W - P.l - P.r);
    const y = (v) => H - P.b - ((v - lo) / (hi - lo)) * (H - P.t - P.b);
    for (const v of ys) svg.append(s("path", { d: `M${P.l} ${y(v)}H${W - P.r}`, class: "grid" }), s("text", { x: P.l - 8, y: y(v) + 4, "text-anchor": "end", class: "ax" }, v));
    const span = range[1] - range[0], n = Math.max(2, Math.min(7, Math.floor((W - P.l - P.r) / 86))), days = span > 1.3 * 864e5;
    const step = days ? Math.max(1, Math.ceil(span / 864e5 / n)) * 864e5 : [1, 2, 3, 4, 6, 8, 12].map((k) => k * 36e5).find((k) => span / k <= n) || 12 * 36e5;
    const d0 = new Date(range[0]); d0.setHours(0, 0, 0, 0);
    for (let t = +d0; t <= range[1]; t += step) if (t >= range[0] && x(t) > P.l + 12 && x(t) < W - P.r - 14) svg.append(s("text", { x: x(t), y: H - 6, "text-anchor": "middle", class: "ax" }, days ? fmt.day(t) : fmt.time(t)));
    // ตัดเส้นเมื่อข้อมูลขาดช่วง ไม่ลากเส้นทับช่วงที่อุปกรณ์ออฟไลน์
    let line = "", area = "", seg = [];
    const flush = () => {
      if (!seg.length) return;
      const p = seg.map((d) => `${x(d.t).toFixed(1)} ${y(d.v).toFixed(1)}`).join("L");
      line += seg.length === 1 ? `M${p}h.1` : `M${p}`;
      area += `M${p}L${x(seg.at(-1).t).toFixed(1)} ${y(lo)}L${x(seg[0].t).toFixed(1)} ${y(lo)}Z`;
      seg = [];
    };
    pts.forEach((d, i) => { if (i && d.t - pts[i - 1].t > gap) flush(); seg.push(d); });
    flush();
    svg.append(s("path", { d: area, fill: opt.color, opacity: ".1" }));
    const lines = refs.filter((r) => r.v >= lo && r.v <= hi);
    for (const r of lines) svg.append(s("path", { d: `M${P.l} ${y(r.v)}H${W - P.r}`, class: "ref" }));
    svg.append(s("path", { d: line, fill: "none", stroke: opt.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    for (const r of lines) svg.append(s("text", { x: W - P.r, y: y(r.v) + (r.below ? 15 : -6), "text-anchor": "end", class: "ax halo-t" }, `${r.label} ${r.v}${opt.unit}`));
    const e = pts.at(-1);
    svg.append(s("circle", { cx: x(e.t), cy: y(e.v), r: 4.5, fill: opt.color, class: "ring" }));
    const cross = s("g", { class: "cross", visibility: "hidden" });
    cross.append(s("path", { d: `M0 ${P.t}V${H - P.b}`, class: "hair" }), s("circle", { r: 5, fill: opt.color, class: "ring" }));
    svg.append(cross);
    geo = { x, y, pts, cross };
    if (at >= 0) show(Math.min(at, pts.length - 1));
  }
  function show(i) {
    if (!geo) return;
    at = i;
    const d = geo.pts[i], px = geo.x(d.t), py = geo.y(d.v);
    geo.cross.setAttribute("visibility", "visible");
    geo.cross.children[0].setAttribute("transform", `translate(${px} 0)`);
    geo.cross.children[1].setAttribute("transform", `translate(${px} ${py})`);
    tip.replaceChildren(h("b", {}, `${fmt.num(d.v)}${opt.unit}`), h("span", {}, fmt.full(d.t)));
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, px - tip.offsetWidth / 2)) + "px";
    tip.style.top = Math.max(0, py - tip.offsetHeight - 14) + "px";
  }
  function hide() { at = -1; tip.hidden = true; geo?.cross.setAttribute("visibility", "hidden"); }
  svg.addEventListener("pointermove", (e) => {
    if (!geo) return;
    const mx = e.clientX - svg.getBoundingClientRect().left;
    let a = 0, b = geo.pts.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (geo.x(geo.pts[m].t) < mx) a = m; else b = m; }
    show(Math.abs(geo.x(geo.pts[a].t) - mx) < Math.abs(geo.x(geo.pts[b].t) - mx) ? a : b);
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("blur", hide);
  svg.addEventListener("focus", () => { if (at < 0 && geo && svg.matches(":focus-visible")) show(geo.pts.length - 1); });
  svg.addEventListener("keydown", (e) => {
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!k || !geo) return;
    e.preventDefault();
    show(Math.max(0, Math.min(geo.pts.length - 1, (at < 0 ? geo.pts.length - 1 : at) + k)));
  });
  const ro = new ResizeObserver(() => { if (el.clientWidth !== W) draw(); });
  ro.observe(el);
  return {
    el,
    set(d, r, rf = [], g = 1.5e6) {
      data = d; range = r; refs = rf; gap = g;
      const last = d.filter((p) => p.v != null).at(-1);
      svg.setAttribute("aria-label", `กราฟ${opt.title}${last ? ` ล่าสุด ${fmt.num(last.v)}${opt.unit}` : " ยังไม่มีข้อมูล"} ใช้ปุ่มลูกศรซ้ายขวาเพื่ออ่านค่า`);
      draw();
    },
    destroy: () => ro.disconnect(),
  };
}

/** แปลง ring buffer จากฐานข้อมูลเป็นอาร์เรย์เรียงเวลา */
export function toRows(hist, from) {
  return Object.values(hist || {}).filter((r) => r?.t >= from).sort((a, b) => a.t - b.t);
}
export const series = (rows, k) => rows.map((r) => ({ t: r.t, v: r.v?.[k] ?? null }));

/** กราฟครบทุกช่องที่เป็นตัวเลข: ช่องแรกเต็มความกว้าง ที่เหลือสองคอลัมน์ */
export function chartSet(chs) {
  const list = chs.filter((c) => !c.words).map((c, i) => {
    const pct = c.unit === "%" && !c.hum;
    return [c, lineChart({ title: c.name, unit: c.unit, color: c.color, ...(pct && { min: 0, max: 100 }), ...(c.hum && { minSpan: 10 }), height: i ? 200 : 250 })];
  });
  const fig = ([c, ch], cls) => h("figure", { class: cls }, h("figcaption", {}, `${c.name} (${c.unit})`), ch.el);
  return {
    el: h("div", {}, list.length ? fig(list[0], "wide") : h("p", { class: "muted" }, "ยังไม่มีเซนเซอร์ที่วัดเป็นตัวเลข"), h("div", { class: "two" }, list.slice(1).map((x) => fig(x)))),
    set(rows, range, refsOf = () => []) { for (const [c, ch] of list) ch.set(series(rows, c.id), range, refsOf(c)); },
    destroy() { list.forEach(([, ch]) => ch.destroy()); },
  };
}
