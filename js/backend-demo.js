// โหมดสาธิต: ฐานข้อมูลจำลองใน localStorage และ ESP32 จำลอง
// ใช้โครงสร้างข้อมูลเดียวกับ Firebase ทุกอย่าง เพื่อให้หน้าเว็บไม่ต้องรู้ว่าอยู่โหมดไหน
const KEY = "verdantpulse-demo-1";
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
      ev["e" + String(n % 200).padStart(3, "0")] = { t: t - 3 * MIN, src: "auto", end: "wet", sec: 24 + ((n * 5) % 9), before, after: r1(soil) };
      n++;
    }
    hist[slotKey(t)] = { t, soil: r1(soil), ...c };
  }
  return { hist, ev, soil };
}

const lastRun = (x) => Math.max(...Object.values(x.ev).map((e) => e.t));
const baseConfig = (mode) => ({
  mode, dry: 35, wet: 60, sec: 30, gap: 30, light: false,
  sched: {
    s0: { on: true, t: 390, days: 127, sec: 30 },
    s1: { on: true, t: 1050, days: 62, sec: 20 },
  },
});

function seed() {
  const now = Date.now();
  const a = seedHistory(now, 0), b = seedHistory(now, -6, now - 3 * HOUR), c = seedHistory(now, 5);
  const dev = (name, place, plant, owner, ago, mode, state) => ({
    meta: { name, place, plant, owner, deviceUid: "sim-" + name, createdAt: now - ago },
    control: { config: baseConfig(mode) },
    state: { tankOk: true, pump: false, light: false, left: 0, rssi: -58, mode, fw: "1.0.0", up: 86400, ...state },
  });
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
      "vp-demo01": dev("แปลงผักสลัด", "หลังบ้าน", "ผักสลัด", "demo-member", 30 * DAY, "auto", { soil: r1(a.soil), ...climate(now), lastSeen: now, lastWater: lastRun(a) }),
      "vp-demo02": dev("มอนสเตอร่า", "ห้องนั่งเล่น", "มอนสเตอร่า", "demo-member", 20 * DAY, "schedule", { soil: r1(b.soil), ...climate(now - 3 * HOUR), lastSeen: now - 3 * HOUR, rssi: -81, lastWater: lastRun(b) }),
      "vp-demo03": dev("โรงเห็ด 1", "ฟาร์ม", "เห็ดนางฟ้า", "demo-u3", 11 * DAY, "schedule", { soil: r1(c.soil), ...climate(now), tankOk: false, lastSeen: now, lastWater: lastRun(c) }),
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
  const born = Date.now();
  function tick() {
    const now = Date.now(), ch = {};
    for (const [id, d] of Object.entries(tree.devices || {})) {
      if (id === "vp-demo02" || !d.control) continue;              // ตัวนี้แกล้งออฟไลน์
      if (!d.state && now - d.meta.createdAt < 6000) continue;     // อุปกรณ์ใหม่ใช้เวลาเชื่อมต่อครู่หนึ่ง
      const s = (sim[id] ??= { soil: d.state?.soil ?? 42, pump: null, cmd: d.control.command?.id, sched: 0, lastEnd: now - HOUR });
      const cfg = d.control.config, cmd = d.control.command, tankOk = d.state?.tankOk ?? true;
      const start = (src, sec) => { s.pump = { src, until: now + sec * 1000, at: now, before: r1(s.soil) }; ch[`devices/${id}/state/lastWater`] = now; };
      const stop = (end) => {
        const n = Object.keys(tree.events?.[id] || {}).length % 200;
        ch[`events/${id}/e${String(n).padStart(3, "0")}`] = { t: now, src: s.pump.src, end, sec: Math.round((now - s.pump.at) / 1000), before: s.pump.before, after: r1(s.soil) };
        s.pump = null; s.lastEnd = now;
      };
      const ack = (result) => { ch[`devices/${id}/ack`] = { id: cmd.id, result, at: now }; };

      if (cmd && cmd.id !== s.cmd) {
        s.cmd = cmd.id;
        if (now - cmd.at > 30000) ack("expired");
        else if (cmd.action === "stop") { if (s.pump) stop("stopped"); ack("stopped"); }
        else if (cfg.mode === "off") ack("blocked_off");
        else if (!tankOk) ack("blocked_tank");
        else if (s.pump) ack("busy");
        else { start("manual", cmd.sec); ack("started"); }
      }
      if (s.pump) {
        s.soil = clamp(s.soil + 0.9, 0, 96);
        if (cfg.mode === "off" || (s.pump.src !== "manual" && s.pump.src !== cfg.mode)) stop("mode");
        else if (s.pump.src === "auto" && s.soil >= cfg.wet) stop("wet");
        else if (now >= s.pump.until) stop("done");
      } else {
        s.soil = clamp(s.soil - 0.004, 4, 96);
        const dt = new Date(now), m = dt.getHours() * 60 + dt.getMinutes(), stamp = Math.floor(now / MIN);
        if (tankOk && cfg.mode === "auto" && s.soil < cfg.dry && now - s.lastEnd >= cfg.gap * MIN && now - born > 4000) start("auto", cfg.sec);
        if (tankOk && cfg.mode === "schedule" && s.sched !== stamp) {
          const hit = Object.values(cfg.sched || {}).find((x) => x.on && x.t === m && (x.days >> dt.getDay()) & 1);
          if (hit) { s.sched = stamp; start("schedule", hit.sec); }
        }
      }
      const c = climate(now);
      const base = { soil: r1(s.soil), temp: r1(c.temp + Math.sin(now / 9000) * 0.1), hum: r1(c.hum + Math.cos(now / 11000) * 0.3) };
      Object.assign(ch, Object.fromEntries(Object.entries({
        ...base, tankOk, pump: !!s.pump, left: s.pump ? Math.max(0, Math.ceil((s.pump.until - now) / 1000)) : 0,
        light: cfg.light, mode: cfg.mode, rssi: -58 + Math.round(Math.sin(now / 20000) * 4), fw: "1.0.0",
        up: Math.round((now - d.meta.createdAt) / 1000), lastSeen: now,
      }).map(([k, v]) => [`devices/${id}/state/${k}`, v])));
      const hk = slotKey(now), slotT = Math.floor(now / SLOT) * SLOT;
      if ((tree.history?.[id]?.[hk]?.t ?? 0) < slotT) ch[`history/${id}/${hk}`] = { t: now, ...base };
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
    async signInAs(role) { setSession(role === "admin" ? "demo-admin" : "demo-member"); },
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
