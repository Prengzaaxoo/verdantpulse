import { firebaseConfig, emulator } from "./config.js";
import { h, fill, keep, icon, errText } from "./ui.js";
import { S, start, onChange } from "./store.js";
import { authView } from "./views/auth.js";
import { dashboard } from "./views/dashboard.js";
import { plan } from "./views/plan.js";
import { history } from "./views/history.js";
import { devices } from "./views/devices.js";
import { setup } from "./views/setup.js";
import { account } from "./views/account.js";
import { admin } from "./views/admin.js";

const app = document.getElementById("app");
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
const useEmu = local && new URLSearchParams(location.search).has("emulator");

const NAV = [["", "สวนของฉัน", "leaf"], ["plan", "เงื่อนไข", "clock"], ["history", "ประวัติ", "chart"], ["devices", "อุปกรณ์", "chip"]];
const VIEWS = { "": dashboard, plan, history, devices, setup, account, admin };
const AUTH = ["login", "signup", "reset"];

let view = null, key = null;
const nav = h("nav", { class: "mainnav", "aria-label": "เมนูหลัก" }), me = h("div", { class: "me" }), bars = h("div"), outlet = h("main", { id: "main", tabindex: "-1" });
const shell = h("div", { class: "shell" }, h("header", { class: "top" }, h("div", { class: "wrap" }, h("a", { class: "brand", href: "#/" }, h("img", { src: "favicon.svg", alt: "", width: 30, height: 30 }), "VerdantPulse"), nav, me)), bars, outlet);

const route = () => location.hash.replace(/^#\/?/, "").split("/");
const message = (ic, title, body, ...act) => h("main", { class: "wrap band empty" }, icon(ic, 56), h("h1", {}, title), h("p", {}, body), act);
const out = () => h("button", { class: "ghost", onclick: () => S.be.signOut() }, "ออกจากระบบ");

function show(k, make) {
  if (key === k) return;
  view?.destroy?.();
  key = k;
  view = make();
  scrollTo(0, 0);
}
function render() {
  if (!S.ready) return;
  const [page, sub] = route();
  if (!S.user) {
    const p = AUTH.includes(page) ? page : "login";
    show("auth/" + p, () => authView(p));
    if (app.firstChild !== view.el) { fill(app, view.el); app._k = null; }
    document.title = "VerdantPulse";
    return view.update();
  }
  if (S.status === "suspended" || S.profileError || !S.profile) {
    view?.destroy?.(); view = null; key = null;
    return keep(app, [S.status, errText(S.profileError), !!S.profile], () =>
      S.status === "suspended" ? message("shield", "บัญชีนี้ถูกระงับ", "ติดต่อผู้ดูแลระบบเพื่อขอคืนสิทธิ์", out())
        : S.profileError ? message("warn", "ยังใช้งานบัญชีนี้ไม่ได้", S.settings.signupOpen ? errText(S.profileError) : "ขณะนี้ปิดรับสมัครสมาชิกใหม่", out())
          : h("p", { class: "loading" }, "กำลังเตรียมบัญชีของคุณ"));
  }
  if (AUTH.includes(page)) { location.replace("#/"); return; }
  const make = VIEWS[page] || dashboard;
  const isAdm = page === "admin";
  show(isAdm ? `admin/${sub}/${S.isAdmin}` : page === "setup" ? `setup/${sub || ""}` : page, () => (isAdm || page === "setup" ? make(sub) : make()));
  if (app.firstChild !== shell) { fill(app, shell); app._k = null; }
  if (outlet.firstChild !== view.el) fill(outlet, view.el);
  keep(nav, [page, S.isAdmin], () => [...NAV, ...(S.isAdmin ? [["admin", "หลังบ้าน", "shield"]] : [])].map(([p, l, i]) => h("a", { href: `#/${p}`, "aria-current": p === (page === "setup" ? "devices" : page) ? "page" : null }, icon(i, 22), h("span", {}, l))));
  keep(me, [S.profile.name, page], () => h("a", { href: "#/account", "aria-current": page === "account" ? "page" : null, "aria-label": `บัญชีของ ${S.profile.name}` }, icon("user", 22), h("span", {}, S.profile.name)));
  keep(bars, [S.settings.notice], () => [
    S.be.kind === "demo" && h("p", { class: "bar demo" }, "โหมดสาธิต: ข้อมูลจำลอง ยังไม่ต่อ ESP32 จริง"),
    S.settings.notice && h("p", { class: "bar" }, S.settings.notice)]);
  document.title = `${[...NAV, ["admin", "หลังบ้าน"], ["account", "บัญชีของฉัน"], ["setup", "ติดตั้ง ESP32"]].find((n) => n[0] === page)?.[1] || "สวนของฉัน"} · VerdantPulse`;
  view.update();
}

addEventListener("hashchange", render);
onChange(render);
setInterval(render, 1000);

(async () => {
  try {
    const configured = !!firebaseConfig.apiKey;
    // ถ้าใส่ config แล้วแต่ต่อไม่ได้ ให้แจ้งข้อผิดพลาด ไม่สลับไปโหมดสาธิตเงียบ ๆ
    if (configured && !/^https:\/\//.test(firebaseConfig.databaseURL)) throw new Error("ยังไม่ได้ใส่ databaseURL ใน js/config.js");
    let be;
    if (configured || useEmu) {
      const { createFirebaseBackend } = await import("./backend-firebase.js");
      be = await createFirebaseBackend(useEmu ? { apiKey: "demo-key", authDomain: "localhost", projectId: "demo-verdantpulse", databaseURL: "http://127.0.0.1:9000/?ns=demo-verdantpulse-default-rtdb" } : firebaseConfig, useEmu ? emulator : null);
    } else {
      const { createDemoBackend } = await import("./backend-demo.js");
      be = createDemoBackend();
    }
    start(be);
  } catch (e) {
    console.error(e);
    fill(app, message("warn", "เชื่อมต่อระบบไม่ได้", `ตรวจอินเทอร์เน็ตและค่าใน js/config.js (${e.message})`, h("button", { class: "primary", onclick: () => location.reload() }, "ลองใหม่")));
  }
})();
