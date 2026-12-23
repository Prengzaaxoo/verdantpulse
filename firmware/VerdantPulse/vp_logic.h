#pragma once
// ตรรกะการตัดสินใจล้วน ๆ ไม่แตะฮาร์ดแวร์ จึงทดสอบบนคอมพิวเตอร์ได้ (ดู tools/logic_test.cpp)
#include <stdint.h>

enum Mode : uint8_t { MODE_MANUAL, MODE_AUTO, MODE_SCHEDULE, MODE_OFF };
enum Src : uint8_t { SRC_NONE, SRC_MANUAL, SRC_AUTO, SRC_SCHEDULE };

static const uint16_t HARD_MAX_SEC = 300;       // เพดานเวลาปั๊มต่อครั้ง ไม่ว่าคำสั่งจะมาจากไหน
static const uint32_t COMMAND_TTL_MS = 30000;   // คำสั่งเก่ากว่านี้ถือว่าหมดอายุ
static const uint8_t MAX_SLOTS = 6;

struct Slot { bool on; uint16_t t; uint8_t days; uint16_t sec; };
struct Config {
  Mode mode = MODE_MANUAL;
  uint8_t dry = 35, wet = 60;
  uint16_t sec = 20, gap = 60;
  bool light = false;
  Slot slots[MAX_SLOTS] = {};
};

inline uint16_t clampSec(long s) { return s < 1 ? 1 : (s > HARD_MAX_SEC ? HARD_MAX_SEC : (uint16_t)s); }

// แปลงค่า ADC เป็นเปอร์เซ็นต์ คืนค่า -1 เมื่อค่าอยู่นอกช่วงที่เซนเซอร์ปกติให้ได้
inline float soilPercent(int raw, int rawDry, int rawWet) {
  const int lo = rawDry < rawWet ? rawDry : rawWet, hi = rawDry < rawWet ? rawWet : rawDry;
  if (raw < lo - 500 || raw > hi + 700 || raw < 50 || raw > 4090) return -1;
  float p = 100.0f * (float)(rawDry - raw) / (float)(rawDry - rawWet);
  return p < 0 ? 0 : (p > 100 ? 100 : p);
}

inline bool commandFresh(int64_t nowMs, int64_t atMs) { return nowMs - atMs <= COMMAND_TTL_MS && atMs - nowMs <= COMMAND_TTL_MS; }

// โหมดอัตโนมัติ: เริ่มเมื่อดินแห้ง ถังมีน้ำ เซนเซอร์ปกติ และพักครบเวลาแล้ว
inline bool autoShouldStart(const Config& c, float soil, bool tankOk, uint32_t sinceLastSec) {
  return c.mode == MODE_AUTO && tankOk && soil >= 0 && soil < c.dry && sinceLastSec >= (uint32_t)c.gap * 60;
}

// คืนจำนวนวินาทีที่ต้องรด หรือ 0 ถ้านาทีนี้ไม่มีรอบ (wday: 0 = อาทิตย์)
inline uint16_t scheduleDue(const Config& c, int wday, int minuteOfDay) {
  if (c.mode != MODE_SCHEDULE) return 0;
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    const Slot& s = c.slots[i];
    if (s.on && s.t == minuteOfDay && ((s.days >> wday) & 1)) return clampSec(s.sec);
  }
  return 0;
}

// คืนเหตุผลที่ต้องหยุดปั๊ม หรือ nullptr ถ้ายังรดต่อได้
inline const char* pumpStopReason(const Config& c, Src src, uint32_t ranMs, uint32_t limitMs, bool tankOk, float soil) {
  if (!tankOk) return "tank";
  if (c.mode == MODE_OFF) return "mode";
  if ((src == SRC_AUTO && c.mode != MODE_AUTO) || (src == SRC_SCHEDULE && c.mode != MODE_SCHEDULE)) return "mode";
  if (src == SRC_AUTO && soil >= c.wet) return "wet";
  if (ranMs >= limitMs || ranMs >= (uint32_t)HARD_MAX_SEC * 1000) return "done";
  return nullptr;
}
