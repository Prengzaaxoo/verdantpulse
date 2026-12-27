// ฉบับ JavaScript ของ firmware/VerdantPulse/vp_logic.h ใช้กับโหมดสาธิตและ tools/virtual-esp32.mjs
import { entries, isWater, maxSec } from "./model.js";

export const condTrue = (c, v) => { const x = v[c.in]; return x != null && (c.op === "lt" ? x < c.v : c.op === "gt" ? x > c.v : (x > 0.5) === (c.v > 0.5)); };
export const condsTrue = (r, v) => [r.c0, r.c1].every((c) => !c || condTrue(c, v));
export const tankOk = (s, v) => entries(s.in).every(([id, x]) => x.type !== "float" || v[id] > 0.5);
const clamp = (type, sec) => Math.max(1, Math.min(maxSec(type), sec));

export function createEngine({ onEvent = () => {}, now = Date.now } = {}) {
  const runs = {}, last = {}, suppressed = {}, fired = {};
  let S = { in: {}, out: {}, rules: {} }, mode = "manual", vals = {}, lastWater = 0;
  const soil = () => { const e = entries(S.in).find(([, x]) => x.type === "soil"); return e ? vals[e[0]] : null; };
  function start(o, src, rule, sec) {
    const type = S.out[o].type, t = now();
    runs[o] = { src, rule, at: t, limit: sec ? clamp(type, sec) : 0, before: soil() };
    last[o] = t; if (isWater(type)) lastWater = t;
  }
  function stop(o, why) {
    const r = runs[o];
    if (!r) return;
    delete runs[o];
    const e = { t: now(), out: o, src: r.src, end: why, sec: Math.round((now() - r.at) / 1000) };
    if (r.rule) e.rule = r.rule;
    if (r.before != null) e.before = Math.round(r.before);
    if (soil() != null) e.after = Math.round(soil());
    onEvent(e);
  }
  function stopReason(o, r) {
    const type = S.out[o].type, rule = S.rules[r.rule], ran = (now() - r.at) / 1000;
    if (type === "pump" && !tankOk(S, vals)) return "tank";
    if (mode === "off") return "mode";
    if (r.src !== "manual" && (mode !== "auto" || !rule?.on)) return "mode";
    if (r.src === "rule") {
      const c = rule.c0, v = vals[c.in];
      if (v == null) return "sensor";
      if (rule.end != null && c.op !== "is") { if (c.op === "lt" ? v >= rule.end : v <= rule.end) return "end"; }
      else if (rule.hold && !condTrue(c, vals)) return "end";
      if (rule.hold && rule.c1 && !condTrue(rule.c1, vals)) return "end";
    }
    if (r.limit && ran >= r.limit) return "done";
    return isWater(type) && ran >= 300 ? "done" : null;
  }
  return {
    get lastWater() { return lastWater; },
    set lastWater(t) { lastWater = t; },
    seedLast(o, t) { last[o] = t; },
    running: (o) => !!runs[o],
    setSetup(s) {
      for (const o of Object.keys(runs)) if (runs[o].src !== "manual" || !s.out[o]) stop(o, "mode");
      S = s; for (const k in suppressed) delete suppressed[k];
    },
    setMode(m) { mode = m; },
    command(c, o) {
      if (!S.out[o]) return "no_output";
      if (!c.on) { if (runs[o]?.rule) suppressed[runs[o].rule] = true; stop(o, "stopped"); return "stopped"; }
      if (Math.abs(now() - c.at) > 30000) return "expired";
      if (mode === "off") return "blocked_off";
      if (S.out[o].type === "pump" && !tankOk(S, vals)) return "blocked_tank";
      if (runs[o]) return "busy";
      start(o, "manual", null, isWater(S.out[o].type) ? clamp(S.out[o].type, c.sec) : c.sec);
      return "started";
    },
    step(values) {
      vals = values;
      for (const o of Object.keys(runs)) { const why = stopReason(o, runs[o]); if (why) stop(o, why); }
      const d = new Date(now()), minute = d.getHours() * 60 + d.getMinutes(), stamp = Math.floor(now() / 60000);
      for (const [k, r] of entries(S.rules)) {
        const ok = condsTrue(r, vals);
        if (!ok) delete suppressed[k];
        if (mode !== "auto" || !r.on || !S.out[r.out] || runs[r.out] || (S.out[r.out].type === "pump" && !tankOk(S, vals)) || !ok) continue;
        if (r.t != null) { if (r.t !== minute || !((r.days >> d.getDay()) & 1) || fired[k] === stamp) continue; fired[k] = stamp; start(r.out, "time", k, r.sec); }
        else if (r.hold) { if (!suppressed[k]) start(r.out, "rule", k, 0); }
        else if (now() - (last[r.out] || 0) >= r.gap * 60000) start(r.out, "rule", k, r.sec);
      }
    },
    state() {
      return Object.fromEntries(entries(S.out).map(([o]) => {
        const r = runs[o];
        return [o, r ? { on: true, src: r.src, ...(r.limit && { left: Math.max(0, Math.ceil(r.limit - (now() - r.at) / 1000)) }) } : { on: false }];
      }));
    },
  };
}
