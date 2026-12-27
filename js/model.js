// ชนิด INPUT / OUTPUT ขาที่ใช้ได้ และการตรวจการตั้งค่า ต้องตรงกับ firmware/VerdantPulse/vp_logic.h และ vp_setup.h
export const IN_TYPES = {
  soil: { name: "ความชื้นดิน", part: "เซนเซอร์แบบ capacitive (ขา AOUT)", unit: "%", kind: "analog", a: 3000, b: 1300, low0: "แห้ง", high0: "เปียก", icon: "drop", color: "var(--c-soil)" },
  dht22: { name: "อากาศ (DHT22)", label: "อากาศ", part: "อุณหภูมิและความชื้นอากาศ", unit: "°C", kind: "dht", icon: "temp", color: "var(--c-temp)" },
  dht11: { name: "อากาศ (DHT11)", label: "อากาศ", part: "อุณหภูมิและความชื้นอากาศ", unit: "°C", kind: "dht", icon: "temp", color: "var(--c-temp)" },
  ds18b20: { name: "อุณหภูมิ (DS18B20)", label: "อุณหภูมิ", part: "แบบกันน้ำ ต้องมี R 4.7kΩ ดึงขึ้น 3.3V", unit: "°C", kind: "data", icon: "temp", color: "var(--c-temp)" },
  ldr: { name: "แสง", part: "โมดูล LDR (ขา AO)", unit: "%", kind: "analog", a: 4000, b: 200, low0: "มืด", high0: "สว่าง", icon: "sun", color: "var(--c-temp)" },
  analog: { name: "แอนะล็อกอื่น", part: "เช่น ระดับน้ำ ฝน แรงดัน 0–3.3V", unit: "%", kind: "analog", a: 0, b: 4095, low0: "ต่ำสุด", high0: "สูงสุด", icon: "wave", color: "var(--c-soil)" },
  float: { name: "ลูกลอยในถังน้ำ", part: "ล็อกปั๊มเมื่อน้ำหมด", kind: "digital", low: true, words: ["น้ำหมด", "มีน้ำ"], icon: "tank" },
  pir: { name: "ตรวจจับการเคลื่อนไหว", part: "โมดูล PIR (ขา OUT)", kind: "digital", low: false, words: ["ไม่พบ", "พบการเคลื่อนไหว"], icon: "eye" },
  button: { name: "สวิตช์หรือปุ่ม", part: "ต่อระหว่างขากับ GND", kind: "digital", low: true, words: ["ปิด", "เปิด"], icon: "hand" },
};
export const OUT_TYPES = {
  pump: { name: "ปั๊มน้ำ", part: "ผ่านรีเลย์ หยุดเองใน 300 วินาที", icon: "drop" },
  valve: { name: "วาล์วน้ำ", part: "โซลินอยด์ หยุดเองใน 300 วินาที", icon: "wave" },
  light: { name: "ไฟปลูกต้นไม้", part: "ผ่านรีเลย์", icon: "bulb" },
  fan: { name: "พัดลม", part: "ผ่านรีเลย์", icon: "fan" },
  mist: { name: "พ่นหมอก", part: "ผ่านรีเลย์", icon: "wave" },
  other: { name: "อุปกรณ์อื่น", part: "ผ่านรีเลย์หรือทรานซิสเตอร์", icon: "plug" },
};
export const isWater = (t) => t === "pump" || t === "valve";
export const maxSec = (t) => (isWater(t) ? 300 : 43200);
export const MAX_IN = 6, MAX_OUT = 6, MAX_RULES = 10, NAME_MAX = 24;

// ไม่ให้ใช้: 0 2 5 12 15 (โหมดบูต) 1 3 (USB) 6-11 (แฟลช)
const DATA = [4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33], ONLY_IN = [34, 35, 36, 39];
export const pinsFor = (dir, type) => {
  if (dir === "out") return [26, 27, 25, 33, 32, 23, 22, 21, 19, 18, 17, 16, 13, 4];
  if (IN_TYPES[type]?.kind === "analog") return [34, 35, 32, 33, 36, 39];
  return type === "pir" ? [...DATA, ...ONLY_IN] : DATA;
};
const ALT = { 36: "VP", 39: "VN", 16: "RX2", 17: "TX2" };
export const pinName = (p) => `GPIO${p}${ALT[p] ? ` (${ALT[p]})` : ""}`;
export const boardLabel = (p) => ALT[p] || `D${p}`;

export const entries = (o) => Object.entries(o || {}).filter(([, v]) => v).sort(([a], [b]) => (a < b ? -1 : 1));
const freeKey = (o, c, max) => { for (let i = 0; i < max; i++) if (!o[c + i]) return c + i; return null; };
export const usedPins = (s) => new Set([...entries(s.in), ...entries(s.out)].map(([, x]) => x.pin));

/** ช่องข้อมูลที่อ่านได้ทั้งหมด DHT หนึ่งตัวให้สองช่อง: i0 = อุณหภูมิ, i0h = ความชื้น */
export function channels(setup) {
  return entries(setup?.in).flatMap(([id, x]) => {
    const T = IN_TYPES[x.type];
    if (!T) return [];
    const base = { id, input: id, type: x.type, name: x.name, unit: T.unit, words: T.words, color: T.color, icon: T.icon };
    if (T.kind !== "dht") return [base];
    return [{ ...base, name: `อุณหภูมิ${x.name}`, short: "อุณหภูมิ" }, { ...base, id: id + "h", name: `ความชื้น${x.name}`, short: "ความชื้นอากาศ", unit: "%", color: "var(--c-hum)", hum: true }];
  });
}
export const showValue = (ch, v) => (v == null ? "–" : ch.words ? ch.words[v > 0.5 ? 1 : 0] : `${ch.unit === "%" ? Math.round(v) : v.toFixed(1)}${ch.unit}`);

export function addInput(s, type) {
  const id = freeKey(s.in, "i", MAX_IN), T = IN_TYPES[type], used = usedPins(s), pin = pinsFor("in", type).find((p) => !used.has(p));
  if (!id || pin == null) return null;
  s.in[id] = { type, pin, name: numbered(s.in, T.label || T.name) };
  if (T.kind === "analog") Object.assign(s.in[id], { a: T.a, b: T.b });
  if (T.kind === "digital") s.in[id].low = T.low;
  return id;
}
export function addOutput(s, type) {
  const id = freeKey(s.out, "o", MAX_OUT), used = usedPins(s), pin = pinsFor("out").find((p) => !used.has(p));
  if (!id || pin == null) return null;
  s.out[id] = { type, pin, name: numbered(s.out, OUT_TYPES[type].name), low: true };
  return id;
}
function numbered(o, name) {
  const names = entries(o).map(([, x]) => x.name);
  for (let i = 1; ; i++) { const n = i === 1 ? name : `${name} ${i}`; if (!names.includes(n)) return n; }
}
/** ลบขา พร้อมเงื่อนไขที่อ้างถึง คืนจำนวนเงื่อนไขที่ถูกลบ */
export function removeIo(s, dir, id) {
  delete s[dir][id];
  let n = 0;
  for (const [k, r] of entries(s.rules)) if (r.out === id || [r.c0, r.c1].some((c) => c && c.in.slice(0, 2) === id)) { delete s.rules[k]; n++; }
  return n;
}
export function addRule(s, kind) {
  const id = freeKey(s.rules, "r", MAX_RULES), out = entries(s.out)[0], chs = channels(s);
  if (!id || !out || (kind === "sensor" && !chs.length)) return null;
  const r = { on: true, out: out[0], sec: isWater(out[1].type) ? 20 : 600, gap: 60 };
  if (kind === "time") Object.assign(r, { t: 390, days: 127 });
  else setCond(r, "c0", chs[0]);
  s.rules[id] = r;
  return id;
}
const START = { soil: ["lt", 35, 60], ldr: ["lt", 30, 50], analog: ["lt", 30, 60], temp: ["gt", 32, 30], hum: ["lt", 50, 65] };
/** ตั้งเงื่อนไขเริ่มต้นที่สมเหตุผลตามชนิดเซนเซอร์ */
export function setCond(r, key, ch) {
  if (ch.words) { r[key] = { in: ch.id, op: "is", v: 1 }; if (key === "c0") delete r.end; return; }
  const [op, v, end] = START[ch.hum ? "hum" : ch.unit === "°C" ? "temp" : ch.type];
  r[key] = { in: ch.id, op, v };
  if (key === "c0" && r.t == null) r.end = end;
}
/** ปรับค่าที่ขัดกันเองหลังผู้ใช้เปลี่ยนปลายทางหรือเงื่อนไข */
export function tidyRule(s, r) {
  const type = s.out[r.out]?.type;
  if (r.t != null || isWater(type)) delete r.hold;
  r.sec = Math.max(1, Math.min(maxSec(type), Math.round(r.sec) || 20));
  r.gap = Math.max(1, Math.min(1440, Math.round(r.gap) || 60));
  if (r.t != null || r.c0?.op === "is") delete r.end;
  return r;
}
export const emptySetup = () => ({ in: {}, out: {}, rules: {} });
export function starterSetup() {
  const s = emptySetup();
  addInput(s, "soil"); addInput(s, "dht22"); addOutput(s, "pump"); addRule(s, "sensor");
  return s;
}
export const cloneSetup = (s) => structuredClone({ in: s?.in || {}, out: s?.out || {}, rules: s?.rules || {} });

/** คืนรายการปัญหาเป็นภาษาไทย ว่าง = ใช้ได้ */
export function problems(s) {
  const bad = [], seen = {}, chs = channels(s), has = (id) => chs.find((c) => c.id === id);
  for (const [dir, list] of [["in", s.in], ["out", s.out]]) for (const [, x] of entries(list)) {
    if (!x.name.trim()) bad.push(`ตั้งชื่อให้ ${pinName(x.pin)} ก่อน`);
    if (!pinsFor(dir, x.type).includes(x.pin)) bad.push(`${x.name} ใช้ ${pinName(x.pin)} ไม่ได้`);
    if (seen[x.pin]) bad.push(`${x.name} ใช้ ${pinName(x.pin)} ซ้ำกับ ${seen[x.pin]}`);
    seen[x.pin] = x.name;
    if (IN_TYPES[x.type]?.kind === "analog" && x.a === x.b) bad.push(`${x.name}: ค่าต่ำสุดกับสูงสุดต้องต่างกัน`);
  }
  entries(s.rules).forEach(([, r], i) => {
    const n = `เงื่อนไขที่ ${i + 1}`, c = r.c0;
    if (!s.out[r.out]) return bad.push(`${n}: เลือกอุปกรณ์ที่จะสั่งงาน`);
    if ([r.c0, r.c1].some((x) => x && !has(x.in))) return bad.push(`${n}: เซนเซอร์ที่ใช้ถูกลบไปแล้ว`);
    if ([r.c0, r.c1].some((x) => x && !Number.isFinite(x.v))) return bad.push(`${n}: ใส่ตัวเลขให้ครบ`);
    if (r.t != null) { if (!r.days) bad.push(`${n}: เลือกวันอย่างน้อยหนึ่งวัน`); return; }
    if (!c) return bad.push(`${n}: เลือกเซนเซอร์`);
    if (c.op === "is") return;
    if (r.hold && r.end == null) return bad.push(`${n}: ใส่ค่าที่ต้องการให้ปิด`);
    if (r.end != null && !Number.isFinite(r.end)) return bad.push(`${n}: ใส่ค่าที่ต้องการให้หยุด`);
    if (r.end != null && (c.op === "lt" ? r.end <= c.v : r.end >= c.v)) bad.push(`${n}: ค่าที่หยุดต้อง${c.op === "lt" ? "สูง" : "ต่ำ"}กว่า ${c.v}`);
  });
  return bad;
}

export const DAYS = [["จ", 1, "จันทร์"], ["อ", 2, "อังคาร"], ["พ", 3, "พุธ"], ["พฤ", 4, "พฤหัสบดี"], ["ศ", 5, "ศุกร์"], ["ส", 6, "เสาร์"], ["อา", 0, "อาทิตย์"]];
export const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export function duration(s) {
  if (s < 60 || (s < 3600 && s % 60)) return s < 60 ? `${s} วินาที` : `${Math.floor(s / 60)} นาที ${s % 60} วินาที`;
  if (s < 3600) return `${s / 60} นาที`;
  const m = Math.round((s % 3600) / 60);
  return `${Math.floor(s / 3600)} ชั่วโมง${m ? ` ${m} นาที` : ""}`;
}
const daysText = (d) => (d === 127 ? "ทุกวัน" : d === 62 ? "จันทร์ถึงศุกร์" : d === 65 ? "เสาร์อาทิตย์" : "วัน" + DAYS.filter(([, n]) => (d >> n) & 1).map(([s]) => s).join(" "));
/** อธิบายเงื่อนไขเป็นประโยค: {when, then} */
export function describeRule(s, r) {
  const chs = channels(s), out = s.out?.[r.out]?.name || "อุปกรณ์ที่ลบไปแล้ว";
  const say = (c) => {
    const ch = chs.find((x) => x.id === c.in);
    if (!ch) return "เซนเซอร์ที่ลบไปแล้ว";
    return ch.words ? `${ch.name}: ${ch.words[c.v > 0.5 ? 1 : 0]}` : `${ch.name}${c.op === "lt" ? "ต่ำกว่า" : "สูงกว่า"} ${c.v}${ch.unit}`;
  };
  const conds = [r.c0, r.c1].filter(Boolean).map(say).join(" และ "), unit = chs.find((x) => x.id === r.c0?.in)?.unit || "";
  if (r.t != null) return { when: `${hm(r.t)} น. ${daysText(r.days)}${conds ? ` ถ้า${conds}` : ""}`, then: `เปิด${out} ${duration(r.sec)}` };
  const until = r.end == null ? "" : `จนถึง ${r.end}${unit}`;
  return { when: `เมื่อ${conds}`, then: r.hold ? `เปิด${out}${until || "จนกว่าเงื่อนไขจะหมดไป"}` : `เปิด${out} ${until ? `${until} หรือครบ ` : ""}${duration(r.sec)} แล้วพัก ${duration(r.gap * 60)}` };
}
