import { h, fill, keep, text, icon, run, field, toast, fmt } from "../ui.js";
import { S, MODES, device, saveConfig } from "../store.js";
import { emptyGarden, devicePicker } from "./devices.js";

const DAYS = [["จ", 1, "จันทร์"], ["อ", 2, "อังคาร"], ["พ", 3, "พุธ"], ["พฤ", 4, "พฤหัสบดี"], ["ศ", 5, "ศุกร์"], ["ส", 6, "เสาร์"], ["อา", 0, "อาทิตย์"]];

export function plan() {
  const el = h("div");
  let id = null, draft = null, base = "";

  const load = (d) => {
    const c = d.control.config;
    draft = { ...c, sched: Object.entries(c.sched || {}).sort().map(([, v]) => ({ ...v })) };
    base = JSON.stringify(c);
  };
  const slider = (label, key, min, max, step, unit, hint) => {
    const out = h("output"), i = h("input", { type: "range", min, max, step, value: draft[key] });
    const show = () => { text(out, `${draft[key]}${unit}`); };
    i.addEventListener("input", () => {
      draft[key] = +i.value;
      if (key === "dry" && draft.wet < draft.dry + 5) draft.wet = Math.min(95, draft.dry + 5);
      if (key === "wet" && draft.dry > draft.wet - 5) draft.dry = Math.max(5, draft.wet - 5);
      sync.forEach((f) => f());
    });
    sync.push(() => { i.value = draft[key]; show(); });
    show();
    const f = field(label, i, hint);
    f.classList.add("slide"); f.firstChild.append(" ", out);
    return f;
  };
  let sync = [];

  function build() {
    const d = device();
    sync = [];
    const zone = h("div", { class: "zone", "aria-hidden": "true" }), a = h("i"), b = h("b"), c = h("i");
    fill(zone, a, b, c);
    const paint = () => { a.style.width = draft.dry + "%"; b.style.width = draft.wet - draft.dry + "%"; c.style.width = 100 - draft.wet + "%"; text(a, "แห้ง"); text(b, "พอดี"); text(c, "ชื้นมาก"); };
    const list = h("div", { class: "sched" });
    const drawList = () => fill(list, draft.sched.length ? draft.sched.map((s, i) => h("div", { class: "slot" + (s.on ? "" : " dim") },
      h("button", { type: "button", role: "switch", class: "switch", "aria-checked": String(s.on), "aria-label": `เปิดใช้รอบ ${fmt.hm(s.t)}`, onclick: () => { s.on = !s.on; drawList(); } }, h("i")),
      h("input", { type: "time", id: `t${i}`, "aria-label": "เวลา", value: fmt.hm(s.t), onchange: (e) => { const [x, y] = e.target.value.split(":").map(Number); if (!Number.isNaN(x + y)) s.t = x * 60 + y; } }),
      h("div", { class: "days", role: "group", "aria-label": "วันที่รด" }, DAYS.map(([l, n, full]) => h("button", { type: "button", "aria-label": full, "aria-pressed": String(!!((s.days >> n) & 1)), onclick: (e) => { s.days ^= 1 << n; e.currentTarget.setAttribute("aria-pressed", !!((s.days >> n) & 1)); } }, l))),
      h("label", { class: "secs" }, "นาน ", h("input", { type: "number", min: 5, max: 300, value: s.sec, onchange: (e) => { s.sec = Math.max(5, Math.min(300, Math.round(+e.target.value) || 20)); e.target.value = s.sec; } }), " วินาที"),
      h("button", { type: "button", class: "ghost small", onclick: () => { draft.sched.splice(i, 1); drawList(); } }, "ลบ"))) : h("p", { class: "muted" }, "ยังไม่มีรอบรดน้ำ"),
      draft.sched.length < 6 ? h("button", { type: "button", class: "ghost", onclick: () => { draft.sched.push({ on: true, t: 420, days: 127, sec: 20 }); drawList(); } }, icon("plus"), "เพิ่มรอบ") : h("p", { class: "muted" }, "ตั้งได้สูงสุด 6 รอบ"));
    sync.push(paint);
    const mode = d.control.config.mode;
    const badge = (k) => h("span", { class: "tag" + (mode === k ? " on" : "") }, mode === k ? "กำลังใช้อยู่" : `ใช้เมื่อเลือกโหมด${MODES[k].name}`);
    const form = h("form", { class: "wrap band plan", onsubmit: async (e) => {
      e.preventDefault();
      if (draft.sched.some((s) => s.on && !s.days)) return toast("มีรอบที่เปิดไว้แต่ยังไม่ได้เลือกวัน", true);
      const { sched, ...rest } = draft;
      const cfg = { ...rest, mode: device().control.config.mode, light: device().control.config.light };
      if (sched.length) cfg.sched = Object.fromEntries(sched.map((s, i) => ["s" + i, s]));
      if (await run(e.submitter, () => saveConfig(id, cfg), "บันทึกแผนรดน้ำแล้ว")) base = JSON.stringify(device()?.control.config);
    } },
      h("header", { class: "sec-head" }, h("div", {}, h("h1", {}, "แผนรดน้ำ"), h("p", { class: "muted" }, `สำหรับ ${d.meta.name} · ESP32 จำแผนนี้ไว้ในตัว และทำงานต่อได้แม้อินเทอร์เน็ตหลุด`)), devicePicker()),
      h("section", { class: "block" }, h("div", { class: "sec-head" }, h("h2", {}, "รดตามความชื้นดิน"), badge("auto")), zone,
        h("div", { class: "two" },
          slider("เริ่มรดเมื่อดินต่ำกว่า", "dry", 5, 90, 1, "%"), slider("หยุดเมื่อดินถึง", "wet", 10, 95, 1, "%"),
          slider("รดนานสุดต่อครั้ง", "sec", 5, 300, 5, " วินาที", "หยุดตามเวลานี้แม้ดินยังไม่ถึงค่าที่ตั้ง"), slider("พักก่อนรดซ้ำ", "gap", 5, 360, 5, " นาที", "ให้น้ำซึมลงดินก่อนวัดใหม่"))),
      h("section", { class: "block" }, h("div", { class: "sec-head" }, h("h2", {}, "รดตามเวลา"), badge("schedule")), list),
      h("div", { class: "savebar" }, h("button", { class: "primary", type: "submit" }, "บันทึกแผน")));
    drawList(); paint();
    return form;
  }
  function update() {
    const d = device();
    if (!d) return S.ids === null ? keep(el, "l", () => h("p", { class: "loading" }, "กำลังโหลด")) : keep(el, "e", () => emptyGarden());
    const cur = JSON.stringify(d.control.config);
    if (id !== S.current) { id = S.current; load(d); el._k = null; }
    else if (cur !== base) {                     // มีการแก้จากที่อื่น เช่น เปลี่ยนโหมด: โหลดใหม่เฉพาะเมื่อแผนเปลี่ยนจริง
      const strip = (j) => { const { mode, light, ...r } = JSON.parse(j); return JSON.stringify(r); };
      if (strip(cur) !== strip(base)) { load(d); el._k = null; }
      base = cur;
    }
    keep(el, [id, d.control.config.mode, d.meta.name, Object.keys(S.devices).length], build);
  }
  return { el, update };
}
