// ─────────────────────────────────────────────────────────────
//  ตั้งค่า VerdantPulse
//  1) คัดลอกค่า firebaseConfig จาก Firebase Console > Project settings > Your apps
//  2) วางแทนค่าว่างด้านล่าง แล้ว push ขึ้น GitHub
//
//  ถ้า apiKey ยังว่าง เว็บจะทำงานใน "โหมดสาธิต" (ข้อมูลจำลอง อยู่ในเบราว์เซอร์นี้เท่านั้น)
//  apiKey ของ Firebase ฝั่งเว็บไม่ใช่ความลับ สิ่งที่ป้องกันข้อมูลคือ database.rules.json
// ─────────────────────────────────────────────────────────────
export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  databaseURL: "",
  projectId: "",
  appId: "",
};

// สำหรับนักพัฒนา: เปิดเว็บด้วย http://localhost:.../?emulator เพื่อใช้ Firebase Emulator ในเครื่อง
export const emulator = { authUrl: "http://127.0.0.1:9099", dbHost: "127.0.0.1", dbPort: 9000 };
