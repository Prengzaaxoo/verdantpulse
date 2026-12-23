import { h, keep, icon, run, field, confirmBox, fmt } from "../ui.js";
import { S, MODES, isOnline, now, select, deleteDevice, setSuspended, setAdmin, saveSettings, clearLogs } from "../store.js";

const TABS = [["overview", "ภาพรวม"], ["users", "สมาชิก"], ["devices", "อุปกรณ์ทั้งหมด"], ["log", "บันทึกการใช้งาน"], ["settings", "ตั้งค่าระบบ"]];
const LOG_MAX = 200;

export function admin(tab = "overview") {
  const D = { users: null, status: {}, admins: {}, devices: null, logs: null };
  const el = h("div");
  if (!S.isAdmin) {
    return { el, update() { if (S.isAdmin) dispatchEvent(new Event("hashchange")); else keep(el, 1, () => h("div", { class: "wrap band empty" }, icon("shield", 56), h("h1", {}, "หน้านี้สำหรับแอดมิน"), h("p", {}, "บัญชีของคุณไม่มีสิทธิ์เข้าหลังบ้าน"), h("a", { class: "btn primary", href: "#/" }, "กลับไปที่สวนของฉัน"))); } };
  }
  const box = h("div");
  let q = "";
  const search = h("input", { type: "search", id: "admin-q", placeholder: tab === "users" ? "ค้นหาชื่อหรืออีเมล" : "ค้นหาอุปกรณ์หรือเจ้าของ", "aria-label": "ค้นหา", oninput: (e) => { q = e.target.value.trim().toLowerCase(); update(); } });
  el.append(h("div", { class: "adminhead" }, h("div", { class: "wrap" }, h("h1", {}, "หลังบ้าน"), h("nav", { class: "tabs", "aria-label": "เมนูหลังบ้าน" }, TABS.map(([k, l]) => h("a", { href: `#/admin/${k}`, "aria-current": k === tab ? "page" : null }, l))))),
    h("div", { class: "wrap band" }, tab === "users" || tab === "devices" ? h("div", { class: "filter" }, search) : null, box));
  const w = (path, k, opt) => S.be.watch(path, (v) => { D[k] = v || {}; update(); }, () => {}, opt);
  const offs = [w("users", "users"), w("userStatus", "status"), w("admins", "admins"), w("devices", "devices")];
  if (tab === "log" || tab === "overview") offs.push(w("logs", "logs", { last: tab === "log" ? LOG_MAX : 8 }));

  const who = (uid) => D.users?.[uid]?.name || uid;
  const devs = () => Object.entries(D.devices || {}).filter(([, d]) => d?.meta && d?.control);
  const table = (heads, rows, none) => rows.length ? h("div", { class: "scroll" }, h("table", { class: "stack" }, h("thead", {}, h("tr", {}, heads.map((x) => h("th", {}, x)))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { "data-l": heads[i] }, c))))))) : h("p", { class: "muted" }, none);
  const logTable = (n) => table(["เวลา", "ผู้ใช้", "การกระทำ", "รายละเอียด"], Object.entries(D.logs || {}).sort((a, b) => b[1].t - a[1].t).slice(0, n).map(([, l]) => [fmt.full(l.t), who(l.uid), l.action, l.detail || "–"]), "ยังไม่มีบันทึก");
  const open = (id) => { select(id); location.hash = "#/"; };

  const pages = {
    overview() {
      const all = devs(), on = all.filter(([, d]) => isOnline(d)), u = Object.keys(D.users);
      const issues = all.flatMap(([id, d]) => {
        const a = [];
        if (d.state && !isOnline(d)) a.push([id, d, `ออฟไลน์ ${fmt.ago(now() - d.state.lastSeen)}`]);
        if (isOnline(d) && d.state.tankOk === false) a.push([id, d, "น้ำในถังใกล้หมด"]);
        if (isOnline(d) && d.state.soil == null) a.push([id, d, "อ่านเซนเซอร์ดินไม่ได้"]);
        return a;
      });
      keep(box, [u.length, all.length, on.length, issues.map((i) => [i[0], i[2]]), D.logs, D.status], () => [
        h("dl", { class: "facts plain" }, [["สมาชิก", u.length], ["ถูกระงับ", u.filter((x) => D.status[x] === "suspended").length], ["อุปกรณ์ออนไลน์", `${on.length} จาก ${all.length}`], ["ต้องดูแล", issues.length]].map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b)))),
        h("section", { class: "block" }, h("h2", {}, "อุปกรณ์ที่ต้องดูแล"), issues.length ? h("ul", { class: "issues" }, issues.map(([id, d, msg]) => h("li", {}, icon("warn"), h("div", {}, h("b", {}, d.meta.name), h("span", {}, `${msg} · เจ้าของ ${who(d.meta.owner)}`)), h("button", { class: "ghost small", onclick: () => open(id) }, "เปิดแผงควบคุม")))) : h("p", { class: "muted" }, "ทุกอุปกรณ์ทำงานปกติ")),
        h("section", { class: "block" }, h("div", { class: "sec-head" }, h("h2", {}, "ความเคลื่อนไหวล่าสุด"), h("a", { href: "#/admin/log" }, "ดูทั้งหมด")), logTable(8))]);
    },
    users() {
      const count = {}; for (const [, d] of devs()) count[d.meta.owner] = (count[d.meta.owner] || 0) + 1;
      const rows = Object.entries(D.users).filter(([, u]) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q)).sort((a, b) => b[1].createdAt - a[1].createdAt);
      keep(box, [rows, D.status, D.admins, count], () => table(["ชื่อ", "อีเมล", "อุปกรณ์", "สมัครเมื่อ", "สถานะ", "จัดการ"], rows.map(([uid, u]) => {
        const sus = D.status[uid] === "suspended", adm = !!D.admins[uid], me = uid === S.user.uid;
        return [h("b", {}, u.name), u.email, String(count[uid] || 0), fmt.date(u.createdAt), h("span", { class: "tag" + (sus ? " bad" : adm ? " on" : "") }, sus ? "ถูกระงับ" : adm ? "แอดมิน" : "สมาชิก"),
          me ? h("span", { class: "muted" }, "บัญชีของคุณ") : h("div", { class: "row" },
            h("button", { class: "ghost small" + (sus ? "" : " dangert"), onclick: async (e) => { const b = e.currentTarget; if (sus || await confirmBox("ระงับสมาชิก", `${u.name} จะดูและควบคุมอุปกรณ์ไม่ได้ ส่วน ESP32 ยังทำงานตามแผนเดิม`, "ระงับ")) run(b, () => setSuspended(uid, u.email, !sus), sus ? "คืนสิทธิ์แล้ว" : "ระงับแล้ว"); } }, sus ? "คืนสิทธิ์" : "ระงับ"),
            h("button", { class: "ghost small", onclick: async (e) => { const b = e.currentTarget; if (await confirmBox(adm ? "ถอนสิทธิ์แอดมิน" : "แต่งตั้งแอดมิน", adm ? `${u.name} จะเข้าหลังบ้านไม่ได้อีก` : `${u.name} จะเห็นข้อมูลสมาชิกและควบคุมอุปกรณ์ได้ทุกตัว`, adm ? "ถอนสิทธิ์" : "แต่งตั้ง", adm)) run(b, () => setAdmin(uid, u.email, !adm), "บันทึกแล้ว"); } }, adm ? "ถอนแอดมิน" : "ตั้งเป็นแอดมิน"))];
      }), "ไม่พบสมาชิกที่ค้นหา"));
    },
    devices() {
      const rows = devs().filter(([id, d]) => !q || `${id} ${d.meta.name} ${d.meta.place || ""} ${who(d.meta.owner)}`.toLowerCase().includes(q));
      const t = now();
      keep(box, rows.map(([id, d]) => [id, d.meta, who(d.meta.owner), d.control.config.mode, isOnline(d), d.state && Math.round(d.state.soil), d.state?.tankOk, isOnline(d) ? 0 : Math.floor((t - (d.state?.lastSeen || 0)) / 6e4)]), () => table(["อุปกรณ์", "เจ้าของ", "สถานะ", "ดิน", "น้ำในถัง", "โหมด", "จัดการ"], rows.map(([id, d]) => [
        h("div", {}, h("b", {}, d.meta.name), h("br"), h("small", { class: "muted" }, id)), who(d.meta.owner),
        h("span", { class: "online " + (isOnline(d) ? "yes" : "no") }, isOnline(d) ? "ออนไลน์" : d.state ? `ออฟไลน์ ${fmt.ago(t - d.state.lastSeen)}` : "ยังไม่เคยเชื่อมต่อ"),
        d.state?.soil == null ? "–" : Math.round(d.state.soil) + "%", d.state?.tankOk == null ? "–" : d.state.tankOk ? "มีน้ำ" : "ใกล้หมด", MODES[d.control.config.mode].name,
        h("div", { class: "row" }, h("button", { class: "ghost small", onclick: () => open(id) }, "ควบคุม"), h("button", { class: "ghost small dangert", onclick: async (e) => { const b = e.currentTarget; if (await confirmBox("ลบอุปกรณ์", `ลบ ${d.meta.name} ของ ${who(d.meta.owner)} พร้อมประวัติทั้งหมด กู้คืนไม่ได้`, "ลบถาวร")) run(b, () => deleteDevice(id, d.meta), "ลบอุปกรณ์แล้ว"); } }, "ลบ"))]), "ไม่พบอุปกรณ์"));
    },
    log() {
      keep(box, [D.logs, D.users], () => [logTable(LOG_MAX), Object.keys(D.logs || {}).length ? h("p", {}, h("button", { class: "ghost dangert", onclick: async (e) => { const b = e.currentTarget, keys = Object.keys(D.logs); if (await confirmBox("ล้างบันทึก", `ลบบันทึกล่าสุด ${keys.length} รายการที่แสดงอยู่ กู้คืนไม่ได้`, "ล้างบันทึก")) run(b, () => clearLogs(keys), "ล้างบันทึกแล้ว"); } }, "ล้างบันทึกที่แสดง")) : null]);
    },
    settings() {
      keep(box, S.settings, () => {
        const open = h("input", { type: "checkbox", id: "set-open", checked: S.settings.signupOpen });
        const notice = h("textarea", { id: "set-notice", maxlength: 200, rows: 3 }); notice.value = S.settings.notice;
        return h("form", { class: "narrow", onsubmit: (e) => { e.preventDefault(); run(e.submitter, () => saveSettings({ signupOpen: open.checked, notice: notice.value.trim() }), "บันทึกตั้งค่าแล้ว"); } },
          h("label", { class: "check" }, open, h("span", {}, h("b", {}, "เปิดรับสมัครสมาชิกใหม่"), h("small", {}, "เมื่อปิด บัญชีใหม่จะใช้งานระบบไม่ได้"))),
          field("ประกาศถึงสมาชิกทุกคน", notice, "แสดงแถบด้านบนทุกหน้า เว้นว่างเพื่อซ่อน"), h("button", { class: "primary" }, "บันทึกตั้งค่า"));
      });
    },
  };
  function update() {
    if (!S.isAdmin) return dispatchEvent(new Event("hashchange"));
    if (!D.users || !D.devices || (tab === "log" && !D.logs)) return keep(box, "l", () => h("p", { class: "muted" }, "กำลังโหลด"));
    (pages[tab] || pages.overview)();
  }
  return { el, update, destroy: () => offs.forEach((f) => f()) };
}
