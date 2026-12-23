import { h, field, run, text, confirmBox } from "../ui.js";
import { S, rename } from "../store.js";

export function account() {
  const name = h("input", { id: "acc-name", required: true, maxlength: 60, autocomplete: "name", value: S.profile?.name || "" });
  const oldPw = h("input", { type: "password", id: "pw-old", required: true, autocomplete: "current-password" });
  const newPw = h("input", { type: "password", id: "pw-new", required: true, minlength: 8, autocomplete: "new-password" });
  const mail = h("p", { class: "muted" });
  const el = h("div", { class: "wrap band narrow" }, h("header", {}, h("h1", {}, "บัญชีของฉัน"), mail),
    h("form", { class: "block", onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) run(e.submitter, () => rename(name.value.trim()), "บันทึกชื่อแล้ว"); } }, h("h2", {}, "ข้อมูลส่วนตัว"), field("ชื่อที่ใช้แสดง", name), h("button", { class: "primary" }, "บันทึกชื่อ")),
    h("form", { class: "block", onsubmit: async (e) => { e.preventDefault(); if (await run(e.submitter, () => S.be.changePassword(oldPw.value, newPw.value), "เปลี่ยนรหัสผ่านแล้ว")) oldPw.value = newPw.value = ""; } }, h("h2", {}, "เปลี่ยนรหัสผ่าน"),
      h("input", { type: "email", autocomplete: "username", value: S.user?.email || "", hidden: true }), field("รหัสผ่านปัจจุบัน", oldPw), field("รหัสผ่านใหม่", newPw, "อย่างน้อย 8 ตัวอักษร"), h("button", { class: "primary" }, "เปลี่ยนรหัสผ่าน")),
    h("div", { class: "block row" }, h("button", { class: "ghost", onclick: () => S.be.signOut() }, "ออกจากระบบ"),
      S.be.kind === "demo" && h("button", { class: "ghost dangert", onclick: async () => { if (await confirmBox("ล้างข้อมูลสาธิต", "บัญชีและอุปกรณ์ที่สร้างในโหมดสาธิตจะหายทั้งหมด", "ล้างข้อมูล")) S.be.resetDemo(); } }, "ล้างข้อมูลสาธิต")));
  return { el, update() { text(mail, S.user?.email || ""); } };
}
