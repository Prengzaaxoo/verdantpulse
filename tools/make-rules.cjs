// สร้าง database.rules.json: node tools/make-rules.cjs database.rules.json
// แก้กฎที่ไฟล์นี้ แล้ววางผลลัพธ์ใน Firebase Console > Realtime Database > Rules
const notSusp="root.child('userStatus').child(auth.uid).val() !== 'suspended'";
const SU=`auth != null && root.child('users').child(auth.uid).exists() && ${notSusp}`;
const AD=`auth != null && root.child('admins').child(auth.uid).val() === true && ${notSusp}`;
const ownBy=d=>`(${SU} && root.child('devices').child(${d}).child('meta/owner').val() === auth.uid)`;
const OWN=ownBy('$did'), OA=`(${OWN}) || (${AD})`;
const DEV="auth != null && root.child('devices').child($did).child('meta/deviceUid').val() === auth.uid";
const EX=e=>`(${e}) && newData.exists()`;
const num=(a,b)=>`newData.isNumber() && newData.val() >= ${a} && newData.val() <= ${b}`;
const str=(a,b)=>`newData.isString() && newData.val().length >= ${a} && newData.val().length <= ${b}`;
const bool="newData.isBoolean()", no={".validate":false};
const V=v=>({".validate":v});
const oneOf=(...a)=>a.map(x=>`newData.val() === '${x}'`).join(' || ');
const key=(re,v)=>({".validate":`$k.matches(${re})${v?` && ${v}`:''}`});
const pin=V(num(0,39)), label=V(str(1,24));
// ค่าเซนเซอร์: i0 ถึง i5 และ i0h ถึง i5h สำหรับความชื้นของ DHT
const readings={"$k":{".validate":`$k.matches(/^i[0-5]h?$/) && ${num(-55,125)}`}};
const cond={".validate":"newData.hasChildren(['in','op','v'])",in:V("newData.isString() && newData.val().matches(/^i[0-5]h?$/)"),op:V(oneOf('lt','gt','is')),v:V(num(-55,125)),$other:no};
const setup={
 in:{$k:{...key('/^i[0-5]$/',"newData.hasChildren(['type','pin','name'])"),type:V(oneOf('soil','ldr','analog','dht11','dht22','ds18b20','float','pir','button')),pin,name:label,a:V(num(0,4095)),b:V(num(0,4095)),low:V(bool),$other:no}},
 out:{$k:{...key('/^o[0-5]$/',"newData.hasChildren(['type','pin','name','low'])"),type:V(oneOf('pump','valve','light','fan','mist','other')),pin,name:label,low:V(bool),$other:no}},
 rules:{$k:{...key('/^r[0-9]$/',"newData.hasChildren(['on','out','sec','gap']) && (newData.hasChild('c0') || newData.hasChildren(['t','days']))"),
  on:V(bool),out:V("newData.isString() && newData.val().matches(/^o[0-5]$/) && newData.parent().parent().parent().child('out').child(newData.val()).exists()"),
  sec:V(num(1,43200)),gap:V(num(1,1440)),hold:V(bool),t:V(num(0,1439)),days:V(num(0,127)),end:V(num(-55,125)),c0:cond,c1:cond,$other:no}},
 $other:no};
const rules={rules:{
 ".read":false,".write":false,
 settings:{".read":true,".write":AD,signupOpen:V(bool),notice:V(str(0,200)),$other:no},
 admins:{".read":AD,$uid:{".read":"auth != null && auth.uid === $uid",".write":`(${AD}) && $uid !== auth.uid`,".validate":"newData.val() === true"}},
 users:{".read":AD,$uid:{
  ".read":"auth != null && auth.uid === $uid",
  ".write":`auth != null && auth.uid === $uid && newData.exists() && ${notSusp} && (data.exists() || root.child('settings/signupOpen').val() !== false)`,
  ".validate":"newData.hasChildren(['name','email','createdAt'])",
  name:V(str(1,60)),email:V("newData.val() === auth.token.email"),
  createdAt:V("data.exists() ? newData.val() === data.val() : newData.val() === now"),
  lastLogin:V("newData.val() === now || newData.val() === data.val()"),$other:no}},
 userStatus:{".read":AD,$uid:{".read":"auth != null && auth.uid === $uid",".write":`(${AD}) && $uid !== auth.uid`,".validate":"newData.val() === 'active' || newData.val() === 'suspended'"}},
 userDevices:{$uid:{".read":`(${SU} && auth.uid === $uid) || (${AD})`,$did:{".write":`(${SU} && auth.uid === $uid) || (${AD})`,
  ".validate":"newData.val() === true && newData.parent().parent().parent().child('devices').child($did).child('meta/owner').val() === $uid"}}},
 devices:{".read":AD,$did:{
  ".read":`(${AD}) || (${SU} && data.child('meta/owner').val() === auth.uid)`,
  ".write":`(!newData.exists() && (${OA})) || (${SU} && !data.exists() && newData.child('meta/owner').val() === auth.uid)`,
  ".validate":"$did.matches(/^vp-[a-z0-9]{6,12}$/) && newData.hasChildren(['meta','control'])",
  meta:{".validate":"newData.hasChildren(['name','owner','deviceUid','createdAt'])",
   name:{".write":EX(OA),...V(str(1,40))},place:{".write":EX(OA),...V(str(0,60))},plant:{".write":EX(OA),...V(str(0,40))},
   deviceUid:{".write":EX(OWN),...V(str(1,128))},
   owner:V("data.exists() ? newData.val() === data.val() : newData.val() === auth.uid"),
   createdAt:V("data.exists() ? newData.val() === data.val() : newData.val() === now"),$other:no},
  control:{".read":DEV,".validate":"newData.hasChildren(['mode','rev'])",
   mode:{".write":EX(OA),...V(oneOf('manual','auto','off'))},
   // เลขชุดการตั้งค่า ต้องเพิ่มพร้อมกับ setup เสมอ ESP32 เห็นเลขเปลี่ยนจึงโหลดชุดใหม่
   rev:{".write":EX(OA),...V(num(0,4294967295))},
   cmd:{$k:{".write":EX(OA),...key('/^o[0-5]$/',"newData.hasChildren(['id','on','sec','at','by'])"),
    id:V(str(6,40)),on:V(bool),sec:V(num(0,43200)),at:V("newData.val() === now"),by:V("newData.val() === auth.uid"),$other:no}},$other:no},
  setup:{".read":DEV,".write":EX(OA),...setup},
  ack:{$k:{".write":DEV,...key('/^o[0-5]$/',"newData.hasChildren(['id','result','at'])"),id:V(str(1,40)),result:V(str(1,24)),at:V("newData.val() === now"),$other:no}},
  state:{".write":DEV,".validate":"newData.hasChild('lastSeen')",v:readings,
   o:{$k:{...key('/^o[0-5]$/',"newData.hasChild('on')"),on:V(bool),src:V(oneOf('manual','rule','time')),left:V(num(0,43200)),$other:no}},
   mode:V(str(1,12)),rev:V(num(0,4294967295)),error:V(str(1,24)),rssi:V(num(-130,0)),fw:V(str(1,16)),up:V(num(0,4294967295)),lastWater:V(num(0,99999999999999)),lastSeen:V("newData.val() === now"),$other:no},
  $other:no}},
 history:{$did:{".read":OA,".write":`!newData.exists() && (${OA})`,$slot:{".write":EX(DEV),
  ".validate":"$slot.matches(/^s[0-9]{4}$/) && newData.hasChild('t')",t:V("newData.isNumber() && newData.val() > 1600000000000 && newData.val() <= now + 120000"),v:readings,$other:no}}},
 events:{$did:{".read":OA,".write":`!newData.exists() && (${OA})`,$slot:{".write":EX(DEV),
  ".validate":"$slot.matches(/^e[0-9]{3}$/) && newData.hasChildren(['t','out','src','end','sec'])",t:V("newData.isNumber() && newData.val() > 1600000000000 && newData.val() <= now + 120000"),
  out:V("newData.isString() && newData.val().matches(/^o[0-5]$/)"),rule:V("newData.isString() && newData.val().matches(/^r[0-9]$/)"),src:V(oneOf('manual','rule','time')),end:V(str(1,16)),sec:V(num(0,4294967)),before:V(num(0,100)),after:V(num(0,100)),$other:no}}},
 logs:{".read":AD,".write":`!newData.exists() && (${AD})`,$id:{".write":`(${SU} && !data.exists() && newData.exists()) || (${AD} && !newData.exists())`,
  ".validate":"newData.hasChildren(['t','uid','action'])",t:V("newData.val() === now"),uid:V("newData.val() === auth.uid"),action:V(str(1,40)),detail:V(str(0,200)),$other:no}}
}};
require('fs').writeFileSync(process.argv[2],JSON.stringify(rules,null,2)+"\n");
