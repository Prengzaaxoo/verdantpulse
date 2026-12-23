import { h, fill, keep, text, icon, run, fmt } from "../ui.js";
import { S, MODES, device, isOnline, now, select, sendCommand, setMode, setLight, commandStatus } from "../store.js";
import { createScene } from "../scene.js";
import { lineChart, toRows, series } from "../charts.js";
import { emptyGarden } from "./devices.js";

const MODE_ICON = { auto: "leaf", schedule: "clock", manual: "hand", off: "stop" };
const DAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

export function nextRun(sched, t) {
  let best = null;
  for (const s of Object.values(sched || {})) {
    if (!s?.on || !s.days) continue;
    for (let d = 0; d < 8; d++) {
      const x = new Date(t); x.setDate(x.getDate() + d); x.setHours(0, s.t, 0, 0);
      if (+x > t && (s.days >> x.getDay()) & 1) { if (!best || +x < best) best = +x; break; }
    }
  }
  return best;
}
const nextLabel = (t, n) => {
  const a = new Date(t), b = new Date(n), diff = Math.round((new Date(a).setHours(0, 0, 0, 0) - new Date(b).setHours(0, 0, 0, 0)) / 864e5);
  return `${diff === 0 ? "วันนี้" : diff === 1 ? "พรุ่งนี้" : DAYS[a.getDay()]} ${fmt.time(t)}`;
};

export function dashboard() {
  const scene = createScene();
  const picker = h("select", { id: "device-pick", "aria-label": "เลือกอุปกรณ์", onchange: (e) => select(e.target.value) });
  const single = h("h1"), place = h("p", { class: "place" }), online = h("span", { class: "online" });
  const soilNum = h("strong", { class: "hero-num" }), soilNote = h("p", { class: "soil-note" });
  const foreign = h("div");

  let sec = +(localStorage.getItem("vp-sec") || 20);
  const modeBtns = Object.entries(MODES).map(([k, m]) => h("button", {
    type: "button", role: "radio", class: "mode", "data-k": k, onclick: (e) => run(e.currentTarget, () => setMode(S.current, k)),
  }, icon(MODE_ICON[k], 24), h("b", {}, m.name)));
  const modeHint = h("p", { class: "hint" });
  const secBtns = [10, 20, 30, 60, 120].map((n) => h("button", { type: "button", class: "chip", "data-n": n, onclick: () => { sec = n; localStorage.setItem("vp-sec", n); update(); } }, n < 60 ? `${n} วิ` : `${n / 60} นาที`));
  const waterBtn = h("button", { type: "button", class: "water", onclick: (e) => {
    const pumping = device()?.state?.pump;
    run(e.currentTarget, () => sendCommand(S.current, pumping ? "stop" : "water", pumping ? 0 : sec)).then(update);
  } });
  const cmd = h("p", { class: "cmd", role: "status" });
  const lightBtn = h("button", { type: "button", role: "switch", class: "switch", "aria-labelledby": "light-l", onclick: (e) => { const d = device(); run(e.currentTarget, () => setLight(S.current, !d.control.config.light)); } }, h("i"));
  const lightNote = h("small");

  const panel = h("section", { class: "panel", "aria-label": "แผงควบคุม" },
    h("h2", {}, "ให้ระบบทำงานแบบไหน"),
    h("div", { class: "modes", role: "radiogroup", "aria-label": "โหมดการทำงาน" }, modeBtns), modeHint,
    h("h2", {}, "รดน้ำทันที"),
    h("div", { class: "chips", role: "group", "aria-label": "ระยะเวลารดน้ำ" }, secBtns), waterBtn, cmd,
    h("div", { class: "lightrow" }, icon("bulb", 24), h("div", {}, h("b", { id: "light-l" }, "ไฟปลูกต้นไม้"), lightNote), lightBtn));

  const facts = h("dl", { class: "facts" });
  const alertBox = h("div", { class: "alerts" });
  const cSoil = lineChart({ title: "ความชื้นดิน", unit: "%", color: "var(--c-soil)", min: 0, max: 100, height: 250 });
  const cTemp = lineChart({ title: "อุณหภูมิ", unit: "°C", color: "var(--c-temp)", height: 190 });
  const cHum = lineChart({ title: "ความชื้นอากาศ", unit: "%", color: "var(--c-hum)", height: 190, minSpan: 10 });

  const main = h("div", {},
    h("section", { class: "hero" }, h("div", { class: "wrap hero-grid" },
      h("div", { class: "stage" }, foreign, h("div", { class: "stage-head" }, h("div", {}, single, picker, place), online),
        h("div", { class: "stage-pic" }, scene.el, h("div", { class: "soil" }, h("span", {}, "ความชื้นดิน"), soilNum, soilNote))),
      panel)),
    h("section", { class: "factband" }, h("div", { class: "wrap" }, alertBox, facts)),
    h("section", { class: "wrap band" }, h("div", { class: "sec-head" }, h("h2", {}, "24 ชั่วโมงที่ผ่านมา"), h("a", { href: "#/history" }, "ดูย้อนหลัง 7 วัน")),
      h("figure", { class: "wide" }, h("figcaption", {}, "ความชื้นดิน (%)"), cSoil.el),
      h("div", { class: "two" }, h("figure", {}, h("figcaption", {}, "อุณหภูมิ (°C)"), cTemp.el), h("figure", {}, h("figcaption", {}, "ความชื้นอากาศ (%)"), cHum.el))));
  const el = h("div");

  let hist = null, off = null, watched = null, drawn = "";
  function watchHist(id) {
    if (watched === id) return;
    off?.(); watched = id; hist = null; drawn = "";
    off = id ? S.be.watch(`history/${id}`, (v) => { hist = v || {}; drawn = ""; update(); }, () => {}) : null;
  }

  function update() {
    const d = device();
    if (!d) {
      watchHist(null);
      if (S.ids === null || (S.current && S.ids.includes(S.current))) return keep(el, "load", () => h("p", { class: "loading" }, "กำลังโหลดข้อมูลสวน"));
      return keep(el, "empty", () => emptyGarden());
    }
    watchHist(S.current);
    keep(el, "main", () => main);
    const st = d.state || {}, cfg = d.control.config, on = isOnline(d), t = now(), never = !st.lastSeen;
    const mine = S.ids?.includes(S.current);

    keep(foreign, mine ? 0 : S.current, () => mine ? [] : h("p", { class: "foreign" }, icon("shield"), "กำลังดูอุปกรณ์ของสมาชิกในฐานะแอดมิน ", h("a", { href: "#/admin/devices" }, "กลับหลังบ้าน")));
    const many = mine && S.ids.length > 1;
    single.hidden = many; picker.hidden = !many;
    text(single, d.meta.name);
    if (many) { keep(picker, S.ids.map((i) => [i, S.devices[i]?.meta.name]), () => S.ids.map((i) => h("option", { value: i }, S.devices[i]?.meta.name || i))); if (picker.value !== S.current) picker.value = S.current; }
    text(place, [d.meta.plant, d.meta.place].filter(Boolean).join(" · "));
    online.className = "online " + (on ? "yes" : "no");
    text(online, on ? "ESP32 ออนไลน์" : never ? "รอ ESP32 เชื่อมต่อครั้งแรก" : `ออฟไลน์ · ${fmt.ago(t - st.lastSeen)}`);

    scene.update({ soil: st.soil, tankOk: st.tankOk, pump: st.pump, light: st.light, online: on, dry: cfg.mode === "auto" ? cfg.dry : null });
    text(soilNum, st.soil == null ? "–" : Math.round(st.soil) + "%");
    text(soilNote, st.soil == null ? "ยังไม่มีค่าจากเซนเซอร์" : (on ? "" : "ค่าล่าสุดก่อนออฟไลน์ · ") + (st.soil < cfg.dry ? "ดินแห้ง ควรรดน้ำ" : st.soil > cfg.wet + 15 ? "ดินแฉะ งดรดก่อน" : "ความชื้นพอดี"));

    for (const b of modeBtns) b.setAttribute("aria-checked", b.dataset.k === cfg.mode);
    text(modeHint, on && st.mode && st.mode !== cfg.mode ? "บันทึกแล้ว กำลังรอ ESP32 รับโหมดใหม่" : !on && !never && st.mode !== cfg.mode ? "บันทึกแล้ว ESP32 จะเปลี่ยนโหมดเมื่อกลับมาออนไลน์" : MODES[cfg.mode].hint);
    const pumping = on && st.pump;
    let cs = commandStatus(S.current);
    if (cs?.result === "started" && !pumping) cs = { state: "ok", text: "รดน้ำรอบนี้จบแล้ว" };
    const waiting = cs?.state === "waiting";
    for (const b of secBtns) { b.setAttribute("aria-pressed", +b.dataset.n === sec); b.disabled = pumping; }
    const blocked = !on ? "ต้องรอให้ ESP32 ออนไลน์ก่อนจึงสั่งได้" : cfg.mode === "off" && !pumping ? "เปลี่ยนจากโหมดหยุดรดน้ำก่อนจึงสั่งได้" : st.tankOk === false && !pumping ? "เติมน้ำในถังก่อนจึงสั่งได้" : "";
    waterBtn.disabled = !!blocked || waiting;
    waterBtn.classList.toggle("stopping", !!pumping);
    keep(waterBtn, [pumping, pumping ? st.left : sec], () => pumping ? [icon("stop", 26), `หยุดปั๊ม · เหลือ ${st.left ?? 0} วินาที`] : [icon("drop", 26), "รดน้ำเลย"]);
    if (blocked && cs?.state === "ok") cs = null;
    cmd.className = "cmd " + (cs?.state || (blocked ? "bad" : ""));
    text(cmd, cs?.text || blocked || "ปั๊มหยุดเองเมื่อครบเวลา");
    lightBtn.setAttribute("aria-checked", !!cfg.light);
    text(lightNote, st.light == null ? "ยังไม่มีสถานะจาก ESP32" : !!st.light !== !!cfg.light ? "รอ ESP32 ยืนยัน" : st.light ? "เปิดอยู่" : "ปิดอยู่");

    const nx = cfg.mode === "schedule" ? nextRun(cfg.sched, t) : null;
    const rows = [
      ["น้ำในถัง", st.tankOk == null ? "–" : st.tankOk ? "มีน้ำ" : "ใกล้หมด"],
      ["อุณหภูมิ", st.temp == null ? "–" : `${fmt.num(st.temp)}°C`],
      ["ความชื้นอากาศ", st.hum == null ? "–" : `${fmt.num(st.hum, 0)}%`],
      ["รดน้ำล่าสุด", st.lastWater ? fmt.ago(t - st.lastWater) : "ยังไม่เคย"],
      ["รอบถัดไป", cfg.mode === "auto" ? `เมื่อดินต่ำกว่า ${cfg.dry}%` : cfg.mode === "schedule" ? (nx ? nextLabel(nx, t) : "ยังไม่ได้ตั้งเวลา") : "เมื่อคุณสั่ง"],
    ];
    if (cfg.mode === "off") rows[4][1] = "หยุดอยู่";
    keep(facts, rows, () => rows.map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b))));
    const al = [];
    if (st.tankOk === false && on) al.push("น้ำในถังใกล้หมด ESP32 ล็อกปั๊มไว้จนกว่าจะเติมน้ำ");
    if (on && st.soil == null) al.push("อ่านค่าเซนเซอร์ดินไม่ได้ โหมดอัตโนมัติจะไม่รดน้ำจนกว่าจะแก้ไข");
    if (never) al.push("อุปกรณ์นี้ยังไม่เคยเชื่อมต่อ ใส่รหัสอุปกรณ์ในไฟล์ secrets.h แล้วอัปโหลดลง ESP32");
    keep(alertBox, al, () => al.map((a) => h("p", { class: "alert" }, icon("warn"), a)));

    const stamp = [S.current, hist && Object.keys(hist).length, Math.floor(t / 6e5), cfg.dry, cfg.wet, cfg.mode].join();
    if (hist && stamp !== drawn) {
      drawn = stamp;
      const r = [t - 864e5, t], data = toRows(hist, r[0]);
      cSoil.set(series(data, "soil"), r, cfg.mode === "auto" ? [{ v: cfg.dry, label: "เริ่มรดที่", below: true }, { v: cfg.wet, label: "หยุดรดที่" }] : []);
      cTemp.set(series(data, "temp"), r); cHum.set(series(data, "hum"), r);
    }
  }
  return { el, update, destroy() { off?.(); [cSoil, cTemp, cHum].forEach((c) => c.destroy()); } };
}
