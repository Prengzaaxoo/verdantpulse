// ภาพกระถางต้นไม้ที่ขยับตามค่าจริง: ระดับความชื้น น้ำในถัง ปั๊ม ไฟ และใบที่ลู่เมื่อดินแห้ง
const LEAF = "M0 0C14-34 62-50 112-16 80 14 34 24 0 0Z";
const HALF = "M0 0C34 24 80 14 112-16 72-12 34-6 0 0Z";
// [x, y, มุม, ขนาด, โทน, ทิศที่ลู่]
const LEAVES = [
  [462, 214, -158, 0.92, 0], [474, 206, -18, 0.98, 1], [456, 170, -146, 1.06, 1], [476, 160, -34, 1.1, 0],
  [462, 124, -128, 0.92, 0], [474, 112, -58, 0.98, 1], [468, 98, -92, 0.86, 2],
];
const TONE = [["#3f9a4d", "#2f7f41"], ["#5bb653", "#459a47"], ["#86cf5e", "#66b74f"]];

export function createScene() {
  const box = document.createElement("div");
  box.className = "scene";
  box.innerHTML = `
<svg viewBox="0 -48 680 488" role="img" aria-label="ภาพจำลองกระถางต้นไม้">
  <defs>
    <linearGradient id="gW" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fc6f2"/><stop offset="1" stop-color="#2b86cf"/></linearGradient>
    <linearGradient id="gS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5a3a"/><stop offset="1" stop-color="#5f3b27"/></linearGradient>
    <linearGradient id="gM" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6f9e" stop-opacity=".62"/><stop offset="1" stop-color="#174b78" stop-opacity=".9"/></linearGradient>
    <linearGradient id="gL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a6" stop-opacity=".55"/><stop offset="1" stop-color="#ffe9a6" stop-opacity="0"/></linearGradient>
    <clipPath id="cT"><path d="M44 206h132v178a16 16 0 0 1-16 16H60a16 16 0 0 1-16-16Z"/></clipPath>
    <clipPath id="cP"><path d="M352 262H588L566 388a14 14 0 0 1-14 12H388a14 14 0 0 1-14-12Z"/></clipPath>
  </defs>
  <circle cx="470" cy="176" r="164" class="halo"/>
  <path d="M-2400 400H3000V1600H-2400Z" class="floor"/>
  <ellipse cx="120" cy="406" rx="92" ry="9" class="shade"/><ellipse cx="480" cy="406" rx="128" ry="10" class="shade"/>

  <g class="lamp" transform="translate(0 -56)"><path d="M470 -400V20" stroke="#5d8a75" stroke-width="3"/>
    <path class="cone" d="M424 46H516L640 318H300Z" fill="url(#gL)"/>
    <path d="M448 18h44l28 28H420Z" fill="#f4f7ee"/><path d="M448 18h12l-22 28h-18Z" fill="#cfdcc8"/><rect class="tube" x="428" y="46" width="84" height="6" rx="3"/></g>

  <g><g clip-path="url(#cT)"><path d="M44 206h132v194H44Z" fill="#d9ebe3" opacity=".26"/>
      <g class="tankw"><path d="M30 6q18-8 36 0t36 0 36 0 36 0 36 0V220H30Z" fill="url(#gW)"/></g>
      <path d="M52 206h16v194H52Z" fill="#fff" opacity=".2"/></g>
    <path d="M44 206h132v178a16 16 0 0 1-16 16H60a16 16 0 0 1-16-16Z" fill="none" stroke="#e9f3ea" stroke-width="4"/>
    <rect x="34" y="192" width="152" height="16" rx="6" fill="#e9f3ea"/><rect x="34" y="201" width="152" height="7" rx="3" fill="#bdd0c1"/>
    <g class="float"><path d="M150 208v24" stroke="#bdd0c1" stroke-width="3"/><circle cx="150" cy="238" r="9" fill="#ffbf3c"/></g></g>

  <g><rect x="176" y="358" width="54" height="42" rx="7" fill="#24495c"/><rect x="176" y="358" width="54" height="13" rx="6" fill="#3a6a80"/>
    <g class="rotor"><circle cx="203" cy="385" r="10" fill="#e9f3ea"/><path d="M203 376v18M194 385h18" stroke="#24495c" stroke-width="3"/></g></g>
  <path d="M230 386H300Q318 386 318 368V256Q318 238 336 238H392Q404 238 404 250" fill="none" stroke="#c4d8ca" stroke-width="9" stroke-linecap="round"/>
  <path class="flow" d="M230 386H300Q318 386 318 368V256Q318 238 336 238H392Q404 238 404 250" fill="none" stroke="#54b5ec" stroke-width="5" stroke-linecap="round"/>
  <g class="drops" fill="#6fc6f2"><circle cx="404" cy="256" r="4.500"/><circle cx="399" cy="256" r="3"/><circle cx="409" cy="256" r="3"/></g>

  <path d="M468 268C462 220 476 170 468 96" fill="none" stroke="#3b7f3d" stroke-width="8" stroke-linecap="round"/>
  <g class="leaves">${LEAVES.map(([x, y, a, s, t]) => `<g transform="translate(${x} ${y})"><g class="leaf" data-a="${a}"><g transform="scale(${s} ${Math.abs(a) > 90 ? -s : s})"><path d="${LEAF}" fill="${TONE[t][0]}"/><path d="${HALF}" fill="${TONE[t][1]}"/><path d="M4-1Q56-4 104-15" fill="none" stroke="#d3efb4" stroke-width="2" opacity=".7"/></g></g></g>`).join("")}</g>

  <g clip-path="url(#cP)"><path d="M340 274H600V402H340Z" fill="url(#gS)"/>
    <g fill="#a9754f"><circle cx="392" cy="312" r="4"/><circle cx="436" cy="360" r="5"/><circle cx="512" cy="330" r="4"/><circle cx="548" cy="372" r="4"/><circle cx="476" cy="300" r="3"/><circle cx="410" cy="382" r="3"/></g>
    <path d="M468 274q-4 30-28 46M468 274q2 40 14 62M468 274q14 24 38 30" stroke="#d8b48c" stroke-width="3" fill="none"/>
    <g class="wet"><path d="M330 4q20-8 40 0t40 0 40 0 40 0 40 0 40 0 40 0V150H330Z" fill="url(#gM)"/></g></g>
  <path d="M352 262H588L566 388a14 14 0 0 1-14 12H388a14 14 0 0 1-14-12Z" fill="none" stroke="#f4f7ee" stroke-width="5"/>
  <rect x="342" y="252" width="256" height="18" rx="7" fill="#f4f7ee"/><rect x="342" y="262" width="256" height="8" rx="4" fill="#cfdcc8"/>
  <g class="marks"><g class="mk dry"><path d="M330 0H606" /><text x="612" y="5"></text></g></g>

  <g><path d="M540 326V240Q540 226 556 226H610Q626 226 626 212V196" fill="none" stroke="#ffbf3c" stroke-width="3"/>
    <path d="M532 262h16v64l-8 12-8-12Z" fill="#1b2b34"/><path d="M536 292h8v30l-4 6-4-6Z" fill="#54b5ec"/>
    <rect x="598" y="104" width="58" height="94" rx="6" fill="#17242b"/><rect x="606" y="110" width="42" height="16" rx="2" fill="#3c4d55"/><path d="M610 122v-8h7v8h7v-8h7v8h7v-8h6" fill="none" stroke="#ffd98a" stroke-width="2"/>
    <rect x="608" y="132" width="38" height="32" rx="3" fill="#b9c6c4"/><rect x="608" y="132" width="38" height="7" rx="3" fill="#dfe7e4"/>
    <circle class="led" cx="627" cy="178" r="5"/><g fill="#d8b36a">${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="599" y="${134 + i * 9}" width="4" height="5"/><rect x="651" y="${134 + i * 9}" width="4" height="5"/>`).join("")}</g></g>
</svg>`.replace("4.500", "4.5");
  const $ = (s) => box.querySelector(s);
  const svg = $("svg"), leaves = [...box.querySelectorAll(".leaf")];
  const Y = (p) => 398 - (p / 100) * 124;

  return {
    el: box,
    update({ soil, tankOk, pump, light, online, dry }) {
      const s = soil ?? 0;
      box.classList.toggle("pumping", !!pump && online);
      box.classList.toggle("lit", !!light);
      box.classList.toggle("off", !online);
      $(".wet").style.transform = `translateY(${soil == null ? 420 : Y(s)}px)`;
      $(".tankw").style.transform = `translateY(${tankOk === false ? 372 : 232}px)`;
      $(".float").style.transform = `translateY(${tankOk === false ? 132 : 0}px)`;
      const droop = soil == null ? 0 : Math.max(0, Math.min(1, (45 - s) / 35)) * 34;
      for (const g of leaves) {
        const a = +g.dataset.a, left = a < -90;
        g.style.transform = `rotate(${a + (left ? -droop : droop)}deg)`;
      }
      const m = $(".mk.dry");
      m.style.display = dry == null ? "none" : "";
      if (dry != null) { m.style.transform = `translateY(${Y(dry)}px)`; m.querySelector("text").textContent = `รด ${dry}%`; }
      svg.setAttribute("aria-label", `ภาพจำลอง: ความชื้นดิน ${soil == null ? "ไม่มีข้อมูล" : Math.round(s) + "%"} ${tankOk === false ? "น้ำในถังไม่พอ" : "มีน้ำในถัง"} ${pump ? "กำลังรดน้ำ" : "ปั๊มหยุด"}`);
    },
  };
}
