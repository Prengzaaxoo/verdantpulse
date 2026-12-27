#pragma once
// แปลง JSON ของ INPUT / OUTPUT / เงื่อนไข เป็นโครงสร้างที่เฟิร์มแวร์ใช้ และปฏิเสธค่าที่อันตรายก่อนบันทึก
#include <string.h>
#include <ArduinoJson.h>
#include "vp_logic.h"

inline InType inType(const char* s) {
  static const char* N[] = {"", "soil", "ldr", "analog", "dht11", "dht22", "ds18b20", "float", "pir", "button"};
  for (uint8_t i = 1; i < 10; i++) if (!strcmp(s, N[i])) return (InType)i;
  return IN_NONE;
}
inline OutType outType(const char* s) {
  static const char* N[] = {"", "pump", "valve", "light", "fan", "mist", "other"};
  for (uint8_t i = 1; i < 7; i++) if (!strcmp(s, N[i])) return (OutType)i;
  return OUT_NONE;
}
inline Mode modeOf(const char* s) { return !strcmp(s, "auto") ? MODE_AUTO : !strcmp(s, "off") ? MODE_OFF : MODE_MANUAL; }
inline const char* modeName(Mode m) { return m == MODE_AUTO ? "auto" : m == MODE_OFF ? "off" : "manual"; }
inline const char* srcName(uint8_t s) { return s == SRC_RULE ? "rule" : s == SRC_TIME ? "time" : "manual"; }

// "i0" -> 0, "i0h" -> 1, "i3" -> 6
inline int channelOf(const char* s) {
  if (s[0] != 'i' || s[1] < '0' || s[1] >= '0' + MAX_IN) return -1;
  const int n = (s[1] - '0') * 2;
  return !s[2] ? n : (s[2] == 'h' && !s[3]) ? n + 1 : -1;
}
inline bool channelExists(const Setup& s, int ch) {
  if (ch < 0) return false;
  const InType t = s.in[ch / 2].type;
  return t != IN_NONE && (ch % 2 == 0 || isDht(t));
}
inline bool parseCond(JsonObjectConst j, const Setup& s, Cond& c) {
  c.ch = channelOf(j["in"] | "");
  if (!channelExists(s, c.ch)) return false;
  const char* op = j["op"] | "";
  if (!strcmp(op, "lt")) c.op = OP_LT; else if (!strcmp(op, "gt")) c.op = OP_GT; else if (!strcmp(op, "is")) c.op = OP_IS; else return false;
  if (!j["v"].is<float>()) return false;
  c.v = j["v"];
  return true;
}

// คืน nullptr เมื่อใช้ได้ มิฉะนั้นคืนรหัสข้อผิดพลาด และไม่ควรนำ out ไปใช้
inline const char* parseSetup(JsonObjectConst j, Setup& out) {
  Setup s;
  uint64_t taken = 0;
  char k[4];
  for (uint8_t i = 0; i < MAX_IN; i++) {
    k[0] = 'i'; k[1] = '0' + i; k[2] = 0;
    JsonObjectConst o = j["in"][k];
    if (o.isNull()) continue;
    In& n = s.in[i];
    n.type = inType(o["type"] | "");
    const int pin = o["pin"] | -1;
    if (n.type == IN_NONE) return "in_type";
    if (!pinOkIn(n.type, pin)) return "in_pin";
    if (taken >> pin & 1) return "pin_twice";
    taken |= 1ULL << pin;
    n.pin = pin; n.a = o["a"] | 0; n.b = o["b"] | 4095; n.low = o["low"] | true;
    if (isAnalog(n.type) && n.a == n.b) return "in_cal";
  }
  for (uint8_t i = 0; i < MAX_OUT; i++) {
    k[0] = 'o'; k[1] = '0' + i; k[2] = 0;
    JsonObjectConst o = j["out"][k];
    if (o.isNull()) continue;
    Out& n = s.out[i];
    n.type = outType(o["type"] | "");
    const int pin = o["pin"] | -1;
    if (n.type == OUT_NONE) return "out_type";
    if (!pinOkOut(pin)) return "out_pin";
    if (taken >> pin & 1) return "pin_twice";
    taken |= 1ULL << pin;
    n.pin = pin; n.low = o["low"] | true;
  }
  for (uint8_t i = 0; i < MAX_RULES; i++) {
    k[0] = 'r'; k[1] = '0' + i; k[2] = 0;
    JsonObjectConst o = j["rules"][k];
    if (o.isNull()) continue;
    Rule& r = s.rules[i];
    const char* to = o["out"] | "";
    if (to[0] != 'o' || to[1] < '0' || to[1] >= '0' + MAX_OUT || to[2] || s.out[to[1] - '0'].type == OUT_NONE) return "rule_out";
    r.out = to[1] - '0';
    const OutType type = s.out[r.out].type;
    r.used = true; r.on = o["on"] | false; r.hold = (o["hold"] | false) && !isWater(type);
    r.sec = clampSec(type, o["sec"] | 20);
    const int gap = o["gap"] | 60;
    r.gap = gap < 1 ? 1 : gap > 1440 ? 1440 : gap;
    r.timed = o["t"].is<int>();
    if (r.timed) { r.t = o["t"]; r.days = o["days"] | 0; r.hold = false; if (r.t > 1439) return "rule_time"; }
    if (!o["c0"].isNull() && !parseCond(o["c0"], s, r.c[0])) return "rule_cond";
    if (!o["c1"].isNull() && !parseCond(o["c1"], s, r.c[1])) return "rule_cond";
    if (!r.timed && r.c[0].ch < 0) return "rule_cond";
    r.hasEnd = !r.timed && r.c[0].op != OP_IS && o["end"].is<float>();
    if (r.hasEnd) {
      r.end = o["end"];
      if (r.c[0].op == OP_LT ? r.end <= r.c[0].v : r.end >= r.c[0].v) return "rule_end";
    }
    if (r.hold && r.c[0].op != OP_IS && !r.hasEnd) return "rule_end";   // กันรีเลย์กระพริบรอบจุดเดียวกัน
  }
  out = s;
  return nullptr;
}
