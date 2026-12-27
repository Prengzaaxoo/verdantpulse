import { channels, cloneSetup, entries } from "./model.js";
// สถานะกลางของแอป และคำสั่งทั้งหมดที่เขียนลงฐานข้อมูล
export const ONLINE_MS = 50000;      // ESP32 ส่งสถานะทุก 15 วินาที เงียบเกินนี้ถือว่าออฟไลน์
export const ACK_WAIT_MS = 15000;
export const MODES = {
  auto: { name: "อัตโนมัติ", hint: "ทำงานเองตามเงื่อนไขที่คุณตั้งไว้" },
  manual: { name: "สั่งเอง", hint: "ทำงานเฉพาะเมื่อคุณกดปุ่ม" },
  off: { name: "หยุดทั้งหมด", hint: "ปิดทุกอุปกรณ์ และไม่รับคำสั่ง" },
};
export const RESULTS = {
  started: "ESP32 เปิดให้แล้ว", stopped: "ESP32 ปิดให้แล้ว", busy: "กำลังทำงานอยู่แล้ว",
  expired: "คำสั่งหมดอายุก่อนถึงอุปกรณ์ จึงไม่ได้ทำงาน", blocked_tank: "น้ำในถังไม่พอ ESP32 จึงไม่เปิดปั๊ม",
  blocked_off: "อุปกรณ์อยู่ในโหมดหยุดทั้งหมด", no_output: "ESP32 ไม่มี OUTPUT ช่องนี้",
};
export const SRC = { manual: "สั่งเอง", rule: "ตามเซนเซอร์", time: "ตามเวลา" };
export const END = { done: "ครบเวลา", end: "ถึงค่าที่ตั้ง", stopped: "กดหยุด", tank: "น้ำในถังหมด", mode: "เปลี่ยนโหมดหรือเงื่อนไข", sensor: "อ่านเซนเซอร์ไม่ได้" };

export const S = {
  be: null, ready: false, user: null, profile: null, status: null, isAdmin: false,
  settings: { signupOpen: true, notice: "" }, ids: null, devices: {}, current: null, profileError: null, pending: {},
};

const subs = new Set();
export const onChange = (f) => (subs.add(f), () => subs.delete(f));
let queued = false;
export function emit() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; subs.forEach((f) => f()); });
}

let userOffs = [];
const devOffs = {};
let pendingName = null, creatingProfile = false;

/** ฐานข้อมูลไม่เก็บอ็อบเจกต์ว่าง เติมให้ครบเพื่อให้หน้าเว็บไม่ต้องเช็กซ้ำ */
export const tidy = (d) => ({ ...d, setup: cloneSetup(d.setup) });

/** ช่องหลักที่ใช้แสดงตัวใหญ่: ความชื้นดินก่อน ถ้าไม่มีใช้ช่องแรก */
export const mainChannel = (d) => { const c = channels(d.setup); return c.find((x) => x.type === "soil") || c[0] || null; };
/** true = มีน้ำ, false = น้ำหมด, null = ไม่มีลูกลอยหรือยังไม่มีค่า */
export function tankState(d) {
  const f = entries(d.setup.in).filter(([, x]) => x.type === "float").map(([k]) => d.state?.v?.[k]).filter((v) => v != null);
  return f.length ? f.every((v) => v > 0.5) : null;
}
export const synced = (d) => d.state?.rev === d.control.rev;
/** เรื่องที่เจ้าของควรรู้ เฉพาะตอนออนไลน์ */
export function troubles(d) {
  if (!isOnline(d)) return [];
  const out = [];
  if (tankState(d) === false) out.push("น้ำในถังหมด ESP32 ล็อกปั๊มไว้จนกว่าจะเติมน้ำ");
  if (d.state.error) out.push(`ESP32 ไม่รับการตั้งค่าล่าสุด (${d.state.error}) และยังใช้ชุดเดิมอยู่`);
  if (synced(d)) for (const c of channels(d.setup)) if (d.state.v?.[c.id] == null && !c.hum) out.push(`อ่านค่า ${c.name} ไม่ได้ ตรวจสายเซนเซอร์ เงื่อนไขที่ใช้ค่านี้จะไม่ทำงาน`);
  return out;
}

function watchDevice(id) {
  if (devOffs[id]) return;
  devOffs[id] = S.be.watch(`devices/${id}`, (v) => {
    if (v?.meta && v?.control) S.devices[id] = tidy(v); else delete S.devices[id];
    emit();
  }, () => { delete S.devices[id]; unwatchDevice(id); emit(); });
}
function unwatchDevice(id) { devOffs[id]?.(); delete devOffs[id]; }

function reset() {
  userOffs.forEach((f) => f()); userOffs = [];
  Object.keys(devOffs).forEach(unwatchDevice);
  Object.assign(S, { user: null, profile: null, status: null, isAdmin: false, ids: null, devices: {}, current: null, profileError: null, pending: {} });
}

export function start(be) {
  S.be = be;
  be.watch("settings", (v) => { S.settings = { signupOpen: v?.signupOpen !== false, notice: v?.notice || "" }; emit(); });
  be.onAuth((u) => {
    if (u && S.user?.uid === u.uid) return;
    reset();
    S.ready = true;
    S.user = u;
    if (u) enter(u);
    emit();
  });
}

function enter(u) {
  const { be } = S;
  let seen = false, statusKnown = false, listing = false;
  const listDevices = () => {
    if (listing || !S.profile || !statusKnown || S.status === "suspended") return;
    listing = true;
    userOffs.push(be.watch(`userDevices/${u.uid}`, (v) => {
      S.ids = Object.keys(v || {});
      for (const id of S.ids) watchDevice(id);
      for (const id of Object.keys(devOffs)) if (!S.ids.includes(id) && id !== S.current) { unwatchDevice(id); delete S.devices[id]; }
      if (!S.current || (!S.ids.includes(S.current) && !S.isAdmin)) {
        const saved = localStorage.getItem("vp-current");
        S.current = S.ids.includes(saved) ? saved : S.ids[0] || null;
      }
      emit();
    }, () => { listing = false; }));
  };
  userOffs.push(be.watch(`userStatus/${u.uid}`, (v) => {
    S.status = v || "active"; statusKnown = true;
    if (S.status === "suspended") { Object.keys(devOffs).forEach(unwatchDevice); S.devices = {}; S.ids = null; listing = false; }
    listDevices(); emit();
  }));
  userOffs.push(be.watch(`admins/${u.uid}`, (v) => { S.isAdmin = v === true; emit(); }));
  userOffs.push(be.watch(`users/${u.uid}`, async (v) => {
    if (v?.createdAt) {
      S.profile = v; S.profileError = null;
      if (!seen) { seen = true; be.update({ [`users/${u.uid}/lastLogin`]: be.TS }).catch(() => {}); }
      listDevices(); emit();
    } else if (!creatingProfile) {
      creatingProfile = true;
      try {
        await be.update({ [`users/${u.uid}`]: { name: (pendingName || u.name || u.email.split("@")[0]).slice(0, 60), email: u.email, createdAt: be.TS, lastLogin: be.TS } });
      } catch (e) { S.profileError = e; emit(); }
      creatingProfile = false;
    }
  }));
}

// ── ตัวช่วยอ่านค่า ────────────────────────────────────────────
export const now = () => S.be.now();
export const device = () => S.devices[S.current] || null;
export const isOnline = (d) => !!d?.state?.lastSeen && now() - d.state.lastSeen < ONLINE_MS;
export function select(id) {
  const prev = S.current;
  S.current = id;
  watchDevice(id);
  if (prev && prev !== id && !S.ids?.includes(prev)) { unwatchDevice(prev); delete S.devices[prev]; }
  if (S.ids?.includes(id)) localStorage.setItem("vp-current", id);
  emit();
}
/** สถานะคำสั่งล่าสุดของ OUTPUT หนึ่งช่อง: null | {state:'waiting'|'ok'|'bad'|'timeout', text} */
export function commandStatus(id, out) {
  const p = S.pending[id + out];
  if (!p) return null;
  const ack = S.devices[id]?.ack?.[out], age = now() - p.at;
  if (age > 60000) return null;
  if (ack?.id === p.id) return { result: ack.result, state: ["started", "stopped"].includes(ack.result) ? "ok" : "bad", text: RESULTS[ack.result] || ack.result };
  return age > ACK_WAIT_MS ? { state: "timeout", text: "ESP32 ยังไม่ตอบกลับ คำสั่งนี้จะหมดอายุเองใน 30 วินาทีหลังส่ง" } : { state: "waiting", text: "ส่งคำสั่งแล้ว กำลังรอ ESP32 ยืนยัน" };
}

// ── คำสั่ง ───────────────────────────────────────────────────
const logEntry = (action, detail = "") => ({ [`logs/${S.be.key()}`]: { t: S.be.TS, uid: S.user.uid, action, detail: String(detail).slice(0, 200) } });
const nameOf = (id) => S.devices[id]?.meta?.name || id;

export async function signUp(name, email, pw) {
  pendingName = name;
  try { await S.be.signUp(name, email, pw); } finally { setTimeout(() => { pendingName = null; }, 8000); }
}
export const rename = (name) => S.be.update({ [`users/${S.user.uid}/name`]: name });

export async function sendCommand(id, out, on, sec = 0) {
  const cmd = { id: "c" + rand(10, LOW), on, sec, at: S.be.TS, by: S.user.uid }, k = id + out;
  S.pending[k] = { id: cmd.id, at: now() };
  emit();
  const name = S.devices[id]?.setup.out[out]?.name || out;
  try {
    await S.be.update({ [`devices/${id}/control/cmd/${out}`]: cmd, ...logEntry(on ? "สั่งเปิด" : "สั่งปิด", `${nameOf(id)}: ${name}${on && sec ? ` ${sec} วินาที` : ""}`) });
  } catch (e) { delete S.pending[k]; emit(); throw e; }
}
export function setMode(id, mode) {
  return S.be.update({ [`devices/${id}/control/mode`]: mode, ...logEntry("เปลี่ยนโหมด", `${nameOf(id)}: ${MODES[mode].name}`) });
}
/** บันทึก INPUT / OUTPUT / เงื่อนไข พร้อมเลขชุดใหม่ให้ ESP32 รู้ว่าต้องโหลด คืนเลขชุด */
export async function saveSetup(id, setup, what = "แก้เงื่อนไข") {
  const rev = (S.devices[id]?.control.rev || 0) + 1;
  await S.be.update({ [`devices/${id}/setup`]: setup, [`devices/${id}/control/rev`]: rev, ...logEntry(what, nameOf(id)) });
  return rev;
}

const rand = (n, chars) => { const a = crypto.getRandomValues(new Uint32Array(n)); return [...a].map((x) => chars[x % chars.length]).join(""); };
const LOW = "abcdefghjkmnpqrstuvwxyz23456789";
async function newKey(id) {
  const email = `${id}-${rand(6, LOW)}@device.example.com`, password = rand(24, LOW + "ABCDEFGHJKMNPQRSTUVWXYZ");
  return { email, password, uid: await S.be.createDeviceAccount(email, password) };
}
/** สร้างอุปกรณ์พร้อมรหัสของตัวเอง รหัสใช้ครั้งเดียวเพื่อส่งเข้า ESP32 ทางสาย USB */
export async function addDevice({ name, place, plant }, setup, mode = "auto") {
  const id = "vp-" + rand(8, LOW), key = await newKey(id), uid = S.user.uid;
  await S.be.update({
    [`devices/${id}`]: { meta: { name, place, plant, owner: uid, deviceUid: key.uid, createdAt: S.be.TS }, control: { mode, rev: 1 }, setup },
    [`userDevices/${uid}/${id}`]: true,
    ...logEntry("เพิ่มอุปกรณ์", `${name} (${id})`),
  });
  return { id, rev: 1, ...key };
}
export async function reissueKey(id) {
  const key = await newKey(id);
  await S.be.update({ [`devices/${id}/meta/deviceUid`]: key.uid, ...logEntry("ออกรหัส ESP32 ใหม่", nameOf(id)) });
  return { id, ...key };
}
export function editDevice(id, { name, place, plant }) {
  const m = `devices/${id}/meta/`;
  return S.be.update({ [m + "name"]: name, [m + "place"]: place, [m + "plant"]: plant, ...logEntry("แก้ข้อมูลอุปกรณ์", name) });
}
export async function deleteDevice(id, meta) {
  if (S.current === id) S.current = S.ids?.find((x) => x !== id) || null;
  await S.be.update({ [`devices/${id}`]: null, [`history/${id}`]: null, [`events/${id}`]: null, [`userDevices/${meta.owner}/${id}`]: null, ...logEntry("ลบอุปกรณ์", `${meta.name} (${id})`) });
}

// ── แอดมิน ──────────────────────────────────────────────────
export const setSuspended = (uid, email, yes) => S.be.update({ [`userStatus/${uid}`]: yes ? "suspended" : "active", ...logEntry(yes ? "ระงับสมาชิก" : "คืนสิทธิ์สมาชิก", email) });
export const setAdmin = (uid, email, yes) => S.be.update({ [`admins/${uid}`]: yes ? true : null, ...logEntry(yes ? "แต่งตั้งแอดมิน" : "ถอนสิทธิ์แอดมิน", email) });
export const saveSettings = (s) => S.be.update({ "settings/signupOpen": s.signupOpen, "settings/notice": s.notice, ...logEntry("แก้ตั้งค่าระบบ", s.signupOpen ? "เปิดรับสมัคร" : "ปิดรับสมัคร") });
export const clearLogs = (keys) => S.be.update(Object.fromEntries(keys.map((k) => [`logs/${k}`, null])));
