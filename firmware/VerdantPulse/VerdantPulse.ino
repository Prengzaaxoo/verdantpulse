/*
  VerdantPulse: เฟิร์มแวร์กลางสำหรับ ESP32 ตัวเดียวใช้ได้ทุกการต่อวงจร

  ปกติไม่ต้องเปิดไฟล์นี้ หน้าเว็บอัปโหลดไฟล์ที่คอมไพล์แล้ว (firmware/bin) ผ่าน USB ให้เอง
  แล้วส่ง Wi-Fi รหัสอุปกรณ์ INPUT / OUTPUT และเงื่อนไขตามไปทางสาย USB
  ในโค้ดและไฟล์ที่คอมไพล์แล้วจึงไม่มีรหัสของใครอยู่เลย

  โครงสร้าง
  - loop()    คุมเซนเซอร์ รีเลย์ และ USB ไม่แตะเครือข่ายเลย ปั๊มจึงหยุดตรงเวลาแม้เน็ตค้าง
  - netTask() คุยกับ Firebase บนอีกคอร์หนึ่ง

  ไลบรารี: ArduinoJson 7, DHT sensor library (Adafruit), OneWire, DallasTemperature
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <time.h>
#include <algorithm>
#include "vp_logic.h"
#include "vp_setup.h"
#include "google_roots.h"

static const char* FW = "2.0.0";
static const int PIN_LED = 2;
static const uint32_t POLL_MS = 3000, STATE_MS = 15000, TOKEN_MS = 50UL * 60000;
static const uint32_t SLOT_SEC = 600, SLOT_COUNT = 1008;   // ทุก 10 นาที เก็บวน 7 วัน
static const uint32_t STALE_MS = 30000;                    // เซนเซอร์เงียบนานกว่านี้ถือว่าเสีย
static const size_t LINE_MAX_LEN = 8192, SETUP_MAX = 6000;

struct Command { char id[41]; int8_t out; bool on, usb; uint32_t sec; int64_t at; };
struct Ack { char id[41]; char result[20]; int8_t out; bool usb; };
struct Event { int64_t t; int8_t out, rule; uint8_t src; char end[10]; uint32_t sec; float before, after; };
struct Run { bool on = false; Src src = SRC_NONE; int8_t rule = -1; uint32_t startMs = 0, limitMs = 0, offMs = 0; float before = NAN; bool ran = false; };
struct Identity { String ssid, pass, id, email, key, api, db; };

Preferences prefs;
SemaphoreHandle_t lock;
QueueHandle_t cmdQ, ackQ, eventQ;
void netTask(void*);

// ใช้ร่วมกันสองคอร์ อ่านเขียนภายใต้ lock เท่านั้น
Setup setupCfg;
Mode mode = MODE_MANUAL;
uint32_t setupRev = 0;
Values values;
Run runs[MAX_OUT];
int64_t lastRunMs[MAX_OUT] = {}, lastWaterMs = 0;
int rawIn[MAX_IN] = {};
volatile bool stateDirty = true, scanAsked = false;
volatile uint32_t restartAt = 0;
volatile uint8_t wifiReason = 0;
const char* volatile cloudState = "none";       // none | wait | ok | signin | denied
const char* setupError = nullptr;
Identity me;                                    // เขียนเฉพาะตอนบูต หรือก่อนรีสตาร์ต

// ใช้เฉพาะคอร์ 1
DHT* dhts[MAX_IN] = {};
OneWire* wires[MAX_IN] = {};
DallasTemperature* dallas[MAX_IN] = {};
uint32_t goodAt[MAX_CH] = {};
bool suppressed[MAX_RULES] = {};
int64_t fired[MAX_RULES] = {};

String saved(const char* k) { return prefs.isKey(k) ? prefs.getString(k) : String(); }

struct Guard { Guard() { xSemaphoreTake(lock, portMAX_DELAY); } ~Guard() { xSemaphoreGive(lock); } };

int64_t epochMs() { struct timeval tv; gettimeofday(&tv, nullptr); return (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000; }
bool timeReady() { return time(nullptr) > 1700000000; }
bool hasIdentity() { return me.ssid.length() && me.id.length() && me.email.length() && me.key.length() && me.api.length() && me.db.length(); }
void drive(uint8_t o, bool on) { digitalWrite(setupCfg.out[o].pin, on != setupCfg.out[o].low ? HIGH : LOW); }
String keyName(char c, int i, bool h = false) { String s(c); s += i; if (h) s += 'h'; return s; }

// ข้อความที่คุยกับหน้าเว็บผ่าน USB ขึ้นต้นด้วย @VP เสมอ เพื่อแยกจากบันทึกทั่วไป
void reply(JsonDocument& d) { String s; serializeJson(d, s); Serial.print("@VP " + s + "\n"); }   // serializeJson ล้างข้อความเดิมใน String

// ═════════ คอร์ 1: เซนเซอร์และรีเลย์ ═════════
float firstSoil() { for (uint8_t i = 0; i < MAX_IN; i++) if (setupCfg.in[i].type == IN_SOIL) return values.v[i * 2]; return NAN; }

void outStart(uint8_t o, Src src, int8_t rule, uint32_t sec) {   // เรียกขณะถือ lock
  Run& r = runs[o];
  const OutType type = setupCfg.out[o].type;
  r.on = true; r.src = src; r.rule = rule; r.startMs = millis(); r.limitMs = sec ? clampSec(type, sec) * 1000 : 0; r.before = firstSoil(); r.ran = true;
  if (timeReady()) {
    lastRunMs[o] = epochMs();
    if (isWater(type)) lastWaterMs = lastRunMs[o];
    // จำเฉพาะงานที่ต้องพักก่อนทำซ้ำ บันทึกก่อนเปิดรีเลย์ เผื่อไฟตกตอนปั๊มออกตัว
    if (isWater(type) || (src == SRC_RULE && !setupCfg.rules[rule].hold)) prefs.putBytes("runs", lastRunMs, sizeof(lastRunMs));
  }
  drive(o, true);
  stateDirty = true;
  Serial.printf("OUT%u เปิด (%s) %u วินาที\n", o, srcName(src), (unsigned)sec);
}
void outStop(uint8_t o, const char* why) {        // เรียกขณะถือ lock
  Run& r = runs[o];
  drive(o, false);
  if (!r.on) return;
  Event e{};
  e.t = epochMs(); e.out = o; e.rule = r.rule; e.src = r.src; e.sec = (millis() - r.startMs + 500) / 1000; e.before = r.before; e.after = firstSoil();
  strlcpy(e.end, why, sizeof(e.end));
  r.on = false; r.offMs = millis();
  if (timeReady()) xQueueSend(eventQ, &e, 0);
  stateDirty = true;
  Serial.printf("OUT%u ปิด (%s)\n", o, why);
}
void sendAck(const Command& c, const char* result) {
  if (c.usb) { JsonDocument d; d["r"] = "test"; d["out"] = keyName('o', c.out); d["result"] = result; reply(d); return; }
  Ack a{}; strlcpy(a.id, c.id, sizeof(a.id)); strlcpy(a.result, result, sizeof(a.result)); a.out = c.out;
  xQueueSend(ackQ, &a, 0);
}
void runCommand(const Command& c) {               // เรียกขณะถือ lock
  if (c.out < 0 || c.out >= MAX_OUT || setupCfg.out[c.out].type == OUT_NONE) return sendAck(c, "no_output");
  const OutType type = setupCfg.out[c.out].type;
  Run& r = runs[c.out];
  if (!c.on) {
    // ปิดเองขณะเงื่อนไขยังจริง: พักเงื่อนไขนั้นไว้จนกว่ามันจะเป็นเท็จสักครั้ง ไม่อย่างนั้นจะเปิดกลับทันที
    if (r.on && r.rule >= 0) suppressed[r.rule] = true;
    outStop(c.out, "stopped");
    return sendAck(c, "stopped");
  }
  if (!c.usb && !commandFresh(epochMs(), c.at)) return sendAck(c, "expired");
  if (mode == MODE_OFF && !c.usb) return sendAck(c, "blocked_off");
  if (type == OUT_PUMP && !tankOk(setupCfg, values)) return sendAck(c, "blocked_tank");
  if (r.on) return sendAck(c, "busy");
  outStart(c.out, SRC_MANUAL, -1, isWater(type) ? clampSec(type, c.sec) : c.sec);
  sendAck(c, "started");
}

int readAnalog(int pin) {
  int v[15];
  for (int& x : v) { x = analogRead(pin); delay(2); }
  std::sort(v, v + 15);
  return v[7];
}
void beginHardware() {
  for (uint8_t o = 0; o < MAX_OUT; o++) {
    if (setupCfg.out[o].type == OUT_NONE) continue;
    drive(o, false); pinMode(setupCfg.out[o].pin, OUTPUT); drive(o, false);   // ตั้งระดับปิดก่อน รีเลย์จะได้ไม่กระตุก
  }
  for (uint8_t i = 0; i < MAX_IN; i++) {
    const In& n = setupCfg.in[i];
    if (isDigital(n.type)) {
      pinMode(n.pin, pinInputOnly(n.pin) ? INPUT : n.low ? INPUT_PULLUP : INPUT_PULLDOWN);
      delay(2);
      values.v[i * 2] = (digitalRead(n.pin) == LOW) == n.low ? 1 : 0;
    } else if (isDht(n.type)) { dhts[i] = new DHT(n.pin, n.type == IN_DHT11 ? DHT11 : DHT22); dhts[i]->begin(); }
    else if (n.type == IN_DS18B20) {
      wires[i] = new OneWire(n.pin); dallas[i] = new DallasTemperature(wires[i]);
      dallas[i]->begin(); dallas[i]->setWaitForConversion(false); dallas[i]->requestTemperatures();
    }
  }
}
// เก็บค่าที่อ่านได้ลงตาราง ค่าที่อ่านไม่ได้ชั่วคราวใช้ค่าเดิมไปก่อนไม่เกิน STALE_MS
void put(Values& next, uint8_t ch, float v, uint32_t ms) {
  if (!isnan(v)) { next.v[ch] = v; goodAt[ch] = ms; }
  else if (ms - goodAt[ch] > STALE_MS) next.v[ch] = NAN;
}
void sense(Values& next, uint32_t ms) {
  static uint32_t slowAt = 0;
  static uint8_t flips[MAX_IN] = {};
  static uint8_t turn = 0;
  for (uint8_t i = 0; i < MAX_IN; i++) if (isDigital(setupCfg.in[i].type)) {   // ต้องเปลี่ยนติดกัน 5 รอบ (ราว 0.5 วินาที)
    const In& n = setupCfg.in[i];
    const float v = (digitalRead(n.pin) == LOW) == n.low ? 1 : 0;
    if (v == next.v[i * 2]) flips[i] = 0;
    else if (++flips[i] >= 5) { next.v[i * 2] = v; flips[i] = 0; stateDirty = true; }
  }
  // เซนเซอร์อื่นอ่านทีละตัวต่อรอบ ลูปจึงไม่ค้างนานแม้ต่อครบ 6 ตัว
  if (ms - slowAt < 400) return;
  slowAt = ms;
  const uint8_t i = turn; turn = (turn + 1) % MAX_IN;     // ครบทุกตัวใน 2.4 วินาที
  const In& n = setupCfg.in[i];
  if (isAnalog(n.type)) { rawIn[i] = readAnalog(n.pin); put(next, i * 2, analogPercent(n.type, rawIn[i], n.a, n.b), ms); }
  else if (dhts[i]) {
    const float h = dhts[i]->readHumidity(), t = dhts[i]->readTemperature();
    put(next, i * 2, t >= -40 && t <= 85 ? t : NAN, ms); put(next, i * 2 + 1, h >= 0 && h <= 100 ? h : NAN, ms);
  } else if (dallas[i]) {
    const float t = dallas[i]->getTempCByIndex(0);
    put(next, i * 2, t > -55 && t < 85 ? t : NAN, ms);    // 85 คือค่าหลังเปิดเครื่องก่อนวัดจริง, -127 คือไม่พบเซนเซอร์
    dallas[i]->requestTemperatures();
  }
}
uint32_t sinceRun(uint8_t o, uint32_t ms) {       // วินาทีตั้งแต่ปลายทางนี้ทำงานครั้งก่อน
  const Run& r = runs[o];
  if (timeReady() && lastRunMs[o] > 0) { const int64_t s = (epochMs() - lastRunMs[o]) / 1000; return s < 0 ? 0 : (uint32_t)s; }
  if (timeReady() && !r.ran && ms > 60000) return UINT32_MAX;            // ไม่เคยทำงานเลย
  return (ms - (r.ran ? r.offMs : 0)) / 1000;      // ยังไม่รู้เวลาจริง: นับใหม่จากตอนบูต กันปั๊มวนเมื่อบอร์ดรีเซ็ตซ้ำ
}
void decide(uint32_t ms) {                        // เรียกขณะถือ lock
  Clock k;
  if (timeReady()) { const time_t now = time(nullptr); struct tm t; localtime_r(&now, &t); k.ready = true; k.wday = t.tm_wday; k.minute = t.tm_hour * 60 + t.tm_min; k.stamp = now / 60; }
  const bool tank = tankOk(setupCfg, values);
  for (uint8_t o = 0; o < MAX_OUT; o++) if (runs[o].on) {
    const Run& r = runs[o];
    const char* why = stopReason(setupCfg.out[o].type, mode, r.src, r.rule >= 0 ? &setupCfg.rules[r.rule] : nullptr, values, tank, ms - r.startMs, r.limitMs);
    if (why) outStop(o, why);
  }
  for (uint8_t i = 0; i < MAX_RULES; i++) {
    const Rule& r = setupCfg.rules[i];
    if (!r.used) continue;
    if (suppressed[i] && !condsTrue(r, values)) suppressed[i] = false;
    if (mode != MODE_AUTO || runs[r.out].on || (setupCfg.out[r.out].type == OUT_PUMP && !tank)) continue;
    if (!ruleShouldStart(r, values, sinceRun(r.out, ms), suppressed[i], k, fired[i])) continue;
    if (r.timed) { fired[i] = k.stamp; prefs.putBytes("fired", fired, sizeof(fired)); }
    outStart(r.out, r.timed ? SRC_TIME : SRC_RULE, i, r.hold ? 0 : r.sec);
  }
}

// รับค่า INPUT / OUTPUT / เงื่อนไขชุดใหม่ จาก USB หรือจากเว็บ คืนรหัสข้อผิดพลาดหรือ nullptr
const char* acceptSetup(JsonObject j, uint32_t rev) {
  Setup n;
  const char* err = parseSetup(j, n);
  if (err) return err;
  for (const char* part : {"in", "out", "rules"}) for (JsonPair p : j[part].as<JsonObject>()) p.value().as<JsonObject>().remove("name");   // ชื่อใช้แค่บนเว็บ
  String text; serializeJson(j, text);
  if (text.length() > SETUP_MAX) return "too_big";
  if (prefs.putBytes("setup", text.c_str(), text.length()) != text.length()) return "storage";
  prefs.putUInt("rev", rev);
  Guard g;
  bool sameWiring = true;
  for (uint8_t i = 0; i < MAX_IN; i++) sameWiring &= n.in[i].type == setupCfg.in[i].type && n.in[i].pin == setupCfg.in[i].pin && n.in[i].low == setupCfg.in[i].low;
  for (uint8_t o = 0; o < MAX_OUT; o++) sameWiring &= n.out[o].type == setupCfg.out[o].type && n.out[o].pin == setupCfg.out[o].pin && n.out[o].low == setupCfg.out[o].low;
  for (uint8_t o = 0; o < MAX_OUT; o++) if (setupCfg.out[o].type != OUT_NONE && runs[o].on && (!sameWiring || runs[o].src != SRC_MANUAL)) outStop(o, "mode");
  setupRev = rev; setupError = nullptr; stateDirty = true;
  if (sameWiring) { setupCfg = n; memset(suppressed, 0, sizeof(suppressed)); memset(fired, 0, sizeof(fired)); }
  else restartAt = millis() + 1500;               // เปลี่ยนขา: ปิดทุกอย่างแล้วเริ่มใหม่ให้สะอาด
  Serial.printf("รับการตั้งค่าชุดที่ %u%s\n", (unsigned)rev, sameWiring ? "" : " กำลังรีสตาร์ต");
  return nullptr;
}
void setMode(Mode m) {
  { Guard g; if (mode == m) return; mode = m; stateDirty = true; }
  prefs.putUChar("mode", m);
  Serial.printf("โหมด %s\n", modeName(m));
}

// ── คุยกับหน้าเว็บผ่าน USB ──
const char* wifiState() {
  if (!me.ssid.length()) return "none";
  if (WiFi.status() == WL_CONNECTED) return "ok";
  if (wifiReason == WIFI_REASON_NO_AP_FOUND) return "nossid";
  if (wifiReason == WIFI_REASON_AUTH_FAIL || wifiReason == WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT || wifiReason == WIFI_REASON_HANDSHAKE_TIMEOUT || wifiReason == WIFI_REASON_MIC_FAILURE) return "badpass";
  return "wait";
}
void sendInfo(const char* kind) {
  JsonDocument d;
  d["r"] = kind; d["fw"] = FW; d["id"] = me.id; d["wifi"] = wifiState(); d["cloud"] = (const char*)cloudState; d["time"] = timeReady();
  { Guard g; d["rev"] = setupRev; d["mode"] = modeName(mode); if (setupError) d["error"] = setupError; }
  reply(d);
}
void handleLine(char* line) {
  JsonDocument d;
  if (line[0] != '{' || deserializeJson(d, line)) return;
  const char* c = d["c"] | "";
  if (!strcmp(c, "info")) return sendInfo("info");
  if (!strcmp(c, "scan")) { scanAsked = true; return; }
  JsonDocument r;
  if (!strcmp(c, "read")) {
    r["r"] = "read";
    Guard g;
    for (uint8_t i = 0; i < MAX_IN; i++) {
      if (setupCfg.in[i].type == IN_NONE) continue;
      if (!isnan(values.v[i * 2])) r["v"][keyName('i', i)] = roundf(values.v[i * 2] * 10) / 10;
      if (!isnan(values.v[i * 2 + 1])) r["v"][keyName('i', i, true)] = roundf(values.v[i * 2 + 1] * 10) / 10;
      if (isAnalog(setupCfg.in[i].type)) r["raw"][keyName('i', i)] = rawIn[i];
    }
    for (uint8_t o = 0; o < MAX_OUT; o++) if (setupCfg.out[o].type != OUT_NONE) r["o"][keyName('o', o)] = runs[o].on;
    return reply(r);
  }
  if (!strcmp(c, "test")) {
    Command k{}; k.usb = true; k.on = d["on"] | true; k.sec = constrain((int)(d["sec"] | 2), 1, 10);
    const char* o = d["out"] | "";
    k.out = o[0] == 'o' && o[1] >= '0' && o[1] < '0' + MAX_OUT && !o[2] ? o[1] - '0' : -1;
    Guard g; return runCommand(k);
  }
  if (!strcmp(c, "setup")) {                      // ส่งมาเฉพาะส่วนที่ต้องการเปลี่ยนได้ เช่น Wi-Fi อย่างเดียว
    r["r"] = "setup";
    const char* err = nullptr;
    if (d["setup"].is<JsonObject>()) err = acceptSetup(d["setup"], d["rev"] | 0);
    if (!err) {
      for (const char* k : {"ssid", "pass", "id", "email", "key", "api", "db"}) if (d[k].is<const char*>()) prefs.putString(k, d[k].as<const char*>());
      if (d["id"].is<const char*>()) for (uint8_t o = 0; o < MAX_OUT; o++) if (prefs.isKey(keyName('c', o).c_str())) prefs.remove(keyName('c', o).c_str());
      if (d["mode"].is<const char*>()) setMode(modeOf(d["mode"]));
      restartAt = millis() + 500;
    }
    r["ok"] = !err; if (err) r["error"] = err;
    reply(r);
  }
}
void readUsb() {
  static char* line = (char*)malloc(LINE_MAX_LEN);
  static size_t n = 0;
  static bool skip = false;
  while (Serial.available()) {
    const char ch = Serial.read();
    if (ch == '\n' || ch == '\r') { if (n && !skip) { line[n] = 0; handleLine(line); } n = 0; skip = false; }
    else if (n < LINE_MAX_LEN - 1) line[n++] = ch;
    else skip = true;                             // ยาวเกินไป ทิ้งทั้งบรรทัด
  }
}

void setup() {
  Serial.setRxBufferSize(LINE_MAX_LEN);
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  analogReadResolution(12);
  lock = xSemaphoreCreateMutex();
  cmdQ = xQueueCreate(8, sizeof(Command)); ackQ = xQueueCreate(12, sizeof(Ack)); eventQ = xQueueCreate(16, sizeof(Event));
  prefs.begin("verdant2", false);
  me.ssid = saved("ssid"); me.pass = saved("pass"); me.id = saved("id"); me.email = saved("email"); me.key = saved("key"); me.api = saved("api"); me.db = saved("db");
  const uint8_t m = prefs.getUChar("mode", MODE_MANUAL);
  mode = m <= MODE_OFF ? (Mode)m : MODE_MANUAL;
  setupRev = prefs.getUInt("rev", 0);
  const size_t len = prefs.isKey("setup") ? prefs.getBytesLength("setup") : 0;
  if (len > 0 && len <= SETUP_MAX) {
    String text; text.reserve(len + 1);
    { char* b = (char*)malloc(len + 1); prefs.getBytes("setup", b, len); b[len] = 0; text = b; free(b); }
    JsonDocument d;
    setupError = deserializeJson(d, text) ? "json" : parseSetup(d.as<JsonObjectConst>(), setupCfg);   // ผิดพลาด = ไม่ขับขาใดเลย
  }
  beginHardware();
  if (prefs.isKey("runs") && prefs.getBytesLength("runs") == sizeof(lastRunMs)) prefs.getBytes("runs", lastRunMs, sizeof(lastRunMs));
  if (prefs.isKey("fired") && prefs.getBytesLength("fired") == sizeof(fired)) prefs.getBytes("fired", fired, sizeof(fired));
  for (uint8_t o = 0; o < MAX_OUT; o++) if (isWater(setupCfg.out[o].type)) lastWaterMs = std::max(lastWaterMs, lastRunMs[o]);
  if (hasIdentity()) cloudState = "wait";
  sendInfo("boot");
  xTaskCreatePinnedToCore(netTask, "net", 16384, nullptr, 1, nullptr, 0);
}

void loop() {
  readUsb();
  const uint32_t ms = millis();
  static Values next = values;
  sense(next, ms);                                // อ่านเซนเซอร์นอก lock เพราะบางตัวใช้เวลาหลายสิบมิลลิวินาที
  {
    Guard g;
    values = next;
    Command c;
    while (xQueueReceive(cmdQ, &c, 0) == pdTRUE) runCommand(c);
    if (!restartAt) decide(millis());             // ห้ามใช้ ms: คำสั่งที่เพิ่งเริ่มจะมีเวลาเริ่มใหม่กว่า ผลลบวนเป็นค่ามหาศาล ปั๊มจะดับทันที
  }
  if (restartAt && (int32_t)(ms - restartAt) >= 0) {
    { Guard g; for (uint8_t o = 0; o < MAX_OUT; o++) if (setupCfg.out[o].type != OUT_NONE) outStop(o, "mode"); }
    Serial.flush();
    ESP.restart();
  }
  delay(50);
}

// ═════════ คอร์ 0: เครือข่าย ═════════
WiFiClientSecure tls;
HTTPClient http;
String idToken;
uint32_t tokenAt = 0;

bool signIn() {
  http.end(); tls.stop();
  WiFiClientSecure c; c.setCACert(GOOGLE_ROOTS);
  HTTPClient h; h.setTimeout(10000);
  if (!h.begin(c, String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + me.api)) return false;
  h.addHeader("Content-Type", "application/json");
  JsonDocument q; q["email"] = me.email; q["password"] = me.key; q["returnSecureToken"] = true;
  String body; serializeJson(q, body);
  const int code = h.POST(body);
  bool ok = false;
  if (code == 200) {
    JsonDocument filter; filter["idToken"] = true;
    JsonDocument r;
    if (!deserializeJson(r, h.getString(), DeserializationOption::Filter(filter))) { idToken = r["idToken"].as<String>(); tokenAt = millis(); ok = idToken.length() > 100; }
  }
  h.end();
  if (!ok) cloudState = code >= 400 && code < 500 ? "signin" : "wait";
  Serial.printf("เข้าสู่ระบบ Firebase: %s (%d)\n", ok ? "สำเร็จ" : "ไม่สำเร็จ", code);
  return ok;
}
// คืน HTTP status หรือค่าติดลบเมื่อเชื่อมต่อไม่ได้
int fb(const char* method, const String& path, const String& body, String* out = nullptr) {
  if (!idToken.length()) return 401;             // โทเคนเพิ่งหมดอายุในรอบนี้ รอเข้าสู่ระบบใหม่ก่อน
  String url = me.db + "/" + path + ".json?auth=" + idToken;
  if (!out) url += "&print=silent";
  if (!http.begin(tls, url)) return -100;
  http.addHeader("Content-Type", "application/json");
  int code = body.length() ? http.sendRequest(method, body) : http.sendRequest(method);
  if (out && code == 200) *out = http.getString();
  // Firebase ตอบ 401 ทั้งกรณีโทเคนหมดอายุและกรณีกฎไม่อนุญาต ต้องแยกจากข้อความ
  if (code == 401) {
    if (http.getString().indexOf("Permission denied") >= 0) code = 403; else idToken = "";
  }
  http.end();                                    // เปิด reuse ไว้ การเชื่อมต่อ TLS จึงยังใช้ซ้ำได้
  if (code < 0) tls.stop();
  if (code != 200 && code != 204) Serial.printf("%s %s -> %d\n", method, path.c_str(), code);
  return code;
}
bool sent(int code) { return code == 200 || code == 204; }
bool gaveUp(int code) { return code >= 400 && code < 500 && code != 401 && code != 408 && code != 429; }

void putValues(JsonDocument& d) {                 // เรียกขณะถือ lock
  for (uint8_t ch = 0; ch < MAX_CH; ch++) if (setupCfg.in[ch / 2].type != IN_NONE && !isnan(values.v[ch])) d["v"][keyName('i', ch / 2, ch % 2)] = roundf(values.v[ch] * 10) / 10;
}

// โหมด คำสั่ง และเลขชุดการตั้งค่า อยู่ในก้อนเล็กที่ถามทุก 3 วินาที ส่วนการตั้งค่าก้อนใหญ่โหลดเฉพาะเมื่อเลขเปลี่ยน
void applyControl(const String& json) {
  JsonDocument d;
  if (deserializeJson(d, json) || !d["mode"].is<const char*>()) return;
  setMode(modeOf(d["mode"]));

  static uint32_t badRev = 0;
  const uint32_t rev = d["rev"] | 0;
  uint32_t have; { Guard g; have = setupRev; }
  if (rev && rev != have && rev != badRev && !restartAt) {
    String text;
    if (fb("GET", "devices/" + me.id + "/setup", "", &text) == 200) {
      JsonDocument s;
      const char* err = deserializeJson(s, text) ? "json" : !s.is<JsonObject>() ? "empty" : acceptSetup(s.as<JsonObject>(), rev);
      if (err) { badRev = rev; Guard g; setupError = err; stateDirty = true; Serial.printf("ไม่รับการตั้งค่า: %s\n", err); }
    }
  }
  static String lastCmd[MAX_OUT];
  static bool loaded = false;
  if (!loaded) { for (uint8_t o = 0; o < MAX_OUT; o++) lastCmd[o] = saved(keyName('c', o).c_str()); loaded = true; }
  for (JsonPair p : d["cmd"].as<JsonObject>()) {
    const char* k = p.key().c_str();
    if (k[0] != 'o' || k[1] < '0' || k[1] >= '0' + MAX_OUT || k[2]) continue;
    const uint8_t o = k[1] - '0';
    JsonObject c = p.value();
    const char* id = c["id"] | "";
    if (!*id || lastCmd[o] == id) continue;
    Command q{}; strlcpy(q.id, id, sizeof(q.id)); q.out = o; q.on = c["on"] | false; q.sec = c["sec"] | 0; q.at = c["at"].as<int64_t>();
    // จำคำสั่งก่อนทำ ถ้าบอร์ดรีเซ็ตตอนปั๊มออกตัวจะได้ไม่ทำซ้ำ
    lastCmd[o] = id; prefs.putString(keyName('c', o).c_str(), id);
    if (xQueueSend(cmdQ, &q, pdMS_TO_TICKS(500)) != pdTRUE) Serial.println("คิวคำสั่งเต็ม");
  }
}

int sendState() {
  JsonDocument d;
  {
    Guard g;
    putValues(d);
    for (uint8_t o = 0; o < MAX_OUT; o++) {
      if (setupCfg.out[o].type == OUT_NONE) continue;
      const Run& r = runs[o];
      JsonObject j = d["o"][keyName('o', o)].to<JsonObject>();
      j["on"] = r.on;
      if (!r.on) continue;
      const uint32_t ran = millis() - r.startMs;
      j["src"] = srcName(r.src);
      if (r.limitMs) j["left"] = ran < r.limitMs ? (r.limitMs - ran + 999) / 1000 : 0;
    }
    d["mode"] = modeName(mode); d["rev"] = setupRev;
    if (setupError) d["error"] = setupError;
    if (lastWaterMs > 0) d["lastWater"] = lastWaterMs;
  }
  d["rssi"] = constrain((int)WiFi.RSSI(), -130, 0); d["fw"] = FW; d["up"] = millis() / 1000;
  d["lastSeen"][".sv"] = "timestamp";
  String body; serializeJson(d, body);
  return fb("PUT", "devices/" + me.id + "/state", body);
}
int sendHistory(uint32_t slot) {
  JsonDocument d; d["t"] = epochMs();
  { Guard g; putValues(d); }
  char key[8]; snprintf(key, sizeof(key), "s%04u", (unsigned)(slot % SLOT_COUNT));
  String body; serializeJson(d, body);
  return fb("PUT", "history/" + me.id + "/" + key, body);
}
void scanWifi() {
  if (WiFi.getMode() != WIFI_STA) WiFi.mode(WIFI_STA);
  if (WiFi.status() != WL_CONNECTED) WiFi.disconnect();   // ระหว่างพยายามต่อจะสแกนไม่ได้
  delay(100);
  const int n = WiFi.scanNetworks();
  JsonDocument d; d["r"] = "scan"; JsonArray a = d["list"].to<JsonArray>();
  for (int i = 0; i < n && i < 20; i++) { JsonObject o = a.add<JsonObject>(); o["ssid"] = WiFi.SSID(i); o["rssi"] = WiFi.RSSI(i); o["open"] = WiFi.encryptionType(i) == WIFI_AUTH_OPEN; }
  WiFi.scanDelete();
  reply(d);
  if (me.ssid.length() && WiFi.status() != WL_CONNECTED) WiFi.begin(me.ssid.c_str(), me.pass.c_str());
}

void netTask(void*) {
  if (me.ssid.length()) {
    WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t i) { wifiReason = i.wifi_sta_disconnected.reason; }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
    WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true); WiFi.begin(me.ssid.c_str(), me.pass.c_str());
    configTzTime("<+07>-7", "pool.ntp.org", "time.google.com");   // เวลาไทย
  }
  if (!hasIdentity()) for (;;) { delay(100); if (scanAsked) { scanAsked = false; scanWifi(); } }   // ยังไม่ได้ตั้งค่า รอหน้าเว็บ

  tls.setCACert(GOOGLE_ROOTS);
  http.setReuse(true); http.setTimeout(8000);
  uint32_t lastPoll = 0, lastState = 0, lastWifi = millis(), retry = 5000;
  uint32_t lastSlot = 0;
  for (;;) {
    delay(100);
    if (scanAsked) { scanAsked = false; scanWifi(); }
    const bool wifi = WiFi.status() == WL_CONNECTED;
    digitalWrite(PIN_LED, wifi && idToken.length() ? HIGH : LOW);
    if (!wifi) {
      if (!strcmp(cloudState, "ok")) cloudState = "wait";
      if (millis() - lastWifi > 20000) { lastWifi = millis(); Serial.println("กำลังต่อ Wi-Fi ใหม่"); WiFi.disconnect(); WiFi.begin(me.ssid.c_str(), me.pass.c_str()); }
      continue;
    }
    lastWifi = millis(); wifiReason = 0;
    if (!timeReady()) continue;                   // ต้องรู้เวลาก่อน จึงตรวจใบรับรอง TLS ได้
    if (!idToken.length() || millis() - tokenAt > TOKEN_MS) {
      if (!signIn()) { delay(retry); retry = min<uint32_t>(retry * 2, 120000); continue; }
      retry = 5000; stateDirty = true;
    }
    if (millis() - lastPoll >= POLL_MS) {
      lastPoll = millis();
      String json;
      if (fb("GET", "devices/" + me.id + "/control", "", &json) == 200) applyControl(json);
      delay(150);                                 // ให้ loop() ทำตามคำสั่งก่อน แล้วค่อยรายงานผล
    }
    bool active = false; { Guard g; for (const Run& r : runs) active |= r.on && r.limitMs && r.limitMs <= WATER_MAX_SEC * 1000; }
    if (stateDirty || millis() - lastState >= (active ? 3000 : STATE_MS)) {
      stateDirty = false; lastState = millis();
      const int code = sendState();
      if (sent(code)) cloudState = "ok";
      else {
        if (code == 403) { cloudState = "denied"; Serial.println("Firebase ไม่อนุญาต: อุปกรณ์ถูกลบหรือออกรหัสใหม่แล้ว ตั้งค่าผ่าน USB อีกครั้ง"); }
        stateDirty = true; delay(code == 403 ? 30000 : 2000); continue;
      }
    }
    Ack a;
    while (xQueuePeek(ackQ, &a, 0) == pdTRUE) {
      JsonDocument d; d["id"] = a.id; d["result"] = a.result; d["at"][".sv"] = "timestamp";
      String body; serializeJson(d, body);
      const int code = fb("PUT", "devices/" + me.id + "/ack/" + keyName('o', a.out), body);
      if (!sent(code) && !gaveUp(code)) break;
      xQueueReceive(ackQ, &a, 0);
    }
    Event e;
    while (xQueuePeek(eventQ, &e, 0) == pdTRUE) {
      static uint32_t seq = prefs.getUInt("seq", 0);
      JsonDocument d; d["t"] = e.t; d["out"] = keyName('o', e.out); d["src"] = srcName(e.src); d["end"] = e.end; d["sec"] = e.sec;
      if (e.rule >= 0) d["rule"] = keyName('r', e.rule);
      if (!isnan(e.before)) d["before"] = roundf(e.before);
      if (!isnan(e.after)) d["after"] = roundf(e.after);
      char key[6]; snprintf(key, sizeof(key), "e%03u", (unsigned)(seq % 200));
      String body; serializeJson(d, body);
      const int code = fb("PUT", "events/" + me.id + "/" + key, body);
      if (!sent(code) && !gaveUp(code)) break;
      xQueueReceive(eventQ, &e, 0);
      prefs.putUInt("seq", ++seq);
    }
    const uint32_t slot = time(nullptr) / SLOT_SEC;
    if (slot != lastSlot && millis() > 8000) {
      const int code = sendHistory(slot);
      if (sent(code) || gaveUp(code)) lastSlot = slot;
    }
  }
}
