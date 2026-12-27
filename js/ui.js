// ตัวช่วยสร้างหน้าเว็บ ข้อความจากผู้ใช้ทุกชิ้นถูกใส่เป็น text node เท่านั้น จึงแทรกโค้ดไม่ได้
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" || k === "checked" || k === "disabled") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
}
export function fill(el, ...kids) { el.replaceChildren(); add(el, kids); return el; }
/** วาดใหม่เฉพาะเมื่อข้อมูลเปลี่ยน เพื่อไม่ให้โฟกัสหลุดระหว่างใช้งาน */
export function keep(el, key, render) {
  const k = JSON.stringify(key);
  if (el._k === k) return;
  el._k = k;
  fill(el, render());
}
export const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };

const PATHS = {
  drop: "M12 3c3.6 4.4 6 7.4 6 10.6A6 6 0 0 1 6 13.6C6 10.4 8.4 7.4 12 3Z",
  leaf: "M5 19c0-9 5-14 15-14 0 10-5 15-14 14M5 19c2-5 5-8 9-10",
  clock: "M12 7v5l3.5 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  hand: "M8 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6 7-3 0-4.5-1.5-6-4l-2-3.5c-.8-1.5 1-2.5 2-1.5l2 2",
  stop: "M7 7h10v10H7Z",
  bulb: "M9 18h6M10 21h4M8.5 15C6.5 13.5 6 11.7 6 10a6 6 0 0 1 12 0c0 1.7-.5 3.5-2.5 5Z",
  chart: "M4 19h16M5 15l4-5 4 3 6-8",
  chip: "M7 7h10v10H7ZM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  shield: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6Z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5",
  warn: "M12 4l9 16H3ZM12 10v4M12 17v.5",
  ok: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  temp: "M12 4a2 2 0 0 0-2 2v8.2a4 4 0 1 0 4 0V6a2 2 0 0 0-2-2ZM12 10v7",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4",
  wave: "M3 9c3-3 6 3 9 0s6-3 9 0M3 15c3-3 6 3 9 0s6-3 9 0",
  tank: "M6 4v15a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V4M6 11c2-1.5 4 1.5 6 0s4-1.5 6 0",
  eye: "M3 12c2.5-4 5.5-6 9-6s6.5 2 9 6c-2.5 4-5.5 6-9 6s-6.5-2-9-6ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
  fan: "M12 12c0-4 1-8 4-8s3 5-4 8Zm0 0c4 0 8 1 8 4s-5 3-8-4Zm0 0c0 4-1 8-4 8s-3-5 4-8Zm0 0c-4 0-8-1-8-4s5-3 8 4Z",
  plug: "M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0ZM12 16v5",
  usb: "M12 3v14M12 3l-2.5 3.5M12 3l2.5 3.5M12 20a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6ZM12 14l-5-3V8.5M12 11.5l5-3V6",
  up: "M12 19V6M6 12l6-6 6 6",
};
export function icon(name, size = 20) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "ico");
  const p = document.createElementNS(s.namespaceURI, "path");
  p.setAttribute("d", PATHS[name]); s.append(p);
  return s;
}

const ERR = {
  "auth/invalid-credential": "อีเมลหรือรหัสผ่านไม่ถูกต้อง", "auth/wrong-password": "อีเมลหรือรหัสผ่านไม่ถูกต้อง", "auth/user-not-found": "อีเมลหรือรหัสผ่านไม่ถูกต้อง",
  "auth/email-already-in-use": "อีเมลนี้สมัครไว้แล้ว ลองเข้าสู่ระบบแทน", "auth/invalid-email": "รูปแบบอีเมลไม่ถูกต้อง",
  "auth/weak-password": "รหัสผ่านสั้นหรือเดาง่ายเกินไป", "auth/too-many-requests": "ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่",
  "auth/network-request-failed": "เชื่อมต่ออินเทอร์เน็ตไม่ได้", "auth/user-disabled": "บัญชีนี้ถูกปิดใช้งาน",
  "auth/operation-not-allowed": "ยังไม่ได้เปิดการเข้าสู่ระบบด้วยอีเมลใน Firebase Console", "auth/configuration-not-found": "ยังไม่ได้เปิด Authentication ใน Firebase Console",
  "auth/unauthorized-domain": "โดเมนนี้ยังไม่อยู่ใน Authorized domains ของ Firebase", "PERMISSION_DENIED": "คุณไม่มีสิทธิ์ทำรายการนี้",
  "demo/no-email": "โหมดสาธิตส่งอีเมลไม่ได้ ต้องเชื่อมต่อ Firebase ก่อน", "demo/sample-account": "บัญชีตัวอย่างไม่มีรหัสผ่านให้เปลี่ยน ลองสมัครบัญชีใหม่ในโหมดสาธิต",
};
export function errText(e) {
  if (e?.thai) return e.thai;
  const c = e?.code || "", m = String(e?.message || e);
  return ERR[c] || (/permission[_ ]denied/i.test(c + m) ? ERR.PERMISSION_DENIED : `ทำรายการไม่สำเร็จ (${c || m})`);
}

const toasts = h("div", { class: "toasts", role: "status", "aria-live": "polite" });
document.body.append(toasts);
export function toast(msg, bad = false) {
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, icon(bad ? "warn" : "ok"), msg);
  toasts.append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3200);
}
/** เรียกงาน async พร้อมปิดปุ่มระหว่างรอ และแจ้งผล */
export async function run(btn, job, done) {
  if (btn) btn.disabled = true;
  try { const r = await job(); if (done) toast(done); return r ?? true; }
  catch (e) { console.warn(e); toast(errText(e), true); return false; }
  finally { if (btn) btn.disabled = false; }
}

let uid = 0;
export function field(label, input, hint) {
  input.id ||= "f" + ++uid;
  const kids = [h("label", { for: input.id }, label), input];
  if (hint) { const id = input.id + "h"; input.setAttribute("aria-describedby", id); kids.push(h("small", { id }, hint)); }
  return h("div", { class: "field" }, kids);
}
export function dialog(title, body, actions) {
  const d = h("dialog", { "aria-label": title }, h("h2", {}, title), body, h("div", { class: "actions" }, actions((v) => { d.close(); return v; })));
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
export const confirmBox = (title, msg, yes, danger = true) => new Promise((res) => {
  const d = dialog(title, h("p", {}, msg), (close) => [
    h("button", { class: "ghost", onclick: () => close() }, "ยกเลิก"),
    h("button", { class: danger ? "danger" : "primary", onclick: () => { res(true); close(); } }, yes),
  ]);
  d.addEventListener("close", () => res(false));
});

const dt = (o) => new Intl.DateTimeFormat("th-TH", o);
const F = { time: dt({ hour: "2-digit", minute: "2-digit" }), day: dt({ day: "numeric", month: "short" }), full: dt({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), date: dt({ day: "numeric", month: "short", year: "numeric" }) };
export const fmt = {
  time: (t) => F.time.format(t), day: (t) => F.day.format(t), full: (t) => F.full.format(t), date: (t) => F.date.format(t),
  num: (v, d = 1) => (v == null ? "–" : Number(v).toFixed(d)),
  ago(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 10) return "เมื่อครู่";
    if (s < 60) return `${s} วินาทีก่อน`;
    if (s < 3600) return `${Math.floor(s / 60)} นาทีก่อน`;
    if (s < 86400) return `${Math.floor(s / 3600)} ชั่วโมงก่อน`;
    return `${Math.floor(s / 86400)} วันก่อน`;
  },
  hm: (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
};
