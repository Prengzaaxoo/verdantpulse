// ตัวแก้ INPUT / OUTPUT และเงื่อนไข ใช้ร่วมกันในหน้าติดตั้งและหน้าเงื่อนไข
import { h, fill, icon, toast } from "../ui.js";
import * as M from "../model.js";

const sel = (label, options, value, onchange, cls) => {
  const s = h("select", { class: cls, "aria-label": label, onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h("option", { value: v }, t)));
  s.value = value;
  return s;
};
const num = (label, value, onchange, unit, attrs = {}) => h("span", { class: "num" }, h("input", { type: "number", "aria-label": label, value: value ?? "", inputmode: "decimal", ...attrs, onchange: (e) => onchange(e.target.value === "" ? NaN : +e.target.value) }), unit);

/** รายการขาที่ต่อ ใช้กับ draft โดยตรง แล้วเรียก changed() */
export function ioEditor(draft, changed) {
  const el = h("div", { class: "io" });
  const act = (f) => () => { f(); draw(); changed(); };
  function group(dir, title, types, max) {
    const list = M.entries(draft[dir]), used = M.usedPins(draft), full = list.length >= max;
    return h("section", { class: "iogroup", "aria-label": title },
      h("h2", {}, title, " ", h("small", {}, `${list.length} จาก ${max}`)),
      list.map(([id, x]) => {
        const T = types[x.type];
        return h("div", { class: "iorow", "data-dir": dir }, h("span", { class: "ioicon" }, icon(T.icon, 24)),
          h("div", { class: "ioname" }, h("input", { value: x.name, maxlength: M.NAME_MAX, "aria-label": `ชื่อของ ${T.name}`, oninput: (e) => { x.name = e.target.value; changed(); } }), h("small", {}, `${T.name} · ${T.part}`)),
          h("label", { class: "iopin" }, "ขา ", sel(`ขาของ ${x.name}`, M.pinsFor(dir, x.type).filter((p) => p === x.pin || !used.has(p)).map((p) => [p, M.pinName(p)]), x.pin, (v) => { x.pin = +v; draw(); changed(); })),
          dir === "out" ? h("label", { class: "iolow" }, "รีเลย์ทำงานเมื่อ ", sel(`สัญญาณของ ${x.name}`, [["1", "LOW (ทั่วไป)"], ["0", "HIGH"]], x.low ? "1" : "0", (v) => { x.low = v === "1"; changed(); }))
            : x.type === "float" || x.type === "button" ? h("label", { class: "iolow" }, x.type === "float" ? "มีน้ำเมื่อ " : "เปิดเมื่อ ", sel(`สัญญาณของ ${x.name}`, [["1", "ต่อถึง GND"], ["0", "มีไฟ 3.3V"]], x.low ? "1" : "0", (v) => { x.low = v === "1"; changed(); })) : null,
          h("button", { type: "button", class: "ghost small dangert", "aria-label": `ลบ ${x.name}`, onclick: act(() => { const n = M.removeIo(draft, dir, id); if (n) toast(`ลบ ${x.name} และเงื่อนไขที่ใช้อีก ${n} ข้อ`); }) }, "ลบ"));
      }),
      list.length ? null : h("p", { class: "muted" }, dir === "in" ? "ยังไม่มี INPUT เลือกเซนเซอร์ที่คุณมี" : "ยังไม่มี OUTPUT เลือกสิ่งที่ต้องการสั่งงาน"),
      h("div", { class: "chips addio" }, Object.entries(types).map(([t, T]) => h("button", { type: "button", class: "chip", disabled: full, title: T.part, onclick: act(() => { const ok = dir === "in" ? M.addInput(draft, t) : M.addOutput(draft, t); if (!ok) toast("ขาที่ใช้กับอุปกรณ์นี้เต็มแล้ว", true); }) }, icon(T.icon, 18), T.name))));
  }
  function draw() { fill(el, group("in", "INPUT: สิ่งที่อ่านค่า", M.IN_TYPES, M.MAX_IN), group("out", "OUTPUT: สิ่งที่สั่งงาน", M.OUT_TYPES, M.MAX_OUT)); }
  draw();
  return { el, draw };
}

const UNITS = [["1", "วินาที"], ["60", "นาที"], ["3600", "ชั่วโมง"]];
/** ตัวแก้เงื่อนไข แสดงเป็นประโยค กดแก้ไขเพื่อเปิดแบบฟอร์มของข้อนั้น */
export function rulesEditor(draft, changed) {
  const el = h("div", { class: "rules" });
  let open = null;
  const redo = () => { draw(); changed(); };

  function condRow(r, key) {
    const c = r[key], chs = M.channels(draft), ch = chs.find((x) => x.id === c.in);
    return h("div", { class: "line" }, h("b", {}, key === "c1" || r.t != null ? (key === "c1" ? "และ" : "เฉพาะเมื่อ") : "เมื่อ"),
      sel("เซนเซอร์", chs.map((x) => [x.id, x.name]), c.in, (v) => { M.setCond(r, key, chs.find((x) => x.id === v)); redo(); }),
      ch?.words ? sel("สถานะ", ch.words.map((w, i) => [i, `คือ ${w}`]), c.v > 0.5 ? 1 : 0, (v) => { c.v = +v; redo(); })
        : [sel("เปรียบเทียบ", [["lt", "ต่ำกว่า"], ["gt", "สูงกว่า"]], c.op, (v) => { c.op = v; if (r.end != null && key === "c0") r.end = v === "lt" ? c.v + (ch.unit === "%" ? 15 : 2) : c.v - (ch.unit === "%" ? 15 : 2); redo(); }),
          num("ค่า", c.v, (v) => { c.v = v; redo(); }, ch?.unit, { step: "any", min: -55, max: 125 })],
      key === "c1" || r.t != null ? h("button", { type: "button", class: "ghost small", onclick: () => { if (key === "c0" && r.c1) { r.c0 = r.c1; delete r.c1; } else delete r[key]; redo(); } }, "เอาออก") : null);
  }
  function form(r) {
    const type = draft.out[r.out]?.type, water = M.isWater(type), chs = M.channels(draft), unit = (r.sec % 3600 === 0 ? 3600 : r.sec % 60 === 0 ? 60 : 1), c0 = chs.find((x) => x.id === r.c0?.in);
    const secs = () => h("span", { class: "num" }, num("ระยะเวลา", +(r.sec / unit).toFixed(2), (v) => { r.sec = v * unit; M.tidyRule(draft, r); redo(); }, null, { min: 1, step: "any" }),
      water ? "วินาที" : sel("หน่วยเวลา", UNITS, unit, (v) => { r.sec = Math.round(r.sec / unit) * +v; M.tidyRule(draft, r); redo(); }));
    const canEnd = r.t == null && r.c0 && r.c0.op !== "is";
    return h("div", { class: "ruleform" },
      r.t != null ? h("div", { class: "line" }, h("b", {}, "เวลา"), h("input", { type: "time", "aria-label": "เวลา", value: M.hm(r.t), onchange: (e) => { const [a, b] = e.target.value.split(":").map(Number); if (!Number.isNaN(a + b)) r.t = a * 60 + b; redo(); } }),
        h("div", { class: "days", role: "group", "aria-label": "วันที่ทำงาน" }, M.DAYS.map(([l, n, full]) => h("button", { type: "button", "aria-label": full, "aria-pressed": String(!!((r.days >> n) & 1)), onclick: () => { r.days ^= 1 << n; redo(); } }, l)))) : null,
      r.c0 ? condRow(r, "c0") : null, r.c1 ? condRow(r, "c1") : null,
      chs.length && !(r.c0 && r.c1) ? h("button", { type: "button", class: "linkbtn", onclick: () => { const k = r.c0 ? "c1" : "c0"; M.setCond(r, k, chs.find((x) => x.id !== r.c0?.in) || chs[0]); redo(); } }, r.t != null && !r.c0 ? "+ ทำเฉพาะเมื่อเซนเซอร์…" : "+ และอีกเงื่อนไข") : null,
      h("div", { class: "line" }, h("b", {}, "ให้เปิด"), sel("อุปกรณ์ที่สั่งงาน", M.entries(draft.out).map(([k, o]) => [k, o.name]), r.out, (v) => { r.out = v; M.tidyRule(draft, r); redo(); }),
        r.t == null && !water ? sel("เปิดแบบไหน", [["1", "ค้างไว้ตลอดเงื่อนไข"], ["", "ตามเวลาที่กำหนด"]], r.hold ? "1" : "", (v) => { if (v) { r.hold = true; if (canEnd && r.end == null) r.end = r.c0.op === "lt" ? r.c0.v + 5 : r.c0.v - 2; } else delete r.hold; redo(); }) : null,
        r.hold ? null : ["นาน", secs()]),
      canEnd ? h("div", { class: "line" }, h("b", {}, r.hold ? "ปิดเมื่อ" : "หยุดก่อนเมื่อ"), `${c0?.name || ""}ถึง`, num("ค่าที่ให้หยุด", r.end, (v) => { if (Number.isNaN(v) && !r.hold) delete r.end; else r.end = v; redo(); }, c0?.unit, { step: "any", min: -55, max: 125 }), r.hold ? null : h("small", { class: "muted" }, "เว้นว่างได้")) : null,
      r.t == null && !r.hold ? h("div", { class: "line" }, h("b", {}, "แล้วพัก"), num("เวลาพัก", r.gap, (v) => { r.gap = v; M.tidyRule(draft, r); redo(); }, "นาที", { min: 1, max: 1440 }), h("small", { class: "muted" }, "ก่อนทำซ้ำ ให้น้ำมีเวลาซึม")) : null);
  }
  function draw() {
    const list = M.entries(draft.rules), noOut = !M.entries(draft.out).length, full = list.length >= M.MAX_RULES;
    const add = (kind) => { const id = M.addRule(draft, kind); if (id) { open = id; redo(); el.querySelector(".rule:last-of-type .ruleform select, .rule:last-of-type .ruleform input")?.focus(); } };
    fill(el, list.length ? list.map(([id, r]) => {
      const t = M.describeRule(draft, r), isOpen = open === id;
      return h("article", { class: "rule" + (r.on ? "" : " dim") }, h("div", { class: "rulehead" },
        h("button", { type: "button", role: "switch", class: "switch", "aria-checked": String(r.on), "aria-label": `ใช้เงื่อนไข ${t.when}`, onclick: () => { r.on = !r.on; redo(); } }, h("i")),
        h("p", {}, h("b", {}, t.when), h("span", {}, t.then)),
        h("div", { class: "row" }, h("button", { type: "button", class: "ghost small", "aria-expanded": String(isOpen), onclick: () => { open = isOpen ? null : id; draw(); } }, isOpen ? "เสร็จ" : "แก้ไข"),
          h("button", { type: "button", class: "ghost small dangert", "aria-label": `ลบเงื่อนไข ${t.when}`, onclick: () => { delete draft.rules[id]; redo(); } }, "ลบ"))), isOpen ? form(r) : null);
    }) : h("p", { class: "muted" }, noOut ? "เพิ่ม OUTPUT ก่อน แล้วจึงตั้งเงื่อนไขได้" : "ยังไม่มีเงื่อนไข อุปกรณ์จะทำงานเมื่อคุณสั่งเท่านั้น"),
      h("div", { class: "row" }, h("button", { type: "button", class: "ghost", disabled: noOut || full || !M.channels(draft).length, onclick: () => add("sensor") }, icon("plus"), "เงื่อนไขจากเซนเซอร์"), h("button", { type: "button", class: "ghost", disabled: noOut || full, onclick: () => add("time") }, icon("clock"), "ตั้งเวลา")));
  }
  draw();
  return { el, draw };
}
