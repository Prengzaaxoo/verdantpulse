import { h, keep, icon, run, field, dialog, confirmBox, toast, fmt } from "../ui.js";
import { S, MODES, isOnline, now, select, editDevice, deleteDevice, mainChannel, tankState } from "../store.js";
import { showValue } from "../model.js";

function deviceForm(title, init, submitLabel, job) {
  const name = h("input", { required: true, maxlength: 40, value: init.name || "", placeholder: "เช่น แปลงผักสลัด" });
  const plant = h("input", { maxlength: 40, value: init.plant || "", placeholder: "เช่น ผักสลัด" });
  const place = h("input", { maxlength: 60, value: init.place || "", placeholder: "เช่น หลังบ้าน" });
  const form = h("form", { id: "devform", onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    const r = await run(e.submitter, () => job({ name: name.value.trim(), plant: plant.value.trim(), place: place.value.trim() }));
    if (r) d.close();
  } }, field("ชื่ออุปกรณ์", name), field("ต้นไม้ที่ปลูก", plant), field("ตำแหน่ง", place));
  const d = dialog(title, form, (close) => [h("button", { type: "button", class: "ghost", onclick: () => close() }, "ยกเลิก"), h("button", { class: "primary", type: "submit", form: "devform" }, submitLabel)]);
}

/** ตัวเลือกอุปกรณ์สำหรับหน้าแผนและประวัติ แสดงเมื่อมีมากกว่าหนึ่งตัว */
export function devicePicker() {
  const ids = S.ids?.includes(S.current) ? S.ids.filter((i) => S.devices[i]) : [];
  if (ids.length < 2) return null;
  const s = h("select", { class: "pick", "aria-label": "เลือกอุปกรณ์", onchange: (e) => select(e.target.value) }, ids.map((i) => h("option", { value: i }, S.devices[i].meta.name)));
  s.value = S.current;
  return s;
}

export function emptyGarden() {
  return h("div", { class: "wrap band empty" }, icon("leaf", 56), h("h1", {}, "เริ่มสวนแรกของคุณ"), h("p", {}, "เสียบ ESP32 เข้าคอมพิวเตอร์ เลือกเซนเซอร์และอุปกรณ์ที่ต่อไว้ แล้วอัปโหลดจากหน้านี้ได้เลย"), h("a", { class: "primary", href: "#/setup" }, icon("usb"), "ติดตั้ง ESP32"));
}

/** ค่าหลักสำหรับแสดงย่อ: {name, value, fill} */
export function main(d) {
  const c = mainChannel(d), v = c && d.state?.v?.[c.id];
  return { name: c?.name || "ไม่มีเซนเซอร์", value: c ? showValue(c, v) : "–", fill: c?.unit === "%" && v != null ? Math.round(v) : 0 };
}

export function devices() {
  const list = h("div", { class: "devs" });
  const el = h("div", { class: "wrap band" }, h("header", { class: "sec-head" }, h("div", {}, h("h1", {}, "อุปกรณ์"), h("p", { class: "muted" }, "ESP32 หนึ่งตัวต่อหนึ่งอุปกรณ์")), h("a", { class: "primary", href: "#/setup" }, icon("plus"), "เพิ่ม ESP32")), list);
  return { el, update() {
    const t = now(), ids = S.ids || [];
    keep(list, [S.ids === null, ids.map((i) => { const d = S.devices[i]; return d && [i, d.meta, isOnline(d), d.control.mode, d.setup.in, main(d), tankState(d), isOnline(d) ? 0 : Math.floor((t - (d.state?.lastSeen || 0)) / 6e4)]; })], () =>
      S.ids === null ? h("p", { class: "muted" }, "กำลังโหลด") : !ids.length ? h("p", { class: "muted" }, "ยังไม่มีอุปกรณ์ กด เพิ่ม ESP32 เพื่อเริ่ม") : ids.filter((i) => S.devices[i]).map((id) => {
        const d = S.devices[id], on = isOnline(d), s = d.state, m = main(d);
        return h("article", { class: "dev" },
          h("div", { class: "dev-soil" }, h("span", { style: `height:${m.fill}%` }), h("b", {}, m.value), h("small", {}, m.name)),
          h("div", { class: "dev-main" }, h("h2", {}, d.meta.name), h("p", { class: "muted" }, [d.meta.plant, d.meta.place, id].filter(Boolean).join(" · ")),
            h("p", { class: "dev-stat" }, h("span", { class: "online " + (on ? "yes" : "no") }, on ? "ออนไลน์" : s?.lastSeen ? `ออฟไลน์ ${fmt.ago(t - s.lastSeen)}` : "รอเชื่อมต่อครั้งแรก"), h("span", {}, `โหมด${MODES[d.control.mode].name}`), on && tankState(d) === false && h("span", { class: "warnt" }, "น้ำในถังหมด"))),
          h("div", { class: "dev-act" },
            h("button", { class: "primary", onclick: () => { select(id); location.hash = "#/"; } }, "ควบคุม"),
            h("button", { class: "ghost", onclick: () => deviceForm("แก้ข้อมูลอุปกรณ์", d.meta, "บันทึก", async (v) => { await editDevice(id, v); toast("บันทึกแล้ว"); return true; }) }, "แก้ชื่อ"),
            h("a", { class: "ghost", href: `#/setup/${id}` }, "INPUT / OUTPUT และ USB"),
            h("button", { class: "ghost dangert", onclick: async (e) => { const b = e.currentTarget; if (await confirmBox("ลบอุปกรณ์", `ลบ ${d.meta.name} พร้อมประวัติทั้งหมด กู้คืนไม่ได้`, "ลบถาวร")) run(b, () => deleteDevice(id, d.meta), "ลบอุปกรณ์แล้ว"); } }, "ลบ")));
      }));
  } };
}
