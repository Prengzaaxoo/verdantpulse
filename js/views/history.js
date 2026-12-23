import { h, keep, icon, fmt } from "../ui.js";
import { S, SRC, END, device, now } from "../store.js";
import { lineChart, toRows, series } from "../charts.js";
import { emptyGarden, devicePicker } from "./devices.js";

const RANGES = [[1, "24 ชั่วโมง"], [3, "3 วัน"], [7, "7 วัน"]];

export function history() {
  let days = 7, hist = null, ev = null, watched = null, offs = [], drawn = "";
  const charts = [
    ["soil", "ความชื้นดิน (%)", lineChart({ title: "ความชื้นดิน", unit: "%", color: "var(--c-soil)", min: 0, max: 100, height: 260 })],
    ["temp", "อุณหภูมิ (°C)", lineChart({ title: "อุณหภูมิ", unit: "°C", color: "var(--c-temp)", height: 210 })],
    ["hum", "ความชื้นอากาศ (%)", lineChart({ title: "ความชื้นอากาศ", unit: "%", color: "var(--c-hum)", height: 210, minSpan: 10 })],
  ];
  const btns = RANGES.map(([d, l]) => h("button", { type: "button", class: "chip", onclick: () => { days = d; drawn = ""; update(); } }, l));
  const title = h("p", { class: "muted" }), sums = h("dl", { class: "facts plain" }), evBox = h("div"), rowBox = h("div");
  const csv = h("button", { type: "button", class: "ghost", onclick: () => {
    const rows = toRows(hist, now() - days * 864e5), c = (v) => v ?? "";
    const body = "\ufefftime,soil_percent,temp_c,humidity_percent\n" + rows.map((r) => [new Date(r.t).toISOString(), c(r.soil), c(r.temp), c(r.hum)].join()).join("\n");
    const a = h("a", { href: URL.createObjectURL(new Blob([body], { type: "text/csv" })), download: `verdantpulse-${S.current}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } }, "ดาวน์โหลด CSV");
  const pick = h("div");
  const main = h("div", { class: "wrap band" },
    h("header", { class: "sec-head" }, h("div", {}, h("h1", {}, "ประวัติ"), title), pick),
    h("div", { class: "filter" }, h("div", { class: "chips", role: "group", "aria-label": "ช่วงเวลา" }, btns), csv), sums,
    h("figure", { class: "wide" }, h("figcaption", {}, charts[0][1]), charts[0][2].el),
    h("div", { class: "two" }, charts.slice(1).map((c) => h("figure", {}, h("figcaption", {}, c[1]), c[2].el))),
    h("section", { class: "block" }, h("h2", {}, "การรดน้ำแต่ละครั้ง"), evBox),
    h("details", { class: "block" }, h("summary", {}, "ตารางค่าเซนเซอร์รายชั่วโมง"), rowBox));
  const el = h("div");

  function watch(id) {
    if (watched === id) return;
    offs.forEach((f) => f()); offs = []; watched = id; hist = ev = null; drawn = "";
    if (id) offs = [S.be.watch(`history/${id}`, (v) => { hist = v || {}; drawn = ""; update(); }, () => {}), S.be.watch(`events/${id}`, (v) => { ev = v || {}; drawn = ""; update(); }, () => {})];
  }
  function update() {
    const d = device();
    if (!d) { watch(null); return S.ids === null ? keep(el, "l", () => h("p", { class: "loading" }, "กำลังโหลด")) : keep(el, "e", () => emptyGarden()); }
    watch(S.current);
    keep(el, "m", () => main);
    keep(pick, [S.current, Object.entries(S.devices).map(([i, x]) => [i, x.meta.name])], devicePicker);
    btns.forEach((b, i) => b.setAttribute("aria-pressed", RANGES[i][0] === days));
    title.textContent = `${d.meta.name} · บันทึกทุก 10 นาที เก็บย้อนหลัง 7 วัน`;
    const t = now(), stamp = [days, Math.floor(t / 6e5)].join();
    if (!hist || !ev || stamp === drawn) return;
    drawn = stamp;
    const r = [t - days * 864e5, t], rows = toRows(hist, r[0]), evs = toRows(ev, r[0]).reverse();
    for (const [k, , c] of charts) c.set(series(rows, k), r);
    const avg = (k) => { const v = rows.map((x) => x[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const u = (v, s, n = 1) => (v == null ? "–" : fmt.num(v, n) + s);
    const facts = [["รดน้ำ", `${evs.length} ครั้ง`], ["เวลาปั๊มรวม", `${evs.reduce((a, e) => a + e.sec, 0)} วินาที`], ["ความชื้นดินเฉลี่ย", u(avg("soil"), "%")], ["อุณหภูมิเฉลี่ย", u(avg("temp"), "°C")]];
    keep(sums, facts, () => facts.map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b))));
    keep(evBox, evs, () => evs.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["เวลา", "สั่งโดย", "นาน", "ความชื้นดิน", "หยุดเพราะ"].map((x) => h("th", {}, x)))),
      h("tbody", {}, evs.slice(0, 100).map((e) => h("tr", {}, h("td", {}, fmt.full(e.t)), h("td", {}, SRC[e.src] || e.src), h("td", { class: "n" }, `${e.sec} วิ`), h("td", { class: "n" }, `${fmt.num(e.before, 0)}% → ${fmt.num(e.after, 0)}%`), h("td", {}, END[e.end] || e.end)))))) : h("p", { class: "muted" }, "ยังไม่มีการรดน้ำในช่วงนี้"));
    const hourly = []; let last = null;
    for (const x of rows) { const hr = Math.floor(x.t / 36e5); if (hr !== last) { hourly.push(x); last = hr; } }
    hourly.reverse();
    keep(rowBox, hourly.map((x) => x.t), () => h("div", { class: "scroll tall" }, h("table", {}, h("thead", {}, h("tr", {}, ["เวลา", "ดิน", "อุณหภูมิ", "อากาศ"].map((x) => h("th", {}, x)))),
      h("tbody", {}, hourly.map((x) => h("tr", {}, h("td", {}, fmt.full(x.t)), h("td", { class: "n" }, u(x.soil, "%")), h("td", { class: "n" }, u(x.temp, "°C")), h("td", { class: "n" }, u(x.hum, "%"))))))));
  }
  return { el, update, destroy() { offs.forEach((f) => f()); charts.forEach((c) => c[2].destroy()); } };
}
