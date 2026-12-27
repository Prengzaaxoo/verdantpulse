// ผังขา ESP32 DevKit 30 ขา ไฮไลต์ขาที่ใช้ และตารางต่อสาย
import { h } from "./ui.js";
import { entries, IN_TYPES, pinName, boardLabel, isWater } from "./model.js";
const NS = "http://www.w3.org/2000/svg";
const LEFT = ["EN", 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, "GND", "VIN"], RIGHT = [23, 22, "TX0", "RX0", 21, 19, 18, 5, 17, 16, 4, 2, 15, "GND", "3V3"];
const s = (t, a, x) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (x != null) e.textContent = x; return e; };
const short = (t) => { const c = [...new Intl.Segmenter("th", { granularity: "grapheme" }).segment(t)].map((x) => x.segment); return c.length > 13 ? c.slice(0, 12).join("") + "…" : t; };

export function boardMap(setup) {
  const use = {};
  for (const [dir, o] of [["in", setup.in], ["out", setup.out]]) for (const [, x] of entries(o)) use[x.pin] = { dir, name: x.name };
  const svg = s("svg", { viewBox: "0 0 440 400", role: "img", "aria-label": "ผังขาบนบอร์ด ESP32 รายละเอียดอยู่ในตารางต่อสาย", class: "board" });
  svg.append(s("rect", { x: 140, y: 8, width: 160, height: 384, rx: 12, class: "pcb" }), s("rect", { x: 190, y: 22, width: 60, height: 92, rx: 4, class: "can" }), s("text", { x: 220, y: 73, "text-anchor": "middle", class: "canlabel" }, "ESP32"), s("rect", { x: 200, y: 366, width: 40, height: 30, rx: 4, class: "usbport" }), s("text", { x: 220, y: 358, "text-anchor": "middle", class: "pinlabel" }, "USB"));
  const side = (list, left) => list.forEach((p, i) => {
    const y = 32 + i * 24, u = use[p], x = left ? 152 : 288, power = typeof p === "string";
    svg.append(s("circle", { cx: x, cy: y, r: 5.5, class: "pin" + (u ? " " + u.dir : power && /GND|3V3|VIN/.test(p) ? " pwr" : "") }), s("text", { x: left ? 162 : 278, y: y + 4, "text-anchor": left ? "start" : "end", class: "pinlabel" }, power ? p : boardLabel(p)));
    if (u) svg.append(s("path", { d: left ? `M146 ${y}H128` : `M294 ${y}H312`, class: "wire " + u.dir }), s("text", { x: left ? 124 : 316, y: y + 5, "text-anchor": left ? "end" : "start", class: "wirename" }, short(u.name)));
  });
  side(LEFT, true); side(RIGHT, false);
  return svg;
}
/** ตารางบอกว่าสายไหนไปขาไหน */
export function wiring(setup) {
  const rows = [];
  for (const [, x] of entries(setup.in)) {
    const T = IN_TYPES[x.type], g = pinName(x.pin);
    rows.push([x.name, T.kind === "digital" && x.type !== "pir" ? (x.low ? `ขาหนึ่งเข้า ${g} อีกขาเข้า GND` : `ขาหนึ่งเข้า ${g} อีกขาเข้า 3V3`) : `สัญญาณเข้า ${g} · ไฟเข้า ${x.type === "pir" ? "VIN (5V)" : "3V3"} · GND เข้า GND`]);
  }
  for (const [, x] of entries(setup.out)) rows.push([x.name, `IN ของรีเลย์เข้า ${pinName(x.pin)} · GND เข้า GND${isWater(x.type) ? " · แยกไฟเลี้ยงออกจาก ESP32" : ""}`]);
  return h("dl", { class: "wiring" }, rows.map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b))));
}
