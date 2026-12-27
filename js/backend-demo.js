// โหมดสาธิต: ฐานข้อมูลจำลองใน localStorage และ ESP32 จำลอง
// ใช้โครงสร้างข้อมูลเดียวกับ Firebase ทุกอย่าง เพื่อให้หน้าเว็บไม่ต้องรู้ว่าอยู่โหมดไหน
import { createEngine } from "./engine.js";
import { entries, IN_TYPES } from "./model.js";
const KEY = "verdantpulse-demo-2";
const SESSION = "verdantpulse-demo-user";
const TS = { ".sv": "timestamp" };
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SLOT = 10 * MIN, SLOTS = 1008;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = (v) => Math.round(v * 10) / 10;
const slotKey = (t) => "s" + String(Math.floor(t / SLOT) % SLOTS).padStart(4, "0");
const fail = (code) => Object.assign(new Error(code), { code });

function climate(t) {
  const d = new Date(t), h = d.getHours() + d.getMinutes() / 60;
  const wave = Math.sin(((h - 9) / 24) * 2 * Math.PI);
  const day = Math.sin((t / DAY) * 1.1);
  return { temp: r1(28.5 + wave * 4.6 + day * 1.1), hum: r1(clamp(68 - wave * 15 - day * 4, 30, 96)) };
}

function seedHistory(now, seed, from = now) {
  const hist = {}, ev = {};
  let soil = 58 + seed, n = 0;
  const start = Math.floor((now - 7 * DAY) / SLOT) * SLOT + SLOT;
  for (let t = start; t <= from; t += SLOT) {
    const c = climate(t);
    soil -= 0.2 + Math.max(0, c.temp - 26) * 0.035;
    if (soil < 35) {
      const before = r1(soil);
      soil = 61 + ((n * 7) % 5);
      ev["e" + String(n % 200).padStart(3, "0")] = { t: t - 3 * MIN, out: "o0", src: "rule", rule: "r0", end: "end", sec: 24 + ((n * 5) % 9), before, after: r1(soil) };
      n++;
    }
    hist[slotKey(t)] = { t, v: { i0: r1(soil), i1: c.temp, i1h: c.hum } };
  }
  return { hist, ev, soil };
}

const lastRun = (x) => Math.max(...Object.values(x.ev).map((e) => e.t));
const baseSetup = (extra = {}) => ({
  in: {
    i0: { type: "soil", pin: 34, name: "ความชื้นดิน", a: 3000, b: 1300 }, i1: { type: "dht22", pin: 4, name: "อากาศ" },
    i2: { type: "float", pin: 33, name: "ลูกลอยในถังน้ำ", low: true },
  },
  out: { o0: { type: "pump", pin: 26, name: "ปั๊มน้ำ", low: true }, o1: { type: "light", pin: 27, name: "ไฟปลูกต้นไม้", low: true }, ...extra.out },
  rules: {
    r0: { on: true, out: "o0", sec: 30, gap: 30, c0: { in: "i0", op: "lt", v: 35 }, end: 60 },
    r1: { on: true, out: "o1", sec: 36000, gap: 60, t: 360, days: 127 }, ...extra.rules,
  },
});
const withFan = { out: { o2: { type: "fan", pin: 25, name: "พัดลม", low: true } }, rules: { r2: { on: true, out: "o2", sec: 600, gap: 60, hold: true, c0: { in: "i1", op: "gt", v: 32 }, end: 30 } } };

function seed() {
  const now = Date.now();
  const a = seedHistory(now, 0), b = seedHistory(now, -6, now - 3 * HOUR), c = seedHistory(now, 5);
  const dev = (name, place, plant, owner, ago, mode, setup, v, state) => ({
    meta: { name, place, plant, owner, deviceUid: "sim-" + name, createdAt: now - ago },
    control: { mode, rev: 1 }, setup,
    state: { v, o: Object.fromEntries(Object.keys(setup.out).map((o) => [o, { on: false }])), rssi: -58, mode, rev: 1, fw: "2.0.0", up: 86400, ...state },
  });
  const read = (x, t, tank = 1) => { const c = climate(t); return { i0: r1(x.soil), i1: c.temp, i1h: c.hum, i2: tank }; };
  return {
    settings: { signupOpen: true, notice: "" },
    admins: { "demo-admin": true },
    users: {
      "demo-admin": { name: "แอดมินตัวอย่าง", email: "admin@example.com", createdAt: now - 60 * DAY, lastLogin: now - DAY },
      "demo-member": { name: "สมาชิกตัวอย่าง", email: "member@example.com", createdAt: now - 32 * DAY, lastLogin: now - 2 * HOUR },
      "demo-u3": { name: "ฟาร์มเห็ดตัวอย่าง", email: "farm@example.com", createdAt: now - 12 * DAY, lastLogin: now - 5 * HOUR },
      "demo-u4": { name: "บัญชีที่ถูกระงับ", email: "blocked@example.com", createdAt: now - 9 * DAY, lastLogin: now - 6 * DAY },
    },
    userStatus: { "demo-u4": "suspended" },
    userDevices: { "demo-member": { "vp-demo01": true, "vp-demo02": true }, "demo-u3": { "vp-demo03": true } },
    devices: {
      "vp-demo01": dev("แปลงผักสลัด", "หลังบ้าน", "ผักสลัด", "demo-member", 30 * DAY, "auto", baseSetup(withFan), read(a, now), { lastSeen: now, lastWater: lastRun(a) }),
      "vp-demo02": dev("มอนสเตอร่า", "ห้องนั่งเล่น", "มอนสเตอร่า", "demo-member", 20 * DAY, "auto", baseSetup(), read(b, now - 3 * HOUR), { lastSeen: now - 3 * HOUR, rssi: -81, lastWater: lastRun(b) }),
      "vp-demo03": dev("โรงเห็ด 1", "ฟาร์ม", "เห็ดนางฟ้า", "demo-u3", 11 * DAY, "auto", baseSetup(), read(c, now, 0), { lastSeen: now, lastWater: lastRun(c) }),
    },
    history: { "vp-demo01": a.hist, "vp-demo02": b.hist, "vp-demo03": c.hist },
    events: { "vp-demo01": a.ev, "vp-demo02": b.ev, "vp-demo03": c.ev },
    logs: {
      l1: { t: now - 26 * HOUR, uid: "demo-admin", action: "ระงับสมาชิก", detail: "blocked@example.com" },
      l2: { t: now - 5 * HOUR, uid: "demo-member", action: "เปลี่ยนโหมด", detail: "แปลงผักสลัด: อัตโนมัติ" },
    },
  };
}

export function createDemoBackend() {
  let tree;
  try { tree = JSON.parse(localStorage.getItem(KEY)); } catch { /* ข้อมูลเสีย เริ่มใหม่ */ }
  if (!tree || !tree.users) tree = seed();
  const stale = tree.devices?.["vp-demo01"]?.state?.lastSeen || 0;
  if (Date.now() - stale > 6 * HOUR) {           // กลับมาหลังหายไปนาน: เติมประวัติตัวอย่างใหม่
    const fresh = seed();
    for (const id of Object.keys(fresh.devices)) if (tree.devices?.[id]) {
      tree.history[id] = fresh.history[id]; tree.events[id] = fresh.events[id]; tree.devices[id].state = fresh.devices[id].state;
    }
  }

  const watchers = new Set();
  const authSubs = new Set();
  let session = localStorage.getItem(SESSION);
  if (session && !tree.users[session]) session = null;

  const get = (path) => path.split("/").reduce((n, k) => (n == null ? null : n[k]), tree) ?? null;
  const resolve = (v) => {
    if (v && typeof v === "object") {
      if (v[".sv"] === "timestamp") return Date.now();
      return Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => [k, resolve(x)]));
    }
    return v;
  };
  function set(path, value) {
    const keys = path.split("/"), last = keys.pop();
    let n = tree;
    for (const k of keys) n = n[k] && typeof n[k] === "object" ? n[k] : (n[k] = {});
    if (value == null) delete n[last]; else n[last] = resolve(value);
  }
  let saveT;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(tree)); } catch { /* พื้นที่เต็ม */ } }, 250);
  };
  addEventListener("pagehide", () => { try { localStorage.setItem(KEY, JSON.stringify(tree)); } catch { /* พื้นที่เต็ม */ } });

  const read = (w) => {
    let v = get(w.path);
    if (v && w.last) v = Object.fromEntries(Object.entries(v).slice(-w.last));
    return v;
  };
  function fire(paths) {
    for (const w of [...watchers]) {
      if (!paths.some((p) => p === w.path || p.startsWith(w.path + "/") || w.path.startsWith(p + "/"))) continue;
      const v = read(w), j = JSON.stringify(v);
      if (j !== w.json) { w.json = j; w.cb(j === undefined ? null : JSON.parse(j)); }
    }
  }
  function apply(changes) {
    for (const [p, v] of Object.entries(changes)) set(p, v);
    save();
    fire(Object.keys(changes));
  }
  const user = () => (session ? { uid: session, email: tree.users[session].email, name: tree.users[session].name } : null);
  const setSession = (uid) => {
    session = uid;
    if (uid) localStorage.setItem(SESSION, uid); else localStorage.removeItem(SESSION);
    authSubs.forEach((f) => f(user()));
  };
  const hash = async (pw, salt) => {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + pw));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  };
  const findUser = (email) => Object.keys(tree.users).find((u) => tree.users[u].email === email.trim().toLowerCase());

  // ── ESP32 จำลอง ────────────────────────────────────────────
  const sim = {};
  const MID = { ldr: 60, analog: 50, ds18b20: 27, float: 1, pir: 0, button: 0 };
  function tick() {
    const now = Date.now(), ch = {};
    for (const [id, d] of Object.entries(tree.devices || {})) {
      if (id === "vp-demo02" || !d.control) continue;              // ตัวนี้แกล้งออฟไลน์
      if (!d.state && now - d.meta.createdAt < 6000) continue;     // อุปกรณ์ใหม่ใช้เวลาเชื่อมต่อครู่หนึ่ง
      let s = sim[id];
      if (!s) {
        s = sim[id] = { soil: d.state?.v?.i0 ?? 42, tank: d.state?.v?.i2 ?? 1, rev: 0, seen: Object.fromEntries(Object.entries(d.control.cmd || {}).map(([o, c]) => [o, c.id])) };
        s.engine = createEngine({ onEvent: (e) => { const n = Object.keys(tree.events?.[id] || {}).length % 200; ch[`events/${id}/e${String(n).padStart(3, "0")}`] = e; } });
        s.engine.lastWater = d.state?.lastWater || 0; s.engine.seedLast("o0", now - HOUR);
      }
      if (s.rev !== d.control.rev) { s.rev = d.control.rev; s.engine.setSetup({ in: d.setup?.in || {}, out: d.setup?.out || {}, rules: d.setup?.rules || {} }); }
      s.engine.setMode(d.control.mode);
      const c = climate(now), wet = entries(d.setup?.out).some(([o, x]) => x.type === "pump" && s.engine.running(o));
      s.soil = clamp(s.soil + (wet ? 0.9 : -0.004), 4, 96);
      const v = {};
      for (const [k, x] of entries(d.setup?.in)) {
        if (x.type === "soil") v[k] = r1(s.soil);
        else if (IN_TYPES[x.type].kind === "dht") { v[k] = r1(c.temp + Math.sin(now / 9000) * 0.1); v[k + "h"] = r1(c.hum + Math.cos(now / 11000) * 0.3); }
        else v[k] = x.type === "float" ? s.tank : IN_TYPES[x.type].words ? MID[x.type] : r1(MID[x.type] + Math.sin(now / 15000) * 2);
      }
      s.engine.step(v);
      for (const [o, cmd] of Object.entries(d.control.cmd || {})) if (cmd.id !== s.seen[o]) { s.seen[o] = cmd.id; ch[`devices/${id}/ack/${o}`] = { id: cmd.id, result: s.engine.command(cmd, o), at: now }; }
      ch[`devices/${id}/state`] = { v, o: s.engine.state(), mode: d.control.mode, rev: s.rev, rssi: -58 + Math.round(Math.sin(now / 20000) * 4), fw: "2.0.0", up: Math.round((now - d.meta.createdAt) / 1000), lastSeen: now, ...(s.engine.lastWater && { lastWater: s.engine.lastWater }) };
      const hk = slotKey(now), slotT = Math.floor(now / SLOT) * SLOT;
      if ((tree.history?.[id]?.[hk]?.t ?? 0) < slotT) ch[`history/${id}/${hk}`] = { t: now, v };
    }
    apply(ch);
  }
  setInterval(tick, 1000);

  let kc = 0;
  return {
    kind: "demo",
    TS,
    now: () => Date.now(),
    key: () => "-" + Date.now().toString(36) + (kc++).toString(36).padStart(3, "0") + Math.random().toString(36).slice(2, 6),
    onAuth(cb) { authSubs.add(cb); queueMicrotask(() => cb(user())); return () => authSubs.delete(cb); },
    async signIn(email, pw) {
      const uid = findUser(email), sec = uid && tree.demoSecrets?.[uid];
      if (!sec || (await hash(pw, sec.salt)) !== sec.hash) throw fail("auth/invalid-credential");
      setSession(uid);
    },
    async signUp(name, email, pw) {
      if (findUser(email)) throw fail("auth/email-already-in-use");
      const uid = "u" + Math.random().toString(36).slice(2, 12), salt = crypto.randomUUID();
      apply({ [`demoSecrets/${uid}`]: { salt, hash: await hash(pw, salt) }, [`users/${uid}`]: { name, email: email.trim().toLowerCase(), createdAt: Date.now(), lastLogin: Date.now() } });
      setSession(uid);
    },
    async signOut() { setSession(null); },
    async resetPassword() { throw fail("demo/no-email"); },
    async changePassword(oldPw, newPw) {
      const sec = tree.demoSecrets?.[session];
      if (!sec) throw fail("demo/sample-account");
      if ((await hash(oldPw, sec.salt)) !== sec.hash) throw fail("auth/invalid-credential");
      const salt = crypto.randomUUID();
      apply({ [`demoSecrets/${session}`]: { salt, hash: await hash(newPw, salt) } });
    },
    watch(path, cb, _err, opt = {}) {
      const w = { path, cb, last: opt.last };
      watchers.add(w);
      queueMicrotask(() => { if (watchers.has(w)) { const v = read(w); w.json = JSON.stringify(v); cb(JSON.parse(w.json)); } });
      return () => watchers.delete(w);
    },
    async update(changes) { apply(changes); },
    async createDeviceAccount() { return "sim-" + Math.random().toString(36).slice(2, 10); },
    resetDemo() { localStorage.removeItem(SESSION); tree = seed(); localStorage.setItem(KEY, JSON.stringify(tree)); location.hash = "#/login"; location.reload(); },
  };
}
