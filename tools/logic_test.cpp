// ทดสอบตรรกะเฟิร์มแวร์บนคอมพิวเตอร์: g++ -std=c++17 tools/logic_test.cpp -o logic_test && ./logic_test
#include <cstdio>
#include <cstring>
#include "../firmware/VerdantPulse/vp_logic.h"
static int bad = 0;
#define CHECK(x) do { if (!(x)) { bad++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)
#define REASON(r, s) CHECK((r) && !strcmp((r), (s)))
int main() {
  Config c; c.mode = MODE_AUTO;
  CHECK(autoShouldStart(c, 20, true, 3600));
  CHECK(!autoShouldStart(c, 20, false, 3600));   // น้ำหมด
  CHECK(!autoShouldStart(c, -1, true, 3600));    // เซนเซอร์เสีย
  CHECK(!autoShouldStart(c, 20, true, 3599));    // ยังพักไม่ครบ
  CHECK(!autoShouldStart(c, 35, true, 3600));
  c.mode = MODE_MANUAL; CHECK(!autoShouldStart(c, 20, true, 3600));

  c.mode = MODE_SCHEDULE; c.slots[0] = {true, 390, 0b0000010, 30};   // จันทร์ 06:30
  CHECK(scheduleDue(c, 1, 390) == 30); CHECK(!scheduleDue(c, 2, 390)); CHECK(!scheduleDue(c, 1, 391));
  c.slots[0].on = false; CHECK(!scheduleDue(c, 1, 390));
  c.slots[1] = {true, 390, 127, 9999}; CHECK(scheduleDue(c, 0, 390) == HARD_MAX_SEC);

  c = Config(); c.mode = MODE_AUTO;
  CHECK(!pumpStopReason(c, SRC_AUTO, 1000, 20000, true, 40));
  REASON(pumpStopReason(c, SRC_AUTO, 1000, 20000, true, 60), "wet");
  REASON(pumpStopReason(c, SRC_AUTO, 20000, 20000, true, 40), "done");
  REASON(pumpStopReason(c, SRC_AUTO, 1000, 20000, false, 40), "tank");
  CHECK(!pumpStopReason(c, SRC_MANUAL, 1000, 20000, true, 90));
  REASON(pumpStopReason(c, SRC_MANUAL, 300000, 999999, true, 40), "done");
  REASON(pumpStopReason(c, SRC_SCHEDULE, 1000, 20000, true, 40), "mode");
  c.mode = MODE_OFF; REASON(pumpStopReason(c, SRC_MANUAL, 1000, 20000, true, 40), "mode");

  CHECK(soilPercent(3000, 3000, 1300) == 0); CHECK(soilPercent(1300, 3000, 1300) == 100);
  CHECK(soilPercent(0, 3000, 1300) == -1); CHECK(soilPercent(4095, 3000, 1300) == -1);
  CHECK(commandFresh(1000000, 995000)); CHECK(!commandFresh(1000000, 960000));
  printf(bad ? "%d checks failed\n" : "all logic checks passed\n", bad);
  return bad != 0;
}
