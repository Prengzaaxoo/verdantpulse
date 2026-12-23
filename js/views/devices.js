import { h, keep, icon, run, field, dialog, confirmBox, toast, fmt } from "../ui.js";
import { S, MODES, isOnline, now, select, addDevice, editDevice, reissueKey, deleteDevice } from "../store.js";
import { firebaseConfig } from "../config.js";

function deviceForm(title, init, submitLabel, job) {
  const name = h("input", { required: true, maxlength: 40, value: init.name || "", placeholder: "เช่น แปลงผักสลัด" });
  const plant = h("input", { maxlength: 40, value: init.plant || "", placeholder: "เช่น ผักสลัด" });
  const place = h("input", { maxlength: 60, value: init.place || "", placeholder: "เช่น หลังบ้าน" });
  const form = h("form", { id: "devform", onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    const r = await run(e.submitter, () => job({ name: name.value.trim(), plant: plant.value.trim(), place: place.value.trim() }));
    if (r) { d.close(); if (r.password) showKey(r); }
  } }, field("ชื่ออุปกรณ์", name), field("ต้นไม้ที่ปลูก", plant), field("ตำแหน่ง", place));
  const d = dialog(title, form, (close) => [h("button", { type: "button", class: "ghost", onclick: () => close() }, "ยกเลิก"), h("button", { class: "primary", type: "submit", form: "devform" }, submitLabel)]);
}

function showKey(k) {
  const q = (s) => JSON.stringify(String(s));
  const code = `#pragma once
// ข้อมูล Wi-Fi ของคุณ
#define WIFI_SSID       "ชื่อ-WiFi"
#define WIFI_PASSWORD   "รหัส-WiFi"

// ข้อมูลอุปกรณ์จาก VerdantPulse
#define DEVICE_ID       ${q(k.id)}
#define DEVICE_EMAIL    ${q(k.email)}
#define DEVICE_PASSWORD ${q(k.password)}

// ข้อมูล Firebase
#define FIREBASE_API_KEY ${q(firebaseConfig.apiKey || "ใส่-apiKey")}
#define FIREBASE_DB_URL  ${q((firebaseConfig.databaseURL || "https://ชื่อโปรเจกต์.firebaseio.com").replace(/\/$/, ""))}
`;
  dialog("รหัสสำหรับ ESP32", h("div", {},
    h("p", {}, "วางโค้ดนี้ในไฟล์ firmware/VerdantPulse/secrets.h แล้วใส่ชื่อและรหัส Wi-Fi ของคุณ"),
    h("p", { class: "alert" }, icon("warn"), "รหัสนี้แสดงครั้งเดียว ถ้าหายให้กด ออกรหัสใหม่ และห้ามนำ secrets.h ขึ้น GitHub"),
    h("pre", { tabindex: "0" }, code)), (close) => [
    h("button", { class: "ghost", onclick: () => close() }, "เก็บรหัสแล้ว ปิด"),
    h("button", { class: "primary", onclick: async () => { try { await navigator.clipboard.writeText(code); toast("คัดลอกแล้ว"); } catch { toast("คัดลอกไม่ได้ เลือกข้อความแล้วคัดลอกเอง", true); } } }, "คัดลอกโค้ด"),
  ]);
}
const openAdd = () => deviceForm("เพิ่มอุปกรณ์", {}, "เพิ่มและรับรหัส", async (v) => { const k = await addDevice(v); select(k.id); return k; });

/** ตัวเลือกอุปกรณ์สำหรับหน้าแผนและประวัติ แสดงเมื่อมีมากกว่าหนึ่งตัว */
export function devicePicker() {
  const ids = S.ids?.includes(S.current) ? S.ids.filter((i) => S.devices[i]) : [];
  if (ids.length < 2) return null;
  const s = h("select", { class: "pick", "aria-label": "เลือกอุปกรณ์", onchange: (e) => select(e.target.value) }, ids.map((i) => h("option", { value: i }, S.devices[i].meta.name)));
  s.value = S.current;
  return s;
}

export function emptyGarden() {
  return h("div", { class: "wrap band empty" }, icon("leaf", 56), h("h1", {}, "เริ่มสวนแรกของคุณ"), h("p", {}, "เพิ่มอุปกรณ์เพื่อรับรหัสไปใส่ใน ESP32 จากนั้นค่าจากเซนเซอร์จะขึ้นที่หน้านี้เอง"), h("button", { class: "primary", onclick: openAdd }, icon("plus"), "เพิ่มอุปกรณ์"));
}

export function devices() {
  const list = h("div", { class: "devs" });
  const el = h("div", { class: "wrap band" }, h("header", { class: "sec-head" }, h("div", {}, h("h1", {}, "อุปกรณ์"), h("p", { class: "muted" }, "ESP32 หนึ่งตัวต่อหนึ่งอุปกรณ์ แต่ละตัวมีรหัสของตัวเอง")), h("button", { class: "primary", onclick: openAdd }, icon("plus"), "เพิ่มอุปกรณ์")), list);
  return { el, update() {
    const t = now(), ids = S.ids || [];
    keep(list, [S.ids === null, ids.map((i) => { const d = S.devices[i]; return d && [i, d.meta, isOnline(d), d.control.config.mode, d.state && Math.round(d.state.soil), d.state?.tankOk, isOnline(d) ? 0 : Math.floor((t - (d.state?.lastSeen || 0)) / 6e4)]; })], () =>
      S.ids === null ? h("p", { class: "muted" }, "กำลังโหลด") : !ids.length ? h("p", { class: "muted" }, "ยังไม่มีอุปกรณ์ กด เพิ่มอุปกรณ์ เพื่อเริ่ม") : ids.filter((i) => S.devices[i]).map((id) => {
        const d = S.devices[id], on = isOnline(d), s = d.state;
        return h("article", { class: "dev" },
          h("div", { class: "dev-soil" }, h("span", { style: `height:${s?.soil ?? 0}%` }), h("b", {}, s?.soil == null ? "–" : Math.round(s.soil) + "%"), h("small", {}, "ดิน")),
          h("div", { class: "dev-main" }, h("h2", {}, d.meta.name), h("p", { class: "muted" }, [d.meta.plant, d.meta.place, id].filter(Boolean).join(" · ")),
            h("p", { class: "dev-stat" }, h("span", { class: "online " + (on ? "yes" : "no") }, on ? "ออนไลน์" : s?.lastSeen ? `ออฟไลน์ ${fmt.ago(t - s.lastSeen)}` : "รอเชื่อมต่อครั้งแรก"), h("span", {}, `โหมด${MODES[d.control.config.mode].name}`), s?.tankOk === false && h("span", { class: "warnt" }, "น้ำในถังใกล้หมด"))),
          h("div", { class: "dev-act" },
            h("button", { class: "primary", onclick: () => { select(id); location.hash = "#/"; } }, "ควบคุม"),
            h("button", { class: "ghost", onclick: () => deviceForm("แก้ข้อมูลอุปกรณ์", d.meta, "บันทึก", async (v) => { await editDevice(id, v); toast("บันทึกแล้ว"); return true; }) }, "แก้ไข"),
            h("button", { class: "ghost", onclick: async (e) => { const b = e.currentTarget; if (await confirmBox("ออกรหัสใหม่", `ESP32 ที่ใช้รหัสเดิมของ ${d.meta.name} จะเชื่อมต่อไม่ได้จนกว่าจะใส่รหัสใหม่`, "ออกรหัสใหม่")) { const k = await run(b, () => reissueKey(id)); if (k) showKey(k); } } }, "ออกรหัสใหม่"),
            h("button", { class: "ghost dangert", onclick: async (e) => { const b = e.currentTarget; if (await confirmBox("ลบอุปกรณ์", `ลบ ${d.meta.name} พร้อมประวัติทั้งหมด กู้คืนไม่ได้`, "ลบถาวร")) run(b, () => deleteDevice(id, d.meta), "ลบอุปกรณ์แล้ว"); } }, "ลบ")));
      }));
  } };
}
