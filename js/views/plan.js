// หน้าเงื่อนไข: เมื่อเซนเซอร์ถึงค่า หรือถึงเวลา ให้ทำอะไร
import { h, fill, keep, icon, run, toast } from "../ui.js";
import { S, device, saveSetup, isOnline } from "../store.js";
import { cloneSetup, problems } from "../model.js";
import { rulesEditor } from "./editor.js";
import { emptyGarden, devicePicker } from "./devices.js";

export function plan() {
  const el = h("div"), bar = h("div", { class: "savebar row" }), note = h("div");
  let id = null, draft = null, saved = "", rev = 0;
  const now = () => JSON.stringify(draft.rules), dirty = () => now() !== saved;

  function load(d) { draft = cloneSetup(d.setup); saved = now(); rev = d.control.rev; }
  function paintBar() {
    fill(bar, h("button", { type: "button", class: "primary", disabled: !dirty(), onclick: async (e) => {
      const next = { ...cloneSetup(device().setup), rules: cloneSetup(draft).rules }, bad = problems(next);
      if (bad.length) return toast(bad[0], true);
      if (await run(e.currentTarget, () => saveSetup(id, next), isOnline(device()) ? "บันทึกแล้ว ESP32 จะรับไปใช้ในไม่กี่วินาที" : "บันทึกแล้ว ESP32 จะรับไปใช้เมื่อออนไลน์")) { saved = now(); rev = device()?.control.rev; paintBar(); }
    } }, dirty() ? "บันทึกเงื่อนไข" : "บันทึกแล้ว"), dirty() ? h("button", { type: "button", class: "ghost", onclick: () => { load(device()); el._k = null; update(); } }, "ยกเลิกการแก้ไข") : null);
  }
  function build(d) {
    paintBar();
    return h("div", { class: "wrap band plan" },
      h("header", { class: "sec-head" }, h("div", {}, h("h1", {}, "เงื่อนไข"), h("p", { class: "muted" }, `สำหรับ ${d.meta.name} · ESP32 จำเงื่อนไขไว้ในตัว และทำงานต่อได้แม้อินเทอร์เน็ตหลุด`)), devicePicker()),
      note, rulesEditor(draft, paintBar).el, h("p", { class: "block" }, h("a", { href: `#/setup/${id}` }, "เพิ่มหรือเปลี่ยน INPUT และ OUTPUT")), bar);
  }
  function update() {
    const d = device();
    if (!d) return S.ids === null ? keep(el, "l", () => h("p", { class: "loading" }, "กำลังโหลด")) : keep(el, "e", () => emptyGarden());
    if (id !== S.current) { id = S.current; load(d); el._k = null; }
    else if (d.control.rev !== rev) {              // มีการแก้จากที่อื่น
      if (dirty()) { const r = draft.rules; load(d); draft.rules = r; } else load(d);
      el._k = null;
    }
    keep(note, d.control.mode, () => d.control.mode === "auto" ? [] : h("p", { class: "alert" }, icon("warn"), "ตอนนี้ไม่ได้อยู่ในโหมดอัตโนมัติ เงื่อนไขจึงยังไม่ทำงาน เปลี่ยนโหมดได้ที่หน้าสวนของฉัน"));
    keep(el, [id, d.meta.name, Object.keys(S.devices).length], () => build(d));
  }
  return { el, update };
}
