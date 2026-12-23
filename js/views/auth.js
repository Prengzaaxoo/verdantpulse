import { h, fill, field, run, toast } from "../ui.js";
import { S, signUp } from "../store.js";
import { createScene } from "../scene.js";

export function authView(kind) {
  const demo = S.be.kind === "demo";
  const scene = createScene();
  scene.update({ soil: 62, tankOk: true, pump: true, light: true, online: true, dry: null });
  const email = h("input", { type: "email", id: "email", required: true, autocomplete: "email", inputmode: "email" });
  const pw = h("input", { type: "password", id: "password", required: true, minlength: kind === "signup" ? 8 : null, autocomplete: kind === "signup" ? "new-password" : "current-password" });
  const pw2 = h("input", { type: "password", id: "password2", required: true, autocomplete: "new-password" });
  const name = h("input", { type: "text", id: "name", required: true, maxlength: 60, autocomplete: "name" });
  const closed = h("p", { class: "alert", hidden: true }, "ขณะนี้ปิดรับสมัครสมาชิกใหม่");
  let submit;
  const views = {
    login: () => [h("h1", {}, "เข้าสู่ระบบ"), form("เข้าสู่ระบบ", () => S.be.signIn(email.value, pw.value), field("อีเมล", email), field("รหัสผ่าน", pw)),
      h("p", { class: "links" }, h("a", { href: "#/signup" }, "สมัครสมาชิก"), h("a", { href: "#/reset" }, "ลืมรหัสผ่าน"))],
    signup: () => [h("h1", {}, "สมัครสมาชิก"), closed, form("สร้างบัญชี", async () => {
      if (!name.value.trim()) throw { message: "กรุณาใส่ชื่อ" };
      if (pw.value !== pw2.value) throw { message: "รหัสผ่านสองช่องไม่ตรงกัน" };
      await signUp(name.value.trim(), email.value.trim(), pw.value);
    }, field("ชื่อที่ใช้แสดง", name), field("อีเมล", email), field("รหัสผ่าน", pw, "อย่างน้อย 8 ตัวอักษร"), field("ยืนยันรหัสผ่าน", pw2)),
      h("p", { class: "links" }, h("a", { href: "#/login" }, "มีบัญชีแล้ว เข้าสู่ระบบ"))],
    reset: () => [h("h1", {}, "ตั้งรหัสผ่านใหม่"), h("p", {}, "ใส่อีเมลที่สมัครไว้ ระบบจะส่งลิงก์ตั้งรหัสผ่านให้"),
      form("ส่งลิงก์", async () => { await S.be.resetPassword(email.value.trim()); toast("ถ้าอีเมลนี้มีบัญชี ลิงก์จะส่งไปถึงในไม่กี่นาที"); }, field("อีเมล", email)),
      h("p", { class: "links" }, h("a", { href: "#/login" }, "กลับไปเข้าสู่ระบบ"))],
  };
  function form(label, job, ...fields) {
    submit = h("button", { class: "primary big", type: "submit" }, label);
    return h("form", { onsubmit: (e) => { e.preventDefault(); run(submit, job); } }, fields, submit);
  }
  const box = h("div", { class: "authbox" });
  fill(box, views[kind]());
  if (demo) box.append(h("div", { class: "demo-in" }, h("h2", {}, "ลองใช้โดยไม่ต้องสมัคร"), h("div", { class: "row" },
    h("button", { type: "button", class: "ghost", onclick: () => S.be.signInAs("member") }, "เข้าเป็นสมาชิก"),
    h("button", { type: "button", class: "ghost", onclick: () => S.be.signInAs("admin") }, "เข้าเป็นแอดมิน")),
    h("small", {}, "บัญชีที่สมัครในโหมดสาธิตอยู่ในเบราว์เซอร์นี้เท่านั้น อย่าใช้รหัสผ่านจริง")));
  const el = h("main", { class: "auth" }, h("section", { class: "poster" }, h("div", {}, h("p", { class: "brand" }, "VerdantPulse"), h("p", { class: "tagline" }, "ดูแลต้นไม้ผ่าน ESP32 ได้จากทุกที่")), scene.el), h("section", { class: "authside" }, box));
  return { el, update() {
    if (kind !== "signup") return;
    closed.hidden = S.settings.signupOpen;
    if (!S.settings.signupOpen) submit.disabled = true;
  } };
}
