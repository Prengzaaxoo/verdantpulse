// ESP32 จำลอง: ใช้ทดสอบ Firebase จริงโดยยังไม่ต้องมีบอร์ด (Node.js 20 ขึ้นไป ไม่ต้องติดตั้งอะไรเพิ่ม)
//   node tools/virtual-esp32.mjs            อ่านค่าจาก firmware/VerdantPulse/secrets.h
//   node tools/virtual-esp32.mjs ไฟล์.h      อ่านค่าจากไฟล์อื่น
import { readFileSync } from "node:fs";
const file = process.argv[2] || new URL("../firmware/VerdantPulse/secrets.h", import.meta.url);
const src = readFileSync(file, "utf8");
const def = (k) => { const m = src.match(new RegExp(`#define\\s+${k}\\s+("(?:[^"\\\\]|\\\\.)*")`)); if (!m) throw new Error(`ไม่พบ ${k} ใน secrets.h`); return JSON.parse(m[1]); };
const ID = def("DEVICE_ID"), DB = def("FIREBASE_DB_URL"), KEY = def("FIREBASE_API_KEY");
const AUTH = process.env.AUTH_EMULATOR ? `${process.env.AUTH_EMULATOR}/identitytoolkit.googleapis.com` : "https://identitytoolkit.googleapis.com";
const NS = process.env.DB_NS ? `&ns=${process.env.DB_NS}` : "";
const TS = { ".sv": "timestamp" };

let token = "", tokenAt = 0;
async function signIn() {
  const r = await fetch(`${AUTH}/v1/accounts:signInWithPassword?key=${KEY}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: def("DEVICE_EMAIL"), password: def("DEVICE_PASSWORD"), returnSecureToken: true }) });
  const j = await r.json();
  if (!r.ok) throw new Error("เข้าสู่ระบบไม่สำเร็จ: " + j.error?.message);
  token = j.idToken; tokenAt = Date.now();
  console.log("เข้าสู่ระบบแล้ว:", ID);
}
async function fb(method, path, body) {
  const r = await fetch(`${DB}/${path}.json?auth=${token}${NS}`, { method, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${await r.text()}`);
  return r.json();
}

let soil = 42, pump = null, last = null, lastWater = 0, seq = 0, slot = 0, stateAt = 0;
const boot = Date.now(), r1 = (v) => Math.round(v * 10) / 10;
async function stop(end) {
  const e = { t: Date.now(), src: pump.src, end, sec: Math.round((Date.now() - pump.at) / 1000), before: Math.round(pump.before), after: Math.round(soil) };
  pump = null; stateAt = 0; console.log("ปั๊มปิด:", end);
  await fb("PUT", `events/${ID}/e${String(seq++ % 200).padStart(3, "0")}`, e);
}
function start(source, sec) { pump = { src: source, at: Date.now(), until: Date.now() + sec * 1000, before: soil }; lastWater = Date.now(); stateAt = 0; console.log(`ปั๊มเปิด: ${source} ${sec} วินาที`); }

async function step() {
  if (Date.now() - tokenAt > 50 * 60000) await signIn();
  const { config: c, command: k } = await fb("GET", `devices/${ID}/control`);
  let ack = null;
  if (k && k.id !== last) {
    last = k.id;
    if (k.action === "stop") { if (pump) await stop("stopped"); ack = "stopped"; }
    else if (Date.now() - k.at > 30000) ack = "expired";
    else if (c.mode === "off") ack = "blocked_off";
    else if (pump) ack = "busy";
    else { start("manual", k.sec); ack = "started"; }
  }
  if (pump) {
    soil = Math.min(95, soil + 2);
    if (c.mode === "off") await stop("mode");
    else if (pump.src === "auto" && soil >= c.wet) await stop("wet");
    else if (Date.now() >= pump.until) await stop("done");
  } else {
    soil = Math.max(5, soil - 0.05);
    if (c.mode === "auto" && soil < c.dry && Date.now() - lastWater > c.gap * 60000) start("auto", c.sec);
  }
  const read = { soil: r1(soil), temp: r1(28 + Math.sin(Date.now() / 60000)), hum: r1(65 + Math.cos(Date.now() / 60000) * 3) };
  if (Date.now() - stateAt > (pump ? 2500 : 15000) || ack) {
    stateAt = Date.now();
    await fb("PUT", `devices/${ID}/state`, { ...read, tankOk: true, pump: !!pump, light: c.light, mode: c.mode, left: pump ? Math.max(0, Math.ceil((pump.until - Date.now()) / 1000)) : 0, rssi: -55, fw: "virtual", up: Math.round((Date.now() - boot) / 1000), ...(lastWater && { lastWater }), lastSeen: TS });
  }
  if (ack) await fb("PUT", `devices/${ID}/ack`, { id: k.id, result: ack, at: TS });
  const s = Math.floor(Date.now() / 6e5);
  if (s !== slot) { await fb("PUT", `history/${ID}/s${String(s % 1008).padStart(4, "0")}`, { t: Date.now(), ...read }); slot = s; }
}
for (;;) {
  try { await step(); } catch (e) { console.error(e.message); if (/-> 401/.test(e.message)) tokenAt = 0; await new Promise((r) => setTimeout(r, 5000)); }
  await new Promise((r) => setTimeout(r, 2000));
}
