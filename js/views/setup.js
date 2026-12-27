// หน้าติดตั้ง ESP32: เลือก INPUT / OUTPUT, ตั้งเงื่อนไข, เสียบ USB แล้วอัปโหลด
import { h, fill, icon, run, field, toast, text, errText } from "../ui.js";
import { S, addDevice, reissueKey, saveSetup, select } from "../store.js";
import { firebaseConfig } from "../config.js";
import * as M from "../model.js";
import { ioEditor, rulesEditor } from "./editor.js";
import { boardMap, wiring } from "../board.js";
import * as F from "../flasher.js";

const STEPS = ["INPUT และ OUTPUT", "เงื่อนไข", "อัปโหลดลง ESP32"];
const STAGE = { check: "กำลังตรวจบอร์ด", connect: "กำลังเชื่อมต่อกับ ESP32", write: "กำลังเขียนเฟิร์มแวร์ อย่าถอดสาย", boot: "กำลังเริ่ม ESP32", scan: "กำลังค้นหา Wi-Fi รอบตัว", send: "กำลังส่งการตั้งค่า", wifi: "ESP32 กำลังต่อ Wi-Fi", cloud: "ต่อ Wi-Fi แล้ว กำลังเข้าสู่ระบบ" };
const LINK_FAIL = { nossid: "ESP32 หา Wi-Fi ชื่อนี้ไม่เจอ ต้องเป็นสัญญาณ 2.4 GHz และอยู่ในระยะ", badpass: "รหัส Wi-Fi ไม่ถูกต้อง", signin: "ต่อ Wi-Fi ได้ แต่เข้าสู่ระบบไม่ผ่าน ลองส่งค่าอีกครั้ง", denied: "อุปกรณ์นี้ถูกลบหรือออกรหัสใหม่ไปแล้ว ลองส่งค่าอีกครั้ง" };

export function setup(editId) {
  let id = editId || null, step = 0, draft = null, saved = "", link = null, busy = false, dead = false, keyed = false, timer = 0;
  const el = h("div"), body = h("div"), nav = h("ol", { class: "steps" }), title = h("h1"), sub = h("p", { class: "muted" });
  const page = h("div", { class: "wrap band" }, h("header", { class: "sec-head" }, h("div", {}, title, sub)), nav, body);
  const meta = { name: "", plant: "", place: "" };
  const dev = () => (id ? S.devices[id] : null);
  const dirty = () => JSON.stringify(draft) !== saved;

  function go(n) {
    if (n > step) { const bad = check(n); if (bad.length) return toast(bad[0], true); }
    step = n; drawStep(); scrollTo(0, 0);
  }
  function check(n) {
    const bad = M.problems(draft);
    if (!id && !meta.name.trim()) bad.unshift("ตั้งชื่ออุปกรณ์ก่อน");
    if (!M.entries(draft.in).length && !M.entries(draft.out).length) bad.push("เลือก INPUT หรือ OUTPUT อย่างน้อยหนึ่งอย่าง");
    return n === 1 ? bad.filter((b) => !b.startsWith("เงื่อนไข")) : bad;
  }
  const save = async () => { const bad = check(2); if (bad.length) throw { thai: bad[0] }; await saveSetup(id, M.cloneSetup(draft), "แก้ INPUT OUTPUT และเงื่อนไข"); saved = JSON.stringify(draft); foot(); return true; };
  const footer = h("div", { class: "savebar row" });
  function foot() {
    fill(footer, step > 0 ? h("button", { type: "button", class: "ghost", disabled: busy, onclick: () => go(step - 1) }, "ย้อนกลับ") : null,
      step < 2 ? h("button", { type: "button", class: "primary", onclick: () => go(step + 1) }, `ต่อไป: ${STEPS[step + 1]}`) : null,
      id && dirty() && step < 2 ? h("button", { type: "button", class: "ghost", onclick: (e) => run(e.currentTarget, save, "บันทึกแล้ว ESP32 ที่ออนไลน์จะรับไปใช้เอง") }, "บันทึกผ่านอินเทอร์เน็ต") : null);
  }
  function drawStep() {
    const d = dev();
    text(title, id ? `ตั้งค่า ${d.meta.name}` : "ติดตั้ง ESP32 ใหม่");
    text(sub, id ? "เปลี่ยนขาหรือเงื่อนไขแล้วบันทึกผ่านอินเทอร์เน็ตได้ ใช้ USB เมื่อลงบอร์ดใหม่หรือเปลี่ยน Wi-Fi" : "เลือกสิ่งที่ต่อไว้ ตั้งเงื่อนไข แล้วเสียบสาย USB เพื่ออัปโหลด ไม่ต้องเขียนโค้ด");
    fill(nav, STEPS.map((t, i) => h("li", { "aria-current": i === step ? "step" : null }, h("button", { type: "button", disabled: busy, onclick: () => go(i) }, h("b", {}, i + 1), h("span", {}, t)))));
    fill(body, [stepIo, stepRules, stepUpload][step](), footer);
    foot();
  }
  function stepIo() {
    const side = h("aside", { class: "wirebox" });
    const drawSide = () => fill(side, h("h2", {}, "ต่อสายตามนี้"), boardMap(draft), wiring(draft));
    const io = ioEditor(draft, () => { drawSide(); foot(); });
    drawSide();
    const inp = (k, label, ph, max) => { const i = h("input", { value: meta[k], maxlength: max, placeholder: ph, oninput: () => { meta[k] = i.value; } }); return field(label, i); };
    return h("div", { class: "iosplit" }, h("div", {}, id ? null : h("div", { class: "three" }, inp("name", "ชื่ออุปกรณ์", "เช่น แปลงผักสลัด", 40), inp("plant", "ต้นไม้ที่ปลูก", "เช่น ผักสลัด", 40), inp("place", "ตำแหน่ง", "เช่น หลังบ้าน", 60)), io.el), side);
  }
  const stepRules = () => rulesEditor(draft, foot).el;

  // ── ขั้นอัปโหลด ──
  function stepUpload() {
    const box = h("div", { class: "upload" }), logBox = h("pre", { class: "ulog", tabindex: "0" }), bar = h("progress", { max: 1, value: 0, hidden: true }), status = h("p", { class: "ustatus", role: "status" });
    const lines = [];
    const log = (l) => { if (/รหัส|pass/i.test(l)) return; lines.push(l); if (lines.length > 200) lines.shift(); logBox.textContent = lines.join("\n"); };
    const say = (t, kind = "") => { status.className = "ustatus " + kind; text(status, t); };
    const panel = h("div", { class: "upanel" });
    fill(box, panel, h("div", { "aria-live": "polite" }, status, bar), h("details", { class: "block" }, h("summary", {}, "บันทึกจาก ESP32"), logBox));
    const guard = (job) => async (e) => {
      const b = e?.currentTarget; if (busy) return;
      busy = true; if (b) b.disabled = true; foot();
      try { await job(); } catch (err) {
        if (!dead) say(F.USB_ERRORS[err.code] || errText(err), "bad");
        log(`! ${err.code || ""} ${err.message || err.thai}`); console.warn(err);
        if (err.code === "lost" || err.code === "silent") { await unlink(); intro(); }
      } finally { busy = false; bar.hidden = true; if (b) b.disabled = false; if (!dead) foot(); }
    };

    function intro() {
      if (S.be.kind === "demo") return fill(panel, h("p", { class: "alert" }, icon("warn"), "โหมดสาธิตยังไม่มีฐานข้อมูลจริง จึงอัปโหลดลง ESP32 ไม่ได้ ต้องเชื่อม Firebase ก่อน"));
      if (!F.supported()) return fill(panel, h("p", { class: "alert" }, icon("warn"), "เบราว์เซอร์นี้อัปโหลดผ่าน USB ไม่ได้ เปิดหน้านี้ด้วย Google Chrome หรือ Microsoft Edge บนคอมพิวเตอร์"));
      const wipe = h("input", { type: "checkbox", id: "wipe" });
      fill(panel, h("h2", {}, "เสียบ ESP32 เข้าคอมพิวเตอร์ด้วยสาย USB"),
        h("ol", { class: "howto" }, h("li", {}, "ถอดไฟเลี้ยงปั๊มออกก่อน แล้วเสียบสาย USB ที่ส่งข้อมูลได้"), h("li", {}, "กดปุ่มด้านล่าง แล้วเลือกพอร์ตที่ขึ้นใหม่ มักชื่อ CP2102, CH340 หรือ USB Serial"), h("li", {}, "รอจนครบ 100% ใช้เวลาไม่กี่นาที")),
        h("button", { type: "button", class: "water", onclick: guard(async () => { say(""); const port = await F.choosePort(); await flash(port, wipe.checked); }) }, icon("usb", 26), "เลือกพอร์ตและอัปโหลด"),
        h("label", { class: "check" }, wipe, h("span", {}, "ล้างข้อมูลเดิมใน ESP32 ก่อน", h("small", {}, "ใช้เมื่อบอร์ดเคยลงโปรแกรมอื่น หรือไม่ตอบสนอง"))));
    }
    async function flash(port, force) {
      await unlink();
      const r = await F.prepareBoard(port, { force, log, onStage: (s) => { say(STAGE[s]); bar.hidden = s !== "write"; }, onProgress: (p) => { bar.value = p; say(`${STAGE.write} · ${Math.round(p * 100)}%`); } });
      if (dead) return r.link.close();
      link = r.link; keyed = !!id && r.info.id === id;
      bar.hidden = true;
      say(STAGE.scan);
      await link.send({ c: "scan" });
      const found = await link.wait("scan", 12000);
      say(r.flashed ? "เฟิร์มแวร์พร้อมแล้ว เลือก Wi-Fi ให้ ESP32" : "ESP32 มีเฟิร์มแวร์รุ่นล่าสุดอยู่แล้ว เลือก Wi-Fi ให้ ESP32", "ok");
      wifiForm(found?.list || []);
    }
    function wifiForm(list) {
      const names = [...new Set(list.map((w) => w.ssid).filter(Boolean))];
      const ssid = h("input", { required: true, maxlength: 32, list: "wifis", autocomplete: "off", value: names[0] || "" }), pass = h("input", { type: "password", maxlength: 63, autocomplete: "off" });
      const show = h("input", { type: "checkbox", onchange: () => { pass.type = show.checked ? "text" : "password"; } });
      fill(panel, h("h2", {}, "Wi-Fi ที่ ESP32 จะใช้"), h("form", { class: "narrow", onsubmit: (e) => { e.preventDefault(); if (pass.value && pass.value.length < 8) return say("รหัส Wi-Fi ต้องยาวอย่างน้อย 8 ตัว", "bad"); guard(() => send(ssid.value, pass.value))({ currentTarget: e.submitter }); } },
        field("ชื่อ Wi-Fi", ssid, names.length ? `พบ ${names.length} เครือข่าย กดในช่องเพื่อเลือก` : "พิมพ์ชื่อให้ตรงทุกตัว รองรับเฉพาะ 2.4 GHz"), h("datalist", { id: "wifis" }, names.map((n) => h("option", { value: n }))),
        field("รหัส Wi-Fi", pass, "ส่งเข้า ESP32 ทางสาย USB เท่านั้น ไม่เก็บบนเว็บหรือฐานข้อมูล"), h("label", { class: "check" }, show, h("span", {}, "แสดงรหัส")),
        h("button", { class: "primary big" }, "ส่งการตั้งค่าเข้า ESP32")));
    }
    async function send(ssid, pass) {
      const bad = check(2); if (bad.length) throw { thai: bad[0] };
      say(STAGE.send);
      if (!(await link.ask({ c: "info" }))) throw Object.assign(new Error("no info"), { code: "silent" });
      // ออกรหัสหลังรู้ว่าเฟิร์มแวร์ใหม่ตอบแล้วเท่านั้น บอร์ดเดิมจะได้ไม่หลุดถ้าอัปโหลดพลาด
      const clean = M.cloneSetup(draft);
      let key = {}, rev;
      if (!id) { const k = await addDevice({ name: meta.name.trim(), plant: meta.plant.trim(), place: meta.place.trim() }, clean); id = k.id; rev = k.rev; key = k; select(id); }
      else { rev = dirty() ? await saveSetup(id, clean, "แก้ INPUT OUTPUT และเงื่อนไข") : dev().control.rev; if (!keyed) key = await reissueKey(id); }
      saved = JSON.stringify(draft);
      const msg = { c: "setup", ssid, pass, setup: clean, rev, mode: dev()?.control.mode || "auto", api: firebaseConfig.apiKey || "demo-key", db: (S.be.dbUrl || firebaseConfig.databaseURL).replace(/\/$/, "") };
      if (key.password) Object.assign(msg, { id, email: key.email, key: key.password });
      const r = await link.ask(msg, 8000);
      if (!r) throw Object.assign(new Error("no reply"), { code: "silent" });
      if (!r.ok) throw { thai: `ESP32 ไม่รับการตั้งค่า: ${F.SETUP_ERRORS[r.error] || r.error}` };
      keyed = true;
      await link.wait("boot", 15000);
      say(STAGE.wifi);
      let i = null;
      for (const end = Date.now() + 75000; Date.now() < end && !dead;) {
        i = await link.ask({ c: "info" }, 3000);
        if (i?.cloud === "ok") break;
        if (i?.wifi === "ok") say(STAGE.cloud);
        if (i && (i.wifi === "badpass" || i.wifi === "nossid") && Date.now() > end - 55000) break;
        if (i && (i.cloud === "signin" || i.cloud === "denied")) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (dead) return;
      if (i?.cloud === "signin" || i?.cloud === "denied") keyed = false;   // รอบหน้าออกรหัสใหม่ให้บอร์ด
      if (i?.cloud === "ok") { say(""); return done(); }
      say(LINK_FAIL[i?.wifi] || LINK_FAIL[i?.cloud] || (i?.wifi === "ok" ? "ต่อ Wi-Fi ได้ แต่ยังออกอินเทอร์เน็ตไม่ได้ ตรวจเราเตอร์แล้วลองใหม่" : "ESP32 ยังต่อ Wi-Fi ไม่ได้ ตรวจชื่อและรหัสแล้วลองใหม่"), "bad");
    }
    // ── ติดตั้งเสร็จ: ค่าสด ทดสอบ OUTPUT และตั้งค่าเซนเซอร์แอนะล็อก ──
    function done() {
      const chs = M.channels(draft), cells = chs.map((c) => [c, h("dd", {}, "–")]), raws = {};
      const cal = M.entries(draft.in).filter(([, x]) => M.IN_TYPES[x.type].kind === "analog");
      const setCal = (k, side) => async (e) => {
        const b = e.currentTarget, raw = raws[k]?.v;
        if (raw == null) return toast("ยังไม่มีค่าจากเซนเซอร์นี้", true);
        if (Math.abs(raw - draft.in[k][side === "a" ? "b" : "a"]) < 200) return toast("ค่านี้ใกล้อีกด้านเกินไป เซนเซอร์อาจยังไม่เปลี่ยน", true);
        draft.in[k][side] = raw;
        await run(b, save, "บันทึกแล้ว ESP32 จะใช้ค่าใหม่ในไม่กี่วินาที");
      };
      fill(panel, h("p", { class: "ustatus ok row" }, icon("ok", 26), "ESP32 ออนไลน์แล้ว"), h("h2", {}, "ค่าที่อ่านได้ตอนนี้"), h("dl", { class: "facts plain" }, cells.map(([c, dd]) => h("div", {}, h("dt", {}, c.name), dd))),
        cal.length ? h("section", { class: "block" }, h("h2", {}, "ปรับเซนเซอร์ให้ตรง"), h("p", { class: "muted" }, "ทำให้เซนเซอร์อยู่ในสภาพนั้นจริง รอค่านิ่ง แล้วกดบันทึก"), cal.map(([k, x]) => { const T = M.IN_TYPES[x.type], out = h("output"); raws[k] = { out }; return h("div", { class: "line" }, h("b", {}, x.name), h("span", {}, "ค่าดิบ ", out), h("button", { type: "button", class: "ghost small", onclick: setCal(k, "a") }, `ตอนนี้${T.low0} (0%)`), h("button", { type: "button", class: "ghost small", onclick: setCal(k, "b") }, `ตอนนี้${T.high0} (100%)`)); })) : null,
        M.entries(draft.out).length ? h("section", { class: "block" }, h("h2", {}, "ทดสอบ OUTPUT"), h("p", { class: "muted" }, "เปิด 2 วินาทีแล้วปิดเอง ฟังเสียงรีเลย์ ถ้าทำงานกลับด้านให้เปลี่ยนสัญญาณในขั้นที่ 1"),
          h("div", { class: "row" }, M.entries(draft.out).map(([k, x]) => h("button", { type: "button", class: "ghost", onclick: guard(async () => { const r = await link.ask({ c: "test", out: k, sec: 2 }); toast(r?.result === "started" ? `เปิด ${x.name} 2 วินาที` : r?.result === "blocked_tank" ? "ลูกลอยบอกว่าน้ำหมด จึงไม่เปิดปั๊ม" : r?.result === "busy" ? "กำลังทำงานอยู่แล้ว" : "ESP32 ไม่ตอบ", r?.result !== "started"); }) }, icon(M.OUT_TYPES[x.type].icon), x.name)))) : null,
        h("section", { class: "block row" }, h("button", { type: "button", class: "primary", onclick: () => { select(id); location.hash = "#/"; } }, "ไปที่แดชบอร์ด"), h("button", { type: "button", class: "ghost", onclick: () => { if (!busy) unlink().then(intro); } }, "อัปโหลดบอร์ดนี้อีกครั้ง")));
      clearInterval(timer);
      timer = setInterval(async () => {
        if (busy || !link) return;
        const r = await link.ask({ c: "read" }, 1500).catch(() => null);
        if (!r) return;
        for (const [c, dd] of cells) text(dd, M.showValue(c, r.v?.[c.id]));
        for (const k in raws) { raws[k].v = r.raw?.[k]; text(raws[k].out, String(r.raw?.[k] ?? "–")); }
      }, 1500);
    }
    intro();
    return box;
  }
  async function unlink() { clearInterval(timer); const l = link; link = null; await l?.close(); }
  const leaving = (e) => { if (busy) e.preventDefault(); };
  addEventListener("beforeunload", leaving);

  return {
    el,
    update() {
      if (draft) return;
      if (editId) {
        const d = S.devices[editId];
        if (!d) { fill(el, h("p", { class: "loading" }, S.ids && !S.ids.includes(editId) ? "ไม่พบอุปกรณ์นี้ในบัญชีของคุณ" : "กำลังโหลด")); return; }
        draft = M.cloneSetup(d.setup);
      } else draft = M.starterSetup();
      saved = JSON.stringify(draft);
      fill(el, page); drawStep();
    },
    destroy() { dead = true; removeEventListener("beforeunload", leaving); unlink(); },
  };
}
