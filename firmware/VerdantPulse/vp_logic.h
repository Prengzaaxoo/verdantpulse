#pragma once
// ตรรกะการตัดสินใจล้วน ๆ ไม่แตะฮาร์ดแวร์ จึงทดสอบบนคอมพิวเตอร์ได้ (ดู tools/logic_test.cpp)
// js/engine.js คือฉบับ JavaScript ของไฟล์นี้ แก้ที่ใดต้องแก้ให้ตรงกันทั้งสองที่
#include <stdint.h>
#include <math.h>

enum Mode : uint8_t { MODE_MANUAL, MODE_AUTO, MODE_OFF };
enum InType : uint8_t { IN_NONE, IN_SOIL, IN_LDR, IN_ANALOG, IN_DHT11, IN_DHT22, IN_DS18B20, IN_FLOAT, IN_PIR, IN_BUTTON };
enum OutType : uint8_t { OUT_NONE, OUT_PUMP, OUT_VALVE, OUT_LIGHT, OUT_FAN, OUT_MIST, OUT_OTHER };
enum Src : uint8_t { SRC_NONE, SRC_MANUAL, SRC_RULE, SRC_TIME };
enum Op : uint8_t { OP_LT, OP_GT, OP_IS };

static const uint8_t MAX_IN = 6, MAX_OUT = 6, MAX_RULES = 10, MAX_CH = MAX_IN * 2;   // ช่องคู่ = ค่าหลัก ช่องคี่ = ความชื้นของ DHT
static const uint16_t WATER_MAX_SEC = 300;      // เพดานเวลาปั๊มและวาล์วต่อครั้ง ไม่ว่าคำสั่งจะมาจากไหน
static const uint32_t OTHER_MAX_SEC = 43200;    // อุปกรณ์อื่นตั้งเวลาได้ไม่เกิน 12 ชั่วโมงต่อครั้ง
static const uint32_t COMMAND_TTL_MS = 30000;   // คำสั่งเก่ากว่านี้ถือว่าหมดอายุ

struct In { InType type = IN_NONE; uint8_t pin = 0; int16_t a = 0, b = 4095; bool low = true; };
struct Out { OutType type = OUT_NONE; uint8_t pin = 0; bool low = true; };
struct Cond { int8_t ch = -1; Op op = OP_LT; float v = 0; };
struct Rule {
  bool used = false, on = false, hold = false, timed = false, hasEnd = false;
  int8_t out = -1;
  uint32_t sec = 20;
  uint16_t gap = 60, t = 0;
  uint8_t days = 0;
  float end = 0;
  Cond c[2];
};
struct Setup { In in[MAX_IN]; Out out[MAX_OUT]; Rule rules[MAX_RULES]; };
struct Values { float v[MAX_CH]; Values() { for (float& x : v) x = NAN; } };   // NAN = อ่านไม่ได้

inline bool isWater(OutType t) { return t == OUT_PUMP || t == OUT_VALVE; }
inline bool isAnalog(InType t) { return t == IN_SOIL || t == IN_LDR || t == IN_ANALOG; }
inline bool isDht(InType t) { return t == IN_DHT11 || t == IN_DHT22; }
inline bool isDigital(InType t) { return t == IN_FLOAT || t == IN_PIR || t == IN_BUTTON; }

inline uint32_t clampSec(OutType type, long s) {
  const long hi = isWater(type) ? WATER_MAX_SEC : OTHER_MAX_SEC;
  return s < 1 ? 1 : (s > hi ? hi : s);
}

// แปลงค่า ADC เป็นเปอร์เซ็นต์ (a = ค่าที่ 0%, b = ค่าที่ 100%) เซนเซอร์ดินที่ให้ค่านอกช่วงปกติถือว่าเสียหรือสายหลุด
inline float analogPercent(InType type, int raw, int a, int b) {
  if (a == b) return NAN;
  if (type == IN_SOIL) {
    const int lo = a < b ? a : b, hi = a < b ? b : a;
    if (raw < lo - 500 || raw > hi + 700 || raw < 50 || raw > 4090) return NAN;
  }
  const float p = 100.0f * (float)(raw - a) / (float)(b - a);
  return p < 0 ? 0 : (p > 100 ? 100 : p);
}

inline bool commandFresh(int64_t nowMs, int64_t atMs) { return nowMs - atMs <= COMMAND_TTL_MS && atMs - nowMs <= COMMAND_TTL_MS; }

inline bool condTrue(const Cond& c, const Values& x) {
  if (c.ch < 0 || c.ch >= MAX_CH || isnan(x.v[c.ch])) return false;
  const float v = x.v[c.ch];
  return c.op == OP_LT ? v < c.v : c.op == OP_GT ? v > c.v : (v > 0.5f) == (c.v > 0.5f);
}
inline bool condsTrue(const Rule& r, const Values& x) {
  for (const Cond& c : r.c) if (c.ch >= 0 && !condTrue(c, x)) return false;
  return true;
}

// น้ำหมดเมื่อมีลูกลอยตัวใดบอกว่าไม่มีน้ำ ถ้าไม่ได้ติดตั้งลูกลอยจะไม่ล็อกปั๊ม
inline bool tankOk(const Setup& s, const Values& x) {
  for (uint8_t i = 0; i < MAX_IN; i++) if (s.in[i].type == IN_FLOAT && !(x.v[i * 2] > 0.5f)) return false;
  return true;
}

struct Clock { bool ready = false; int wday = 0, minute = 0; int64_t stamp = 0; };   // stamp = นาทีนับจาก epoch

// sinceSec = เวลาตั้งแต่ปลายทางนี้ทำงานครั้งก่อน, suppressed = ผู้ใช้กดปิดเองขณะเงื่อนไขยังจริง
inline bool ruleShouldStart(const Rule& r, const Values& x, uint32_t sinceSec, bool suppressed, const Clock& k, int64_t firedStamp) {
  if (!r.used || !r.on || r.out < 0) return false;
  if (r.timed) return k.ready && r.t == k.minute && ((r.days >> k.wday) & 1) && firedStamp != k.stamp && condsTrue(r, x);
  if (r.c[0].ch < 0 || !condsTrue(r, x)) return false;
  return r.hold ? !suppressed : sinceSec >= (uint32_t)r.gap * 60;
}

inline bool reachedEnd(const Rule& r, float v) { return r.c[0].op == OP_LT ? v >= r.end : v <= r.end; }

// คืนเหตุผลที่ต้องปิด หรือ nullptr ถ้ายังทำงานต่อได้ (limitMs 0 = เปิดค้างจนกว่าจะสั่งปิด)
inline const char* stopReason(OutType type, Mode mode, Src src, const Rule* r, const Values& x, bool tank, uint32_t ranMs, uint32_t limitMs) {
  if (type == OUT_PUMP && !tank) return "tank";
  if (mode == MODE_OFF) return "mode";
  if (src != SRC_MANUAL && mode != MODE_AUTO) return "mode";
  if (src != SRC_MANUAL && (!r || !r->used || !r->on)) return "mode";
  if (src == SRC_RULE) {
    const Cond& c = r->c[0];
    const float v = c.ch >= 0 ? x.v[c.ch] : NAN;
    if (isnan(v)) return "sensor";
    if (r->hasEnd && c.op != OP_IS) { if (reachedEnd(*r, v)) return "end"; }
    else if (r->hold && !condTrue(c, x)) return "end";
    if (r->hold && r->c[1].ch >= 0 && !condTrue(r->c[1], x)) return "end";
  }
  if (limitMs && ranMs >= limitMs) return "done";
  if (isWater(type) && ranMs >= (uint32_t)WATER_MAX_SEC * 1000) return "done";
  return nullptr;
}

// ── ขาของ ESP32 รุ่นมาตรฐาน (WROOM-32) ──
// ไม่ให้ใช้: 0 2 5 12 15 (กำหนดโหมดบูต) 1 3 (USB) 6-11 (แฟลช)
inline bool pinData(int p) { return p == 4 || p == 13 || p == 14 || (p >= 16 && p <= 19) || (p >= 21 && p <= 23) || (p >= 25 && p <= 27) || p == 32 || p == 33; }
inline bool pinInputOnly(int p) { return p == 34 || p == 35 || p == 36 || p == 39; }
inline bool pinOkOut(int p) { return pinData(p) && p != 14; }      // GPIO14 ส่งสัญญาณตอนบูต รีเลย์จะกระตุก
inline bool pinOkIn(InType t, int p) {
  if (isAnalog(t)) return p == 32 || p == 33 || pinInputOnly(p);   // ADC2 ใช้พร้อม Wi-Fi ไม่ได้
  if (t == IN_PIR) return pinData(p) || pinInputOnly(p);           // โมดูลดันสัญญาณเอง ไม่ต้องพึ่งตัวต้านทานในชิป
  return pinData(p);
}
