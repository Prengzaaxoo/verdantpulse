/*
  VerdantPulse: เฟิร์มแวร์รดน้ำต้นไม้สำหรับ ESP32
  ไลบรารีที่ต้องติดตั้ง: ArduinoJson (7.x), DHT sensor library (Adafruit)

  โครงสร้าง
  - loop()    คุมเซนเซอร์และปั๊ม ไม่แตะเครือข่ายเลย ปั๊มจึงหยุดตรงเวลาแม้เน็ตค้าง
  - netTask() คุยกับ Firebase บนอีกคอร์หนึ่ง
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <time.h>
#include <algorithm>
#include "vp_logic.h"
#include "google_roots.h"
#include "secrets.h"

// ── ปรับตามการต่อวงจรของคุณ ─────────────────────────────────
static const int PIN_PUMP = 26;        // รีเลย์ปั๊ม
static const int PIN_LIGHT = 27;       // รีเลย์ไฟ
static const int PIN_SOIL = 34;        // เซนเซอร์ดิน ต้องเป็น ADC1 (32-39) เพราะ ADC2 ใช้พร้อม Wi-Fi ไม่ได้
static const int PIN_DHT = 4;
static const int PIN_FLOAT = 33;       // ลูกลอย ต่อลง GND เมื่อมีน้ำ (สายขาด = ถือว่าน้ำหมด)
static const int PIN_LED = 2;
static const bool RELAY_ACTIVE_LOW = true;
#define DHT_TYPE DHT22
static const int SOIL_RAW_DRY = 3000;  // ค่า raw เมื่อเซนเซอร์อยู่ในอากาศ (ดูจาก Serial Monitor)
static const int SOIL_RAW_WET = 1300;  // ค่า raw เมื่อจุ่มน้ำ
// ────────────────────────────────────────────────────────────

static const char* FW = "1.0.0";
static const uint32_t POLL_MS = 3000, STATE_MS = 15000, TOKEN_MS = 50UL * 60000;
static const uint32_t SLOT_SEC = 600, SLOT_COUNT = 1008;   // ทุก 10 นาที เก็บวน 7 วัน

struct Reading { float soil = -1, temp = NAN, hum = NAN; bool tankOk = false; };
struct Command { char id[41]; bool water; uint16_t sec; int64_t at; };
struct Ack { char id[41]; char result[20]; };
struct Event { int64_t t; uint8_t src; char end[10]; uint16_t sec; float before, after; };

DHT dht(PIN_DHT, DHT_TYPE);
Preferences prefs;
SemaphoreHandle_t lock;
QueueHandle_t cmdQ, ackQ, eventQ;

// ใช้ร่วมกันสองคอร์ อ่านเขียนภายใต้ lock เท่านั้น
Config cfg;
Reading reading;
struct Pump { bool on = false; Src src = SRC_NONE; uint32_t startMs = 0, limitMs = 0; float before = -1; } pump;
bool lightOn = false;
int64_t lastWaterMs = 0;
volatile bool stateDirty = true;

struct Guard { Guard() { xSemaphoreTake(lock, portMAX_DELAY); } ~Guard() { xSemaphoreGive(lock); } };

int64_t epochMs() { struct timeval tv; gettimeofday(&tv, nullptr); return (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000; }
bool timeReady() { return time(nullptr) > 1700000000; }
void relay(int pin, bool on) { digitalWrite(pin, on != RELAY_ACTIVE_LOW ? HIGH : LOW); }

const char* modeName(Mode m) { return m == MODE_AUTO ? "auto" : m == MODE_SCHEDULE ? "schedule" : m == MODE_OFF ? "off" : "manual"; }
const char* srcName(uint8_t s) { return s == SRC_AUTO ? "auto" : s == SRC_SCHEDULE ? "schedule" : "manual"; }

// ═════════ คอร์ 1: เซนเซอร์และปั๊ม ═════════
void pumpStart(Src src, uint16_t sec) {           // เรียกขณะถือ lock
  pump.on = true; pump.src = src; pump.startMs = millis(); pump.limitMs = (uint32_t)clampSec(sec) * 1000; pump.before = reading.soil;
  relay(PIN_PUMP, true);
  if (timeReady()) { lastWaterMs = epochMs(); prefs.putLong64("lastWater", lastWaterMs); }
  stateDirty = true;
  Serial.printf("ปั๊มเปิด (%s) %u วินาที\n", srcName(src), sec);
}
void pumpStop(const char* why) {                  // เรียกขณะถือ lock
  relay(PIN_PUMP, false);
  if (!pump.on) return;
  Event e{}; e.t = epochMs(); e.src = pump.src; e.sec = (millis() - pump.startMs + 500) / 1000; e.before = pump.before; e.after = reading.soil;
  strlcpy(e.end, why, sizeof(e.end));
  pump.on = false;
  if (timeReady()) xQueueSend(eventQ, &e, 0);
  stateDirty = true;
  Serial.printf("ปั๊มปิด (%s)\n", why);
}
void sendAck(const char* id, const char* result) {
  Ack a{}; strlcpy(a.id, id, sizeof(a.id)); strlcpy(a.result, result, sizeof(a.result));
  xQueueSend(ackQ, &a, 0);
}
int readSoilRaw() {
  int v[15];
  for (int& x : v) { x = analogRead(PIN_SOIL); delay(2); }
  std::sort(v, v + 15);
  return v[7];
}

void setup() {
  // ปิดรีเลย์ก่อนตั้งเป็น OUTPUT ปั๊มจะได้ไม่กระตุกตอนเปิดเครื่อง
  relay(PIN_PUMP, false); relay(PIN_LIGHT, false);
  pinMode(PIN_PUMP, OUTPUT); pinMode(PIN_LIGHT, OUTPUT);
  relay(PIN_PUMP, false); relay(PIN_LIGHT, false);
  pinMode(PIN_LED, OUTPUT); pinMode(PIN_FLOAT, INPUT_PULLUP);
  Serial.begin(115200);
  analogReadResolution(12);
  dht.begin();
  lock = xSemaphoreCreateMutex();
  cmdQ = xQueueCreate(4, sizeof(Command)); ackQ = xQueueCreate(8, sizeof(Ack)); eventQ = xQueueCreate(16, sizeof(Event));
  prefs.begin("verdant", false);
  if (prefs.getBytesLength("cfg") == sizeof(Config)) prefs.getBytes("cfg", &cfg, sizeof(Config));
  lastWaterMs = prefs.getLong64("lastWater", 0);
  xTaskCreatePinnedToCore(netTask, "net", 16384, nullptr, 1, nullptr, 0);
}

void loop() {
  static uint32_t lastSense = 0, lastDht = 0, lastRunMs = millis();
  static int lowCount = 0;
  static bool ranSinceBoot = false;
  static int64_t firedMinute = prefs.getLong64("fired", 0);
  const uint32_t ms = millis();

  // ลูกลอย: ต้องอ่านได้ว่าน้ำหมดติดกัน 5 ครั้ง (ราว 0.5 วินาที) กันผิวน้ำกระเพื่อม
  if (digitalRead(PIN_FLOAT) == LOW) lowCount = 0; else if (lowCount < 5) lowCount++;
  const bool tankOk = lowCount < 5;

  float soil = -2, t = NAN, hu = NAN;
  if (lastSense == 0 || ms - lastSense >= 2000) {
    lastSense = ms;
    const int raw = readSoilRaw();
    soil = soilPercent(raw, SOIL_RAW_DRY, SOIL_RAW_WET);
    static uint8_t n = 0; if (++n % 5 == 0) Serial.printf("ดิน raw=%d (%.0f%%)\n", raw, soil);
  }
  const bool dhtDue = ms - lastDht >= 5000;
  if (dhtDue) { lastDht = ms; t = dht.readTemperature(); hu = dht.readHumidity(); }

  Command c; const bool hasCmd = xQueueReceive(cmdQ, &c, 0) == pdTRUE;
  {
    Guard g;
    if (soil > -2) reading.soil = soil;
    if (dhtDue) { reading.temp = t; reading.hum = hu; }
    if (reading.tankOk != tankOk) { reading.tankOk = tankOk; stateDirty = true; }
    if (lightOn != cfg.light) { lightOn = cfg.light; relay(PIN_LIGHT, lightOn); stateDirty = true; }

    if (pump.on) {
      lastRunMs = ms; ranSinceBoot = true;
      const char* why = pumpStopReason(cfg, pump.src, ms - pump.startMs, pump.limitMs, tankOk, reading.soil);
      if (why) pumpStop(why);
    }
    if (hasCmd) {
      if (!c.water) { pumpStop("stopped"); sendAck(c.id, "stopped"); }
      else if (!commandFresh(epochMs(), c.at)) sendAck(c.id, "expired");
      else if (cfg.mode == MODE_OFF) sendAck(c.id, "blocked_off");
      else if (!tankOk) sendAck(c.id, "blocked_tank");
      else if (pump.on) sendAck(c.id, "busy");
      else { pumpStart(SRC_MANUAL, c.sec); sendAck(c.id, "started"); }
    }
    if (!pump.on) {
      // หลังบูตนับเวลาพักใหม่ถ้าไม่รู้เวลาจริง กันปั๊มทำงานวนเมื่อบอร์ดรีเซ็ตซ้ำ ๆ
      uint32_t since = (ms - lastRunMs) / 1000;
      if (timeReady() && lastWaterMs > 0) {
        const int64_t s = (epochMs() - lastWaterMs) / 1000;
        since = s < 0 ? 0 : (uint32_t)s;
      } else if (timeReady() && lastWaterMs == 0 && !ranSinceBoot && ms > 60000) since = UINT32_MAX;   // ไม่เคยรดเลย
      if (autoShouldStart(cfg, reading.soil, tankOk, since)) pumpStart(SRC_AUTO, cfg.sec);
      else if (timeReady() && tankOk) {
        const time_t now = time(nullptr); struct tm tmv; localtime_r(&now, &tmv);
        const int64_t minute = now / 60;
        const uint16_t sec = minute == firedMinute ? 0 : scheduleDue(cfg, tmv.tm_wday, tmv.tm_hour * 60 + tmv.tm_min);
        if (sec) { firedMinute = minute; prefs.putLong64("fired", minute); pumpStart(SRC_SCHEDULE, sec); }
      }
    }
  }
  delay(100);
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
  if (!h.begin(c, String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + FIREBASE_API_KEY)) return false;
  h.addHeader("Content-Type", "application/json");
  JsonDocument q; q["email"] = DEVICE_EMAIL; q["password"] = DEVICE_PASSWORD; q["returnSecureToken"] = true;
  String body; serializeJson(q, body);
  const int code = h.POST(body);
  bool ok = false;
  if (code == 200) {
    JsonDocument filter; filter["idToken"] = true;
    JsonDocument r;
    if (!deserializeJson(r, h.getString(), DeserializationOption::Filter(filter))) { idToken = r["idToken"].as<String>(); tokenAt = millis(); ok = idToken.length() > 100; }
  }
  h.end();
  Serial.printf("เข้าสู่ระบบ Firebase: %s (%d)\n", ok ? "สำเร็จ" : "ไม่สำเร็จ ตรวจ secrets.h", code);
  return ok;
}
// คืน HTTP status หรือค่าติดลบเมื่อเชื่อมต่อไม่ได้
int fb(const char* method, const String& path, const String& body, String* out = nullptr) {
  if (!idToken.length()) return 401;             // โทเคนเพิ่งหมดอายุในรอบนี้ รอเข้าสู่ระบบใหม่ก่อน
  String url = String(FIREBASE_DB_URL) + "/" + path + ".json?auth=" + idToken;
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

// ใส่ค่าเซนเซอร์เฉพาะที่อยู่ในช่วงที่ฐานข้อมูลยอมรับ ค่าเพี้ยนตัวเดียวจะได้ไม่ทำให้ทั้งชุดถูกปฏิเสธ
void putReading(JsonDocument& d) {               // เรียกขณะถือ lock
  if (reading.soil >= 0) d["soil"] = roundf(reading.soil * 10) / 10;
  if (reading.temp >= -40 && reading.temp <= 85) d["temp"] = roundf(reading.temp * 10) / 10;
  if (reading.hum >= 0 && reading.hum <= 100) d["hum"] = roundf(reading.hum * 10) / 10;
}

void applyControl(const String& json) {
  JsonDocument d;
  if (deserializeJson(d, json) || !d["config"].is<JsonObject>()) return;
  JsonObject j = d["config"];
  Config n;
  const char* m = j["mode"] | "manual";
  n.mode = !strcmp(m, "auto") ? MODE_AUTO : !strcmp(m, "schedule") ? MODE_SCHEDULE : !strcmp(m, "off") ? MODE_OFF : MODE_MANUAL;
  n.dry = constrain((int)(j["dry"] | 35), 5, 90); n.wet = constrain((int)(j["wet"] | 60), n.dry + 1, 95);
  n.sec = clampSec(j["sec"] | 20); n.gap = constrain((int)(j["gap"] | 60), 1, 1440); n.light = j["light"] | false;
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    JsonObject s = j["sched"][String("s") + i];
    if (s.isNull()) continue;
    n.slots[i].on = s["on"] | false; n.slots[i].t = s["t"] | 0; n.slots[i].days = s["days"] | 0; n.slots[i].sec = clampSec(s["sec"] | 20);
  }
  bool changed;
  {
    Guard g;
    changed = n.mode != cfg.mode || n.dry != cfg.dry || n.wet != cfg.wet || n.sec != cfg.sec || n.gap != cfg.gap || n.light != cfg.light;
    for (uint8_t i = 0; i < MAX_SLOTS && !changed; i++) { const Slot &a = n.slots[i], &b = cfg.slots[i]; changed = a.on != b.on || a.t != b.t || a.days != b.days || a.sec != b.sec; }
    if (changed) { cfg = n; stateDirty = true; }
  }
  if (changed) { prefs.putBytes("cfg", &n, sizeof(n)); Serial.printf("รับแผนใหม่ โหมด %s\n", modeName(n.mode)); }

  JsonObject c = d["command"];
  if (c.isNull()) return;
  static String lastCmd = prefs.getString("cmd", "");
  const char* id = c["id"] | "";
  if (!*id || lastCmd == id) return;
  Command k{}; strlcpy(k.id, id, sizeof(k.id)); k.water = !strcmp(c["action"] | "", "water"); k.sec = clampSec(c["sec"] | 0); k.at = c["at"].as<int64_t>();
  if (xQueueSend(cmdQ, &k, 0) != pdTRUE) return;
  lastCmd = id; prefs.putString("cmd", lastCmd);
}

int sendState() {
  JsonDocument d;
  {
    Guard g;
    putReading(d);
    d["tankOk"] = reading.tankOk; d["pump"] = pump.on; d["light"] = lightOn; d["mode"] = modeName(cfg.mode);
    const uint32_t ran = pump.on ? millis() - pump.startMs : 0;
    d["left"] = pump.on && ran < pump.limitMs ? (pump.limitMs - ran + 999) / 1000 : 0;
    if (lastWaterMs > 0) d["lastWater"] = lastWaterMs;
  }
  d["rssi"] = constrain((int)WiFi.RSSI(), -130, 0); d["fw"] = FW; d["up"] = millis() / 1000;
  d["lastSeen"][".sv"] = "timestamp";
  String body; serializeJson(d, body);
  return fb("PUT", String("devices/") + DEVICE_ID + "/state", body);
}
int sendHistory(uint32_t slot) {
  JsonDocument d; d["t"] = epochMs();
  {
    Guard g;
    putReading(d);
  }
  char key[8]; snprintf(key, sizeof(key), "s%04u", (unsigned)(slot % SLOT_COUNT));
  String body; serializeJson(d, body);
  return fb("PUT", String("history/") + DEVICE_ID + "/" + key, body);
}

void netTask(void*) {
  tls.setCACert(GOOGLE_ROOTS);
  http.setReuse(true); http.setTimeout(8000);
  WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true); WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTzTime("<+07>-7", "pool.ntp.org", "time.google.com");   // เวลาไทย
  uint32_t lastPoll = 0, lastState = 0, lastWifi = millis(), retry = 5000;
  uint32_t lastSlot = 0;
  for (;;) {
    delay(100);
    const bool wifi = WiFi.status() == WL_CONNECTED;
    digitalWrite(PIN_LED, wifi && idToken.length() ? HIGH : LOW);
    if (!wifi) {
      if (millis() - lastWifi > 20000) { lastWifi = millis(); Serial.println("กำลังต่อ Wi-Fi ใหม่"); WiFi.disconnect(); WiFi.begin(WIFI_SSID, WIFI_PASSWORD); }
      continue;
    }
    lastWifi = millis();
    if (!timeReady()) continue;                   // ต้องรู้เวลาก่อน จึงตรวจใบรับรอง TLS ได้
    if (!idToken.length() || millis() - tokenAt > TOKEN_MS) {
      if (!signIn()) { delay(retry); retry = min<uint32_t>(retry * 2, 120000); continue; }
      retry = 5000; stateDirty = true;
    }
    if (millis() - lastPoll >= POLL_MS) {
      lastPoll = millis();
      String json;
      if (fb("GET", String("devices/") + DEVICE_ID + "/control", "", &json) == 200) applyControl(json);
      delay(150);                                 // ให้ loop() ทำตามคำสั่งก่อน แล้วค่อยรายงานผล
    }
    bool pumping; { Guard g; pumping = pump.on; }
    if (stateDirty || millis() - lastState >= (pumping ? 3000 : STATE_MS)) {
      stateDirty = false; lastState = millis();
      const int code = sendState();
      if (code == 403) Serial.println("Firebase ไม่อนุญาต: อุปกรณ์ถูกลบหรือออกรหัสใหม่แล้ว ตรวจ secrets.h (ลองใหม่ใน 30 วินาที)");
      if (!sent(code)) { stateDirty = true; delay(code == 403 ? 30000 : 2000); continue; }
    }
    Ack a;
    while (xQueuePeek(ackQ, &a, 0) == pdTRUE) {
      JsonDocument d; d["id"] = a.id; d["result"] = a.result; d["at"][".sv"] = "timestamp";
      String body; serializeJson(d, body);
      const int code = fb("PUT", String("devices/") + DEVICE_ID + "/ack", body);
      if (!sent(code) && !gaveUp(code)) break;
      xQueueReceive(ackQ, &a, 0);
    }
    Event e;
    while (xQueuePeek(eventQ, &e, 0) == pdTRUE) {
      static uint32_t seq = prefs.getUInt("seq", 0);
      JsonDocument d; d["t"] = e.t; d["src"] = srcName(e.src); d["end"] = e.end; d["sec"] = e.sec;
      if (e.before >= 0) d["before"] = roundf(e.before); if (e.after >= 0) d["after"] = roundf(e.after);
      char key[6]; snprintf(key, sizeof(key), "e%03u", (unsigned)(seq % 200));
      String body; serializeJson(d, body);
      const int code = fb("PUT", String("events/") + DEVICE_ID + "/" + key, body);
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
