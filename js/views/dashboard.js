import { h, keep, text, icon, run, fmt } from "../ui.js";
import { S, MODES, SRC, device, isOnline, now, select, sendCommand, setMode, commandStatus, mainChannel, tankState, troubles, synced } from "../store.js";
import * as M from "../model.js";
import { createScene } from "../scene.js";
import { chartSet, toRows } from "../charts.js";
import { emptyGarden } from "./devices.js";

const MODE_ICON = { auto: "leaf", manual: "hand", off: "stop" };
const DAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

/** เวลาถัดไปของเงื่อนไขแบบตั้งเวลา */
export function nextRun(rules, t) {
  let best = null;
  for (const [, r] of M.entries(rules)) {
    if (!r.on || r.t == null || !r.days) continue;
    for (let d = 0; d < 8; d++) {
      const x = new Date(t); x.setDate(x.getDate() + d); x.setHours(0, r.t, 0, 0);
      if (+x > t && (r.days >> x.getDay()) & 1) { if (!best || +x < best) best = +x; break; }
    }
  }
  return best;
}
const nextLabel = (t, n) => {
  const diff = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 864e5);
  return `${diff === 0 ? "วันนี้" : diff === 1 ? "พรุ่งนี้" : DAY[new Date(t).getDay()]} ${fmt.time(t)}`;
};
const left = (s) => (s >= 60 ? M.duration(Math.ceil(s / 60) * 60) : `${s} วินาที`);

export function dashboard() {
  const scene = createScene();
  const picker = h("select", { id: "device-pick", "aria-label": "เลือกอุปกรณ์", onchange: (e) => select(e.target.value) });
  const single = h("h1"), place = h("p", { class: "place" }), online = h("span", { class: "online" });
  const heroName = h("span"), heroNum = h("strong", { class: "hero-num" }), heroNote = h("p", { class: "soil-note" });
  const foreign = h("div");

  let sec = +(localStorage.getItem("vp-sec") || 20);
  const modeBtns = Object.entries(MODES).map(([k, m]) => h("button", {
    type: "button", role: "radio", class: "mode", "data-k": k, onclick: (e) => run(e.currentTarget, () => setMode(S.current, k)),
  }, icon(MODE_ICON[k], 24), h("b", {}, m.name)));
  const modeHint = h("p", { class: "hint" }), outBox = h("div", { class: "outs" });
  const panel = h("section", { class: "panel", "aria-label": "แผงควบคุม" },
    h("h2", {}, "ให้ระบบทำงานแบบไหน"),
    h("div", { class: "modes", role: "radiogroup", "aria-label": "โหมดการทำงาน" }, modeBtns), modeHint, outBox);

  const facts = h("dl", { class: "facts" }), alertBox = h("div", { class: "alerts" }), chartBox = h("div");
  const main = h("div", {},
    h("section", { class: "hero" }, h("div", { class: "wrap hero-grid" },
      h("div", { class: "stage" }, foreign, h("div", { class: "stage-head" }, h("div", {}, single, picker, place), online),
        h("div", { class: "stage-pic" }, scene.el, h("div", { class: "soil" }, heroName, heroNum, heroNote))),
      panel)),
    h("section", { class: "factband" }, h("div", { class: "wrap" }, alertBox, facts)),
    h("section", { class: "wrap band" }, h("div", { class: "sec-head" }, h("h2", {}, "24 ชั่วโมงที่ผ่านมา"), h("a", { href: "#/history" }, "ดูย้อนหลัง 7 วัน")), chartBox));
  const el = h("div");

  let hist = null, off = null, watched = null, drawn = "", charts = null, chartKey = "", rows = [];
  function watchHist(id) {
    if (watched === id) return;
    off?.(); watched = id; hist = null; drawn = "";
    off = id ? S.be.watch(`history/${id}`, (v) => { hist = v || {}; drawn = ""; update(); }, () => {}) : null;
  }

  /** ปุ่มของ OUTPUT ทั้งหมด: ปั๊มหรือวาล์วตัวแรกได้ปุ่มใหญ่ ที่เหลือเป็นแถว */
  function buildOutputs(d) {
    rows = [];
    const outs = M.entries(d.setup.out), big = outs.find(([, x]) => M.isWater(x.type));
    const send = (id, x) => (e) => {
      const st = device()?.state?.o?.[id], on = !!st?.on;
      run(e.currentTarget, () => sendCommand(S.current, id, !on, !on && M.isWater(x.type) ? sec : 0)).then(update);
    };
    if (!outs.length) return h("p", { class: "muted" }, "อุปกรณ์นี้ยังไม่มี OUTPUT ", h("a", { href: `#/setup/${S.current}` }, "เพิ่มอุปกรณ์ที่ต้องการสั่งงาน"));
    const kids = [];
    if (outs.some(([, x]) => M.isWater(x.type))) {
      const chips = [10, 20, 30, 60, 120].map((n) => h("button", { type: "button", class: "chip", "data-n": n, onclick: () => { sec = n; localStorage.setItem("vp-sec", n); update(); } }, n < 60 ? `${n} วิ` : `${n / 60} นาที`));
      const b = h("button", { type: "button", class: "water", onclick: send(...big) }), note = h("p", { class: "cmd", role: "status" });
      rows.push({ id: big[0], x: big[1], btn: b, note, big: true, chips });
      kids.push(h("h2", {}, big[1].name), h("div", { class: "chips", role: "group", "aria-label": "ระยะเวลาให้น้ำ" }, chips), b, note);
    }
    for (const [id, x] of outs) {
      if (id === big?.[0]) continue;
      const lid = `out-${id}`, note = h("small", { role: "status" }), water = M.isWater(x.type);
      const btn = water ? h("button", { type: "button", class: "ghost small", onclick: send(id, x) }) : h("button", { type: "button", role: "switch", class: "switch", "aria-labelledby": lid, onclick: send(id, x) }, h("i"));
      rows.push({ id, x, btn, note, water });
      kids.push(h("div", { class: "outrow" }, icon(M.OUT_TYPES[x.type].icon, 24), h("div", {}, h("b", { id: lid }, x.name), note), btn));
    }
    return kids;
  }
  function paintOutputs(d, on) {
    const mode = d.control.mode, tank = tankState(d);
    for (const r of rows) {
      const st = on ? d.state?.o?.[r.id] : null, live = !!st?.on;
      let cs = commandStatus(S.current, r.id);
      if (cs?.result === "started" && !live) cs = null;
      const waiting = cs?.state === "waiting";
      const blocked = !on ? "ต้องรอให้ ESP32 ออนไลน์ก่อนจึงสั่งได้" : live ? "" : mode === "off" ? "เปลี่ยนจากโหมดหยุดทั้งหมดก่อนจึงสั่งได้" : r.x.type === "pump" && tank === false ? "เติมน้ำในถังก่อนจึงสั่งได้" : "";
      if (blocked && cs?.state === "ok") cs = null;
      r.btn.disabled = !!blocked || waiting;
      const state = live ? `เปิดอยู่ · ${SRC[st.src] || ""}${st.left != null ? ` · เหลือ ${left(st.left)}` : ""}` : "";
      if (r.big) {
        r.chips.forEach((c) => { c.setAttribute("aria-pressed", +c.dataset.n === sec); c.disabled = live; });
        r.btn.classList.toggle("stopping", live);
        keep(r.btn, [live, st?.left], () => (live ? [icon("stop", 26), `หยุด · เหลือ ${st.left ?? 0} วินาที`] : [icon("drop", 26), r.x.type === "valve" ? "เปิดน้ำเลย" : "รดน้ำเลย"]));
        r.note.className = "cmd " + (cs?.state || (blocked ? "bad" : ""));
        text(r.note, cs?.text || blocked || "หยุดเองเมื่อครบเวลา");
      } else {
        if (r.water) text(r.btn, live ? "หยุด" : `เปิด ${sec < 60 ? `${sec} วิ` : `${sec / 60} นาที`}`); else r.btn.setAttribute("aria-checked", live);
        text(r.note, cs && cs.state !== "ok" ? cs.text : state || (on ? "ปิดอยู่" : "ไม่ทราบสถานะ ESP32 ออฟไลน์"));
      }
    }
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
    const st = d.state || {}, v = st.v || {}, mode = d.control.mode, on = isOnline(d), t = now(), never = !st.lastSeen;
    const mine = S.ids?.includes(S.current), chs = M.channels(d.setup), hero = mainChannel(d), tank = tankState(d);

    keep(foreign, mine ? 0 : S.current, () => mine ? [] : h("p", { class: "foreign" }, icon("shield"), "กำลังดูอุปกรณ์ของสมาชิกในฐานะแอดมิน ", h("a", { href: "#/admin/devices" }, "กลับหลังบ้าน")));
    const many = mine && S.ids.length > 1;
    single.hidden = many; picker.hidden = !many;
    text(single, d.meta.name);
    if (many) { keep(picker, S.ids.map((i) => [i, S.devices[i]?.meta.name]), () => S.ids.map((i) => h("option", { value: i }, S.devices[i]?.meta.name || i))); if (picker.value !== S.current) picker.value = S.current; }
    text(place, [d.meta.plant, d.meta.place].filter(Boolean).join(" · "));
    online.className = "online " + (on ? "yes" : "no");
    text(online, on ? "ESP32 ออนไลน์" : never ? "รอ ESP32 เชื่อมต่อครั้งแรก" : `ออฟไลน์ · ${fmt.ago(t - st.lastSeen)}`);

    // เส้นอ้างอิงจากเงื่อนไขข้อแรกที่ใช้เซนเซอร์นั้น
    const ruleOf = (id) => (mode === "auto" ? M.entries(d.setup.rules).map(([, r]) => r).find((r) => r.on && r.t == null && r.c0?.in === id && r.c0.op !== "is") : null);
    const isSoil = hero?.type === "soil", hr = hero && ruleOf(hero.id), val = hero ? v[hero.id] : null;
    const running = (types) => on && M.entries(d.setup.out).some(([k, x]) => types.includes(x.type) && st.o?.[k]?.on);
    scene.update({ soil: isSoil ? val : 55, tankOk: tank, pump: running(["pump", "valve"]), light: running(["light"]), online: on, dry: isSoil && hr?.c0.op === "lt" ? hr.c0.v : null });
    text(heroName, hero?.name || "ยังไม่มีเซนเซอร์");
    text(heroNum, hero ? M.showValue(hero, val) : "–");
    heroNum.classList.toggle("words", !!hero?.words);
    text(heroNote, !hero ? "เพิ่ม INPUT ในหน้าอุปกรณ์" : val == null ? "ยังไม่มีค่าจากเซนเซอร์" : (on ? "" : "ค่าล่าสุดก่อนออฟไลน์ ") + (isSoil && hr?.c0.op === "lt" ? (val < hr.c0.v ? "ดินแห้ง ถึงเวลารดน้ำ" : "ความชื้นพอดี") : ""));

    for (const b of modeBtns) b.setAttribute("aria-checked", b.dataset.k === mode);
    const pending = st.mode !== mode || !synced(d);
    text(modeHint, !never && pending ? (on ? "บันทึกแล้ว กำลังรอ ESP32 รับค่าใหม่" : "บันทึกแล้ว ESP32 จะรับค่าใหม่เมื่อกลับมาออนไลน์") : MODES[mode].hint);
    keep(outBox, [S.current, d.setup.out], () => buildOutputs(d));
    paintOutputs(d, on);

    const active = M.entries(d.setup.rules).filter(([, r]) => r.on).length, nx = mode === "auto" ? nextRun(d.setup.rules, t) : null;
    const list = chs.filter((c) => c.id !== hero?.id).map((c) => [c.name, M.showValue(c, v[c.id])]);
    if (M.entries(d.setup.out).some(([, x]) => M.isWater(x.type))) list.push(["ให้น้ำล่าสุด", st.lastWater ? fmt.ago(t - st.lastWater) : "ยังไม่เคย"]);
    list.push(["เงื่อนไข", mode === "auto" ? (active ? `ใช้อยู่ ${active} ข้อ` : "ยังไม่ได้ตั้ง") : "พักไว้"]);
    if (nx) list.push(["ตั้งเวลารอบถัดไป", nextLabel(nx, t)]);
    keep(facts, list, () => list.map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b))));
    const al = troubles(d);
    keep(alertBox, [al, never, S.current], () => [never ? h("p", { class: "alert" }, icon("usb"), h("span", {}, "ESP32 ตัวนี้ยังไม่เคยเชื่อมต่อ ", h("a", { href: `#/setup/${S.current}` }, "เสียบ USB แล้วอัปโหลด"))) : null, al.map((a) => h("p", { class: "alert" }, icon("warn"), a))]);

    const ck = JSON.stringify([S.current, chs]);
    if (ck !== chartKey) { chartKey = ck; charts?.destroy(); charts = chartSet(chs); chartBox.replaceChildren(charts.el); drawn = ""; }
    const stamp = [S.current, hist && Object.keys(hist).length, Math.floor(t / 6e5), mode, d.control.rev].join();
    if (hist && stamp !== drawn) {
      drawn = stamp;
      const r = [t - 864e5, t];
      charts.set(toRows(hist, r[0]), r, (c) => { const u = ruleOf(c.id); return u ? [{ v: u.c0.v, label: "เริ่มที่", below: u.c0.op === "lt" }, ...(u.end != null ? [{ v: u.end, label: "หยุดที่", below: u.c0.op === "gt" }] : [])] : []; });
    }
  }
  return { el, update, destroy() { off?.(); charts?.destroy(); } };
}
