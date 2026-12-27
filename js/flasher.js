// อัปโหลดเฟิร์มแวร์และคุยกับ ESP32 ผ่านสาย USB ด้วย Web Serial (Chrome หรือ Edge บนคอมพิวเตอร์เท่านั้น)
const BIN = "firmware/bin/";
export const supported = () => "serial" in navigator;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class UsbError extends Error { constructor(code, detail) { super(detail || code); this.code = code; } }

export const USB_ERRORS = {
  no_port: "ยังไม่ได้เลือกพอร์ต ถ้าไม่มีพอร์ตให้เลือก ลองเปลี่ยนสาย USB เป็นแบบส่งข้อมูลได้ หรือติดตั้งไดรเวอร์ CP210x หรือ CH340",
  no_picker: "เบราว์เซอร์นี้ไม่เปิดหน้าต่างให้เลือกพอร์ต คัดลอกที่อยู่เว็บไปเปิดใน Google Chrome หรือ Microsoft Edge โดยตรง (เบราว์เซอร์ที่ฝังอยู่ในแอปอื่นใช้ไม่ได้)",
  busy: "เปิดพอร์ตไม่ได้ ปิดโปรแกรมอื่นที่ใช้พอร์ตนี้อยู่ เช่น Arduino IDE แล้วลองใหม่",
  connect: "ESP32 ไม่ตอบ กดปุ่ม BOOT บนบอร์ดค้างไว้ แล้วกดอัปโหลดอีกครั้ง ปล่อยเมื่อเริ่มนับเปอร์เซ็นต์",
  chip: "บอร์ดนี้ไม่ใช่ ESP32 รุ่นมาตรฐาน (WROOM-32) ยังไม่รองรับ",
  download: "โหลดไฟล์เฟิร์มแวร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่",
  write: "เขียนข้อมูลลง ESP32 ไม่สำเร็จ ลองเปลี่ยนสายหรือช่อง USB แล้วอัปโหลดใหม่",
  silent: "อัปโหลดแล้วแต่ ESP32 ไม่ตอบ ลองกดปุ่ม EN บนบอร์ด หรือถอดสายเสียบใหม่แล้วลองอีกครั้ง",
  lost: "สาย USB หลุด เสียบใหม่แล้วลองอีกครั้ง",
};
export const SETUP_ERRORS = {
  in_pin: "ขา INPUT ไม่ถูกต้อง", out_pin: "ขา OUTPUT ไม่ถูกต้อง", pin_twice: "มีขาที่ใช้ซ้ำกัน", rule_end: "ค่าที่ให้หยุดในเงื่อนไขไม่ถูกต้อง", too_big: "การตั้งค่ายาวเกินไป ลดจำนวนเงื่อนไข", storage: "ESP32 บันทึกไม่ได้ ลองอัปโหลดใหม่",
};

export async function choosePort() {
  const t = performance.now();
  try { return await navigator.serial.requestPort(); } catch (e) {
    // ถูกยกเลิกเร็วกว่าที่คนจะกดทัน = เบราว์เซอร์ไม่ได้แสดงหน้าต่างเลือกพอร์ตเลย
    throw new UsbError(e.name !== "NotFoundError" ? "busy" : performance.now() - t < 300 ? "no_picker" : "no_port", e.message);
  }
}

/** ช่องคุยกับเฟิร์มแวร์ ข้อความของเราขึ้นต้นด้วย @VP บรรทัดอื่นคือบันทึกทั่วไป */
export class Link {
  constructor(port, log = () => {}) { this.port = port; this.log = log; this.inbox = []; this.open = false; }
  async start() {
    try { await this.port.open({ baudRate: 115200, bufferSize: 16384 }); } catch (e) { throw new UsbError("busy", e.message); }
    this.open = true;
    this.pump = this.#read();
  }
  async #read() {
    const dec = new TextDecoder();
    let buf = "";
    while (this.open && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) { this.#line(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
          if (buf.length > 20000) buf = "";
        }
      } catch (e) { if (e.name === "NetworkError") { this.lost = true; break; } } finally { this.reader.releaseLock(); }
      if (!this.open) break;
    }
  }
  #line(l) {
    if (!l.startsWith("@VP ")) { if (l) this.log(l); return; }
    try { this.inbox.push(JSON.parse(l.slice(4))); } catch { /* บรรทัดขาดตอนรีเซ็ต */ }
  }
  /** รีเซ็ตเข้าโปรแกรมปกติ: EN ลงต่ำแล้วปล่อย โดยไม่กด IO0 */
  async reset() {
    this.inbox = [];
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await sleep(120);
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
  }
  async send(o) {
    const w = this.port.writable.getWriter();
    try { await w.write(new TextEncoder().encode(JSON.stringify(o) + "\n")); } finally { w.releaseLock(); }
  }
  async wait(kind, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) {
      if (this.lost) throw new UsbError("lost");
      const i = this.inbox.findIndex((m) => m.r === kind);
      if (i >= 0) return this.inbox.splice(i, 1)[0];
    }
    return null;
  }
  async ask(o, ms = 4000) {
    this.inbox = this.inbox.filter((m) => m.r !== o.c);
    await this.send(o);
    return this.wait(o.c, ms);
  }
  async close() {
    if (!this.open) return;
    this.open = false;
    try { await this.reader?.cancel(); } catch { /* หลุดไปแล้ว */ }
    await this.pump?.catch(() => {});
    try { await this.port.close(); } catch { /* หลุดไปแล้ว */ }
  }
}

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function download() {
  try {
    const m = await (await fetch(BIN + "manifest.json", { cache: "no-cache" })).json();
    const files = await Promise.all(m.parts.map(async (p) => {
      const r = await fetch(`${BIN}${p.file}?v=${p.sha256.slice(0, 12)}`);
      if (!r.ok) throw new Error(`${p.file} ${r.status}`);
      const data = await r.arrayBuffer();
      if (hex(await crypto.subtle.digest("SHA-256", data)) !== p.sha256) throw new Error(`${p.file} ไม่ครบ`);
      return { data: new Uint8Array(data), address: p.address };
    }));
    return { ...m, files };
  } catch (e) { throw new UsbError("download", e.message); }
}

/**
 * ให้ ESP32 ที่เสียบอยู่มีเฟิร์มแวร์รุ่นล่าสุด แล้วคืน {link, info} ที่พร้อมคุย
 * ถ้าบอร์ดมีรุ่นเดียวกันอยู่แล้วจะข้ามการเขียน
 */
export async function prepareBoard(port, { onStage = () => {}, onProgress = () => {}, log = () => {}, force = false } = {}) {
  onStage("check");
  const fw = await download();
  if (!force) {
    const link = new Link(port, log);
    await link.start();
    let info = null;
    try { await link.reset(); info = await link.wait("boot", 3500); } catch { /* ไม่ใช่เฟิร์มแวร์ของเรา */ }
    if (info?.fw === fw.version) return { link, info, flashed: false };
    await link.close();
  }
  onStage("connect");
  const { ESPLoader, Transport } = await import("./vendor/esptool-0.8.0.js");
  const transport = new Transport(port, false);
  const terminal = { clean() {}, writeLine: log, write: log };
  try {
    const loader = new ESPLoader({ transport, baudrate: 115200, romBaudrate: 115200, terminal });
    try { await loader.main(); } catch (e) { throw new UsbError(/open|lock/i.test(e.message) ? "busy" : "connect", e.message); }
    if (loader.chip.CHIP_NAME !== fw.chip) throw new UsbError("chip", loader.chip.CHIP_NAME);
    onStage("write");
    const total = fw.files.reduce((a, f) => a + f.data.length, 0), done = fw.files.map((_, i) => fw.files.slice(0, i).reduce((a, f) => a + f.data.length, 0));
    try {
      await loader.writeFlash({ fileArray: fw.files, flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: force, compress: true,
        reportProgress: (i, n, of) => onProgress((done[i] + (n / of) * fw.files[i].data.length) / total) });
    } catch (e) { throw new UsbError("write", e.message); }
  } finally { try { await transport.disconnect(); } catch { /* ปิดไปแล้ว */ } }
  onStage("boot");
  const link = new Link(port, log);
  await link.start();
  await link.reset();
  const info = await link.wait("boot", 12000);
  if (info) return { link, info, flashed: true };
  await link.close();
  throw new UsbError("silent");
}
