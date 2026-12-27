import { h, keep, fmt } from "../ui.js";
import { S, SRC, END, device, now } from "../store.js";
import { chartSet, toRows } from "../charts.js";
import { channels, entries, isWater, showValue, duration } from "../model.js";
import { emptyGarden, devicePicker } from "./devices.js";

const RANGES = [[1, "24 ชั่วโมง"], [3, "3 วัน"], [7, "7 วัน"]];

export function history() {
  let days = 7, hist = null, ev = null, watched = null, offs = [], drawn = "", charts = null, chartKey = "";
  const btns = RANGES.map(([d, l]) => h("button", { type: "button", class: "chip", onclick: () => { days = d; drawn = ""; update(); } }, l));
  const title = h("p", { class: "muted" }), sums = h("dl", { class: "facts plain" }), evBox = h("div"), rowBox = h("div"), chartBox = h("div"), pick = h("div");
  const csv = h("button", { type: "button", class: "ghost", onclick: () => {
    const rows = toRows(hist, now() - days * 864e5), chs = channels(device().setup), q = (x) => `"${String(x).replace(/"/g, '""')}"`;
    const lines = [["time", ...chs.map((c) => q(c.name + (c.unit ? ` (${c.unit})` : "")))], ...rows.map((r) => [new Date(r.t).toISOString(), ...chs.map((c) => r.v?.[c.id] ?? "")])];
    const a = h("a", { href: URL.createObjectURL(new Blob(["\ufeff" + lines.map((r) => r.join()).join("\n")], { type: "text/csv" })), download: `verdantpulse-${S.current}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } }, "ดาวน์โหลด CSV");
  const main = h("div", { class: "wrap band" },
    h("header", { class: "sec-head" }, h("div", {}, h("h1", {}, "ประวัติ"), title), pick),
    h("div", { class: "filter" }, h("div", { class: "chips", role: "group", "aria-label": "ช่วงเวลา" }, btns), csv), sums, chartBox,
    h("section", { class: "block" }, h("h2", {}, "การทำงานของอุปกรณ์"), evBox),
    h("details", { class: "block" }, h("summary", {}, "ตารางค่าเซนเซอร์รายชั่วโมง"), rowBox));
  const el = h("div");

  function watch(id) {
    if (watched === id) return;
    offs.forEach((f) => f()); offs = []; watched = id; hist = ev = null; drawn = "";
    if (id) offs = [S.be.watch(`history/${id}`, (v) => { hist = v || {}; drawn = ""; update(); }, () => {}), S.be.watch(`events/${id}`, (v) => { ev = v || {}; drawn = ""; update(); }, () => {})];
  }
  const table = (cls, heads, rows) => h("div", { class: cls }, h("table", {}, h("thead", {}, h("tr", {}, heads.map((x) => h("th", {}, x)))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: i ? "n" : null }, c)))))));
  function update() {
    const d = device();
    if (!d) { watch(null); return S.ids === null ? keep(el, "l", () => h("p", { class: "loading" }, "กำลังโหลด")) : keep(el, "e", () => emptyGarden()); }
    watch(S.current);
    keep(el, "m", () => main);
    keep(pick, [S.current, Object.entries(S.devices).map(([i, x]) => [i, x.meta.name])], devicePicker);
    btns.forEach((b, i) => b.setAttribute("aria-pressed", RANGES[i][0] === days));
    title.textContent = `${d.meta.name} · บันทึกทุก 10 นาที เก็บย้อนหลัง 7 วัน`;
    const chs = channels(d.setup), ck = JSON.stringify([S.current, chs]);
    if (ck !== chartKey) { chartKey = ck; charts?.destroy(); charts = chartSet(chs); chartBox.replaceChildren(charts.el); drawn = ""; }
    const t = now(), stamp = [days, Math.floor(t / 6e5)].join();
    if (!hist || !ev || stamp === drawn) return;
    drawn = stamp;
    const r = [t - days * 864e5, t], rows = toRows(hist, r[0]), evs = toRows(ev, r[0]).reverse(), out = d.setup.out;
    charts.set(rows, r);
    const avg = (k) => { const v = rows.map((x) => x.v?.[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const water = entries(out).filter(([, x]) => isWater(x.type)).map(([k]) => k), runs = evs.filter((e) => water.includes(e.out));
    const facts = [...(water.length ? [["ให้น้ำ", `${runs.length} ครั้ง`], ["เวลาให้น้ำรวม", duration(runs.reduce((a, e) => a + e.sec, 0))]] : [["อุปกรณ์ทำงาน", `${evs.length} ครั้ง`]]),
      ...chs.filter((c) => !c.words).slice(0, 3).map((c) => [`${c.name}เฉลี่ย`, showValue(c, avg(c.id))])];
    keep(sums, facts, () => facts.map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b))));
    const soil = (e) => (e.before != null && e.after != null ? `${Math.round(e.before)}% → ${Math.round(e.after)}%` : "–");
    keep(evBox, [evs, out], () => evs.length ? table("scroll", ["เวลา", "อุปกรณ์", "สั่งโดย", "นาน", "ความชื้นดิน", "หยุดเพราะ"], evs.slice(0, 100).map((e) => [fmt.full(e.t), out[e.out]?.name || e.out, SRC[e.src] || e.src, duration(e.sec), soil(e), END[e.end] || e.end])) : h("p", { class: "muted" }, "ยังไม่มีอุปกรณ์ทำงานในช่วงนี้"));
    const hourly = []; let last = null;
    for (const x of rows) { const hr = Math.floor(x.t / 36e5); if (hr !== last) { hourly.push(x); last = hr; } }
    hourly.reverse();
    keep(rowBox, [hourly.map((x) => x.t), ck], () => table("scroll tall", ["เวลา", ...chs.map((c) => c.name)], hourly.map((x) => [fmt.full(x.t), ...chs.map((c) => showValue(c, x.v?.[c.id]))])));
  }
  return { el, update, destroy() { offs.forEach((f) => f()); charts?.destroy(); } };
}
