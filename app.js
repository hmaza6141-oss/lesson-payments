import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence }
  from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore, collection, doc, getDocs, getDoc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, serverTimestamp, writeBatch }
  from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAI6WiK9l5oNmR1tAoMIAr44CcOGrfr-5w",
  authDomain: "lesson-payments-tracker.firebaseapp.com",
  projectId: "lesson-payments-tracker",
  storageBucket: "lesson-payments-tracker.firebasestorage.app",
  messagingSenderId: "148481211538",
  appId: "1:148481211538:web:2a11a708a42040e1f4ba4b"
};
const ALLOWED_EMAIL = "hmaza6141@gmail.com";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ---------------- helpers ---------------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const AR_MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
const AR_DAYS = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
const fmt = (n) => (Number(n)||0).toLocaleString("en-US");
const esc = (s) => String(s==null?"":s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let toastT = null;
function toast(msg){
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(()=>t.classList.remove("show"), 2200);
}
const pad2 = (n)=>String(n).padStart(2,"0");
function ymNow(){ const d=new Date(); return d.getFullYear()+"-"+pad2(d.getMonth()+1); }
function dateNow(){ const d=new Date(); return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate()); }
function ymShift(ym, delta){
  let [y,m] = ym.split("-").map(Number); m += delta;
  while(m<1){m+=12;y--;} while(m>12){m-=12;y++;}
  return y+"-"+pad2(m);
}
function dateShift(ds, delta){
  const [y,m,d] = ds.split("-").map(Number);
  const dt = new Date(y, m-1, d); dt.setDate(dt.getDate()+delta);
  return dt.getFullYear()+"-"+pad2(dt.getMonth()+1)+"-"+pad2(dt.getDate());
}
function ymLabel(ym){ const [y,m]=ym.split("-").map(Number); return AR_MONTHS[m-1]+" "+y; }
function dateLabel(ds){
  const [y,m,d] = ds.split("-").map(Number);
  const dt = new Date(y, m-1, d);
  return AR_DAYS[dt.getDay()]+" "+d+" "+AR_MONTHS[m-1];
}
function normPhone(p){
  let d = String(p||"").replace(/[^\d+]/g,"");
  if(!d) return "";
  if(d.startsWith("+")) d = d.slice(1);
  if(d.startsWith("00")) d = d.slice(2);
  if(d.startsWith("0")) d = "20" + d.slice(1);
  return d;
}
function beep(ok){
  try{
    const AC = window.AudioContext || window.webkitAudioContext; if(!AC) return;
    const ctx = new AC(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.type = "sine"; o.frequency.value = ok ? 880 : 320;
    g.gain.setValueAtTime(0.001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    o.start(); o.stop(ctx.currentTime + 0.24);
    setTimeout(()=>{ try{ctx.close()}catch(e){} }, 400);
  }catch(e){}
  try{ if(navigator.vibrate) navigator.vibrate(ok?60:[40,60,40]); }catch(e){}
}

/* ---------------- state ---------------- */
const state = {
  user: null,
  students: [],
  payments: {},        // studentId -> payment doc
  attendance: {},      // studentId -> attendance doc for selected date
  month: ymNow(),
  date: dateNow(),
  defaultFee: 0,
  classes: [],
  tab: "month",
  classFilter: "",     // "" = all
  attClassFilter: "",
  search: "",
  monthMode: "all",    // all | due
  ready: false,
  repMonth: ymNow()
};
let unsubStudents=null, unsubPayments=null, unsubSettings=null, unsubAtt=null;

/* ---------------- auth ---------------- */
$("#signInBtn").addEventListener("click", async () => {
  const btn = $("#signInBtn"); $("#signinErr").classList.add("hidden");
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span> جارٍ تسجيل الدخول...';
  try{
    await setPersistence(auth, browserLocalPersistence).catch(()=>{});
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try { await signInWithPopup(auth, provider); }
    catch(e){
      if(["auth/popup-blocked","auth/popup-closed-by-user","auth/cancelled-popup-request","auth/operation-not-supported-in-this-environment"].includes(e.code)){
        await signInWithRedirect(auth, provider); return;
      }
      throw e;
    }
  }catch(e){
    $("#signinErr").textContent = "تعذّر تسجيل الدخول: " + (e.code || e.message);
    $("#signinErr").classList.remove("hidden");
  }finally{
    btn.disabled = false;
    btn.innerHTML = "تسجيل الدخول بحساب Google";
  }
});
getRedirectResult(auth).catch(()=>{});
$("#signOutBtn").addEventListener("click", () => signOut(auth));
$("#userChip").addEventListener("click", () => { state.tab="settings"; renderAll(); });

onAuthStateChanged(auth, (user) => {
  state.user = user;
  if(user && user.email !== ALLOWED_EMAIL){
    $("#signinView").classList.remove("hidden");
    $("#appView").classList.add("hidden");
    $("#topBar").classList.add("hidden");
    const err = $("#signinErr");
    err.textContent = "الحساب " + user.email + " مش مسموح له بالدخول. سجّل بحساب صاحب النظام.";
    err.classList.remove("hidden");
    signOut(auth);
    return;
  }
  if(user){
    $("#signinView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#topBar").classList.remove("hidden");
    $("#userEmail").textContent = user.email;
    $("#settingsEmail").textContent = user.email;
    subscribeAll();
  }else{
    $("#signinView").classList.remove("hidden");
    $("#appView").classList.add("hidden");
    $("#topBar").classList.add("hidden");
    unsubscribeAll();
    state.students=[]; state.payments={}; state.attendance={}; state.ready=false;
  }
});

function unsubscribeAll(){
  [unsubStudents,unsubPayments,unsubSettings,unsubAtt].forEach(f=>{ try{f&&f()}catch(e){} });
  unsubStudents=unsubPayments=unsubSettings=unsubAtt=null;
}
function subscribeAll(){
  unsubscribeAll();
  unsubSettings = onSnapshot(doc(db,"settings","app"), snap => {
    const d = snap.exists() ? snap.data() : {};
    state.defaultFee = Number(d.defaultFee||0);
    state.classes = Array.isArray(d.classes) ? d.classes.slice() : [];
    $("#defaultFee").value = state.defaultFee || "";
    renderAll();
  }, err => toast("خطأ في الإعدادات: "+err.code));
  unsubStudents = onSnapshot(query(collection(db,"students"), orderBy("name")), snap => {
    state.students = snap.docs.map(d=>({id:d.id, ...d.data()}));
    state.ready = true; renderAll();
  }, err => toast("خطأ في الطلاب: "+err.code));
  loadPayments();
  loadAttendance();
}
function loadPayments(){
  if(unsubPayments){ try{unsubPayments()}catch(e){} unsubPayments=null; }
  state.payments = {};
  unsubPayments = onSnapshot(query(collection(db,"payments"), where("month","==",state.month)), snap => {
    const map = {}; snap.docs.forEach(d=>{ const v=d.data(); map[v.studentId] = {id:d.id, ...v}; });
    state.payments = map; renderAll();
  }, err => toast("خطأ في المدفوعات: "+err.code));
}
function loadAttendance(){
  if(unsubAtt){ try{unsubAtt()}catch(e){} unsubAtt=null; }
  state.attendance = {};
  unsubAtt = onSnapshot(query(collection(db,"attendance"), where("date","==",state.date)), snap => {
    const map = {}; snap.docs.forEach(d=>{ const v=d.data(); map[v.studentId] = {id:d.id, ...v}; });
    state.attendance = map; renderAll();
  }, err => toast("خطأ في الحضور: "+err.code));
}

/* ---------------- derived ---------------- */
function allClasses(){
  const set = new Set(state.classes.filter(Boolean));
  state.students.forEach(s=>{ if(s.class) set.add(s.class); });
  return Array.from(set).sort((a,b)=>String(a).localeCompare(String(b),"ar"));
}
function feeOf(st){ return Number(st.fee) > 0 ? Number(st.fee) : (state.defaultFee || 0); }
function studentsSorted(){
  return state.students.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),"ar"));
}
function filteredStudents(list, cls){
  return cls ? list.filter(s=>(s.class||"")===cls) : list;
}
function attStatus(stId){ const a = state.attendance[stId]; return a ? a.status : ""; }

/* ---------------- reminders text ---------------- */
function reminderText(st){
  const fee = feeOf(st);
  return "حضرتك، تذكير بخصوص مصروفات الدروس لشهر "+ymLabel(state.month)+" للطالب "+st.name+
    ": المبلغ "+fmt(fee)+" جنيه. شكراً لتعاونكم.";
}
function receiptText(st, amount){
  return "تم استلام "+fmt(amount)+" جنيه مصروفات شهر "+ymLabel(state.month)+" للطالب "+st.name+
    ". شكراً لتعاونكم.";
}
function absenceText(st, ds){
  const cls = st.class ? " ("+st.class+")" : "";
  return "حضرتك، نود إبلاغكم بغياب الطالب "+st.name+cls+" عن حصة يوم "+dateLabel(ds)+
    ". برجاء المتابعة، وشكراً لتعاونكم.";
}
function openWa(phone, text){
  const p = normPhone(phone);
  if(!p){ toast("مفيش رقم لولي الأمر"); return; }
  window.open("https://wa.me/"+p+"?text="+encodeURIComponent(text), "_blank");
}
async function copyText(t){
  try{ await navigator.clipboard.writeText(t); toast("تم النسخ"); }
  catch(e){ prompt("انسخ النص:", t); }
}

/* ---------------- chrome ---------------- */
const TITLES = {month:"المصروفات", attend:"الحضور", students:"الطلاب", reports:"التقارير", settings:"الإعدادات"};
function renderChrome(){
  $("#brandTitle").textContent = TITLES[state.tab] || "مصروفات الدروس";
  $$(".nav button").forEach(b=>b.classList.toggle("on", b.dataset.tab===state.tab));
  ["month","attend","students","reports","settings"].forEach(t=>$("#tab-"+t).classList.toggle("hidden", t!==state.tab));
  $("#fabAdd").classList.toggle("hidden", state.tab!=="students");

  const monthTab = state.tab==="month";
  const dateTab = state.tab==="attend";
  $("#ctxPrev").style.visibility = (monthTab||dateTab||state.tab==="reports") ? "visible" : "hidden";
  $("#ctxNext").style.visibility = $("#ctxPrev").style.visibility;
  $("#statsRow").classList.toggle("hidden", !(monthTab||state.tab==="reports"));

  if(monthTab || state.tab==="reports"){
    const ym = monthTab ? state.month : state.repMonth;
    $("#ctxTitle").textContent = ymLabel(ym);
    $("#ctxSub").textContent = ym;
  } else if(dateTab){
    $("#ctxTitle").textContent = dateLabel(state.date);
    $("#ctxSub").textContent = state.date;
  } else {
    $("#ctxTitle").textContent = "سجل الطلاب";
    $("#ctxSub").textContent = state.students.length + " طالب";
  }
}
function renderClassChips(){
  const cls = allClasses();
  const box = $("#classChips");
  if(!cls.length){ box.innerHTML = ""; return; }
  const opts = [["","كل الصفوف"]].concat(cls.map(c=>[c,c]));
  box.innerHTML = opts.map(([v,l])=>{
    const on = (state.classFilter||"")===v;
    return '<button class="chip'+(on?' on':'')+'" data-cls="'+esc(v)+'">'+esc(l)+'</button>';
  }).join("");
}
function renderAttChips(){
  const cls = allClasses();
  const box = $("#attChips");
  const opts = [["","كل الصفوف"]].concat(cls.map(c=>[c,c]));
  box.innerHTML = opts.map(([v,l])=>{
    const on = (state.attClassFilter||"")===v;
    return '<button class="chip'+(on?' on':'')+'" data-acls="'+esc(v)+'">'+esc(l)+'</button>';
  }).join("");
}

/* ---------------- month view ---------------- */
function renderMonth(){
  const list = filteredStudents(studentsSorted(), state.classFilter);
  let paid=0, due=0, sum=0;
  list.forEach(st=>{ const p=state.payments[st.id]; if(p){ paid++; sum+=Number(p.amount||0);} else due++; });
  $("#st1").textContent = fmt(paid);  $("#st1l").textContent = "دفعوا";
  $("#st2").textContent = fmt(due);   $("#st2l").textContent = "متأخرين";
  $("#st3").textContent = fmt(sum);   $("#st3l").textContent = "محصّل";
  $("#st4").textContent = fmt(list.length); $("#st4l").textContent = "طلاب";

  const chips = [["all","الكل"],["due","المتأخرون"]];
  $("#monthChips").innerHTML = chips.map(([v,l])=>
    '<button class="chip'+(state.monthMode===v?' on':'')+'" data-mode="'+v+'">'+l+'</button>').join("");

  const shown = state.monthMode==="due" ? list.filter(st=>!state.payments[st.id]) : list;
  const box = $("#monthList");
  if(!state.ready){ box.innerHTML = '<div class="empty">جارٍ التحميل…</div>'; return; }
  if(!shown.length){
    box.innerHTML = state.monthMode==="due"
      ? '<div class="empty"><span class="big">✅</span>مفيش متأخرات في '+esc(ymLabel(state.month))+' لهذا الصف.</div>'
      : '<div class="empty"><span class="big">👥</span>مفيش طلاب في هذا الصف.<br>ضيف طالب من تبويب «الطلاب».</div>';
    return;
  }
  box.innerHTML = shown.map(st=>{
    const p = state.payments[st.id];
    const fee = feeOf(st);
    const amt = p ? Number(p.amount||0) : fee;
    const badge = p ? '<span class="badge paid">مدفوع</span>' : '<span class="badge due">متأخر</span>';
    return '<div class="row">'+
      '<div class="who"><b>'+esc(st.name)+'</b><small>'+esc(st.class||"بدون صف")+' · '+fmt(fee)+' جنيه '+badge+'</small></div>'+
      '<div style="display:flex;align-items:center;gap:6px">'+
        '<span class="amt">'+fmt(amt)+'</span>'+
        '<button class="btn mini '+(p?'ok':'ghost')+'" data-act="toggle" data-id="'+st.id+'">'+(p?'دفع':'تسجيل')+'</button>'+
        '<button class="btn mini blue" data-act="wa-pay" data-id="'+st.id+'" title="واتساب">واتس</button>'+
      '</div></div>';
  }).join("");
}

/* ---------------- attendance view ---------------- */
function renderAttendance(){
  $("#attDate").value = state.date;
  renderAttChips();
  const list = filteredStudents(studentsSorted(), state.attClassFilter);
  const counts = {present:0, late:0, absent:0, none:0};
  list.forEach(st=>{ const s = attStatus(st.id); counts[s||"none"]++; });
  const box = $("#attList");
  if(!state.ready){ box.innerHTML = '<div class="empty">جارٍ التحميل…</div>'; return; }
  if(!list.length){ box.innerHTML = '<div class="empty"><span class="big">👥</span>مفيش طلاب في هذا الصف.</div>'; return; }
  const head = '<div class="inline" style="margin-bottom:10px">'+
      '<div class="stat" style="background:var(--ok-soft);color:var(--ok)"><b>'+counts.present+'</b><span>حاضر</span></div>'+
      '<div class="stat" style="background:var(--warn-soft);color:var(--warn)"><b>'+counts.late+'</b><span>متأخر</span></div>'+
      '<div class="stat" style="background:var(--bad-soft);color:var(--bad)"><b>'+counts.absent+'</b><span>غائب</span></div>'+
      '<div class="stat" style="background:#eef2f5;color:var(--muted)"><b>'+counts.none+'</b><span>لم يُسجل</span></div>'+
    '</div>';
  box.innerHTML = head + list.map(st=>{
    const s = attStatus(st.id);
    return '<div class="row">'+
      '<div class="who"><b>'+esc(st.name)+'</b><small>'+esc(st.class||"بدون صف")+'</small></div>'+
      '<div class="att">'+
        '<button class="'+(s==="present"?'on present':'')+'" data-act="att" data-id="'+st.id+'" data-st="present">حاضر</button>'+
        '<button class="'+(s==="late"?'on late':'')+'" data-act="att" data-id="'+st.id+'" data-st="late">متأخر</button>'+
        '<button class="'+(s==="absent"?'on absent':'')+'" data-act="att" data-id="'+st.id+'" data-st="absent">غائب</button>'+
      '</div></div>';
  }).join("");
}

/* ---------------- students view ---------------- */
function renderStudents(){
  const q = state.search.trim();
  let list = filteredStudents(studentsSorted(), state.classFilter);
  if(q) list = list.filter(st=>(st.name||"").includes(q) || (st.class||"").includes(q));
  const box = $("#studentList");
  if(!state.ready){ box.innerHTML = '<div class="empty">جارٍ التحميل…</div>'; return; }
  if(!list.length){
    box.innerHTML = q ? '<div class="empty">مفيش نتائج للبحث.</div>'
      : '<div class="empty"><span class="big">👥</span>ابدأ بإضافة طالب، أو استورد قائمة من Excel.</div>';
    return;
  }
  let html = "", lastClass = null;
  list.forEach(st=>{
    const c = st.class || "بدون صف";
    if(c !== lastClass){ html += '<div class="grp">'+esc(c)+'</div>'; lastClass = c; }
    html += '<div class="row">'+
      '<div class="who"><b>'+esc(st.name)+'</b><small>'+fmt(feeOf(st))+' جنيه'+(st.parentPhone?' · '+esc(st.parentPhone):'')+'</small></div>'+
      '<div style="display:flex;gap:6px">'+
        '<button class="btn mini ghost" data-act="edit" data-id="'+st.id+'">تعديل</button>'+
        '<button class="btn mini ghost" data-act="del" data-id="'+st.id+'">حذف</button>'+
      '</div></div>';
  });
  box.innerHTML = html;
}

/* ---------------- reports ---------------- */
function renderReports(){
  $("#ctxTitle").textContent = ymLabel(state.repMonth);
  $("#ctxSub").textContent = state.repMonth;
  const list = filteredStudents(studentsSorted(), state.classFilter);
  // payments stats
  let paid=0, due=0, sum=0;
  list.forEach(st=>{ const p=state.payments[st.id]; if(p){paid++; sum+=Number(p.amount||0);} else due++; });
  $("#st1").textContent = fmt(paid); $("#st1l").textContent = "دفعوا";
  $("#st2").textContent = fmt(due);  $("#st2l").textContent = "متأخرين";
  $("#st3").textContent = fmt(sum);  $("#st3l").textContent = "محصّل";
  $("#st4").textContent = fmt(list.length); $("#st4l").textContent = "طلاب";

  const cls = allClasses();
  $("#repChips").innerHTML = [["","كل الصفوف"]].concat(cls.map(c=>[c,c])).map(([v,l])=>
    '<button class="chip'+((state.classFilter||"")===v?' on':'')+'" data-cls="'+esc(v)+'">'+esc(l)+'</button>').join("");

  const boxP = $("#repPayments");
  if(!list.length){ boxP.innerHTML = '<div class="empty">مفيش بيانات.</div>'; }
  else{
    const byClass = {};
    list.forEach(st=>{
      const c = st.class || "بدون صف";
      byClass[c] = byClass[c] || {n:0, paid:0, sum:0, due:0};
      byClass[c].n++;
      const p = state.payments[st.id];
      if(p){ byClass[c].paid++; byClass[c].sum += Number(p.amount||0); } else byClass[c].due++;
    });
    let rows = Object.keys(byClass).sort((a,b)=>String(a).localeCompare(String(b),"ar")).map(c=>{
      const v = byClass[c];
      return '<tr><td>'+esc(c)+'</td><td>'+v.n+'</td><td>'+v.paid+'</td><td>'+v.due+'</td><td>'+fmt(v.sum)+'</td></tr>';
    }).join("");
    boxP.innerHTML = '<div class="sec-title">تحصيل المصروفات — '+esc(ymLabel(state.month))+'</div>'+
      '<table class="rep"><thead><tr><th>الصف</th><th>طلاب</th><th>دفعوا</th><th>متأخرين</th><th>محصّل</th></tr></thead><tbody>'+rows+
      '<tr><td><b>الإجمالي</b></td><td><b>'+list.length+'</b></td><td><b>'+paid+'</b></td><td><b>'+due+'</b></td><td><b>'+fmt(sum)+'</b></td></tr>'+
      '</tbody></table>'+
      '<button class="btn ghost mini" style="margin-top:10px" data-act="export-pay">تصدير CSV</button>';
  }

  const boxA = $("#repAttendance");
  boxA.innerHTML = '<div class="sec-title">الحضور في '+esc(dateLabel(state.date))+'</div><div class="empty">جارٍ…</div>';
  loadAttendanceReport(list, boxA);
}
async function loadAttendanceReport(list, box){
  const start = state.month+"-01";
  const end = state.month+"-31";
  let docs = [];
  try{
    const snap = await getDocs(query(collection(db,"attendance"), where("date",">=",start), where("date","<=",end)));
    docs = snap.docs.map(d=>d.data());
  }catch(e){
    box.innerHTML = '<div class="sec-title">تقرير الحضور</div><div class="empty">تعذّر تحميل تقرير الحضور: '+esc(e.code||"")+'</div>';
    return;
  }
  const ids = new Set(list.map(s=>s.id));
  const agg = {};
  state.attReportCache = agg;
  docs.forEach(d=>{ if(!ids.has(d.studentId)) return; const a = agg[d.studentId] = agg[d.studentId] || {p:0,l:0,ab:0}; if(d.status==="present") a.p++; else if(d.status==="late") a.l++; else if(d.status==="absent") a.ab++; });
  const rows = list.map(st=>{
    const a = agg[st.id] || {p:0,l:0,ab:0};
    const total = a.p+a.l+a.ab;
    const rate = total ? Math.round(((a.p+a.l)/total)*100) : 0;
    return '<tr><td>'+esc(st.name)+'</td><td>'+a.p+'</td><td>'+a.l+'</td><td>'+a.ab+'</td><td>'+rate+'%</td></tr>';
  }).join("");
  box.innerHTML = '<div class="sec-title">تقرير الحضور — '+esc(ymLabel(state.repMonth))+'</div>'+
    '<table class="rep"><thead><tr><th>الطالب</th><th>حاضر</th><th>متأخر</th><th>غائب</th><th>نسبة</th></tr></thead><tbody>'+
    (rows || '<tr><td colspan="5">مفيش سجلات</td></tr>')+'</tbody></table>'+
    '<button class="btn ghost mini" style="margin-top:10px" data-act="export-att">تصدير CSV</button>';
}

/* ---------------- settings ---------------- */
function renderSettings(){
  const box = $("#classManager");
  const cls = allClasses();
  if(!cls.length){ box.innerHTML = '<div class="empty" style="padding:8px">مفيش صفوف. أضف صف من تحت.</div>'; return; }
  box.innerHTML = cls.map(c=>{
    const n = state.students.filter(s=>(s.class||"")===c).length;
    return '<div class="row"><div class="who"><b>'+esc(c)+'</b><small>'+n+' طالب</small></div>'+
      '<button class="btn mini ghost" data-act="rename-class" data-cls="'+esc(c)+'">تعديل</button>'+
      '<button class="btn mini ghost" style="color:var(--bad)" data-act="del-class" data-cls="'+esc(c)+'">حذف</button></div>';
  }).join("");
}

/* ---------------- render all ---------------- */
function renderAll(){
  renderChrome();
  renderClassChips();
  if(state.tab==="month") renderMonth();
  else if(state.tab==="attend") renderAttendance();
  else if(state.tab==="students") renderStudents();
  else if(state.tab==="reports") renderReports();
  else renderSettings();
}

/* ---------------- nav ---------------- */
$$(".nav button").forEach(b=>b.addEventListener("click",()=>{
  state.tab = b.dataset.tab; renderAll(); window.scrollTo(0,0);
}));
$("#ctxPrev").addEventListener("click",()=>{
  if(state.tab==="month"){ state.month = ymShift(state.month,-1); loadPayments(); renderAll(); }
  else if(state.tab==="reports"){ state.repMonth = ymShift(state.repMonth,-1); if(state.repMonth!==state.month){ state.month = state.repMonth; loadPayments(); } renderAll(); }
  else if(state.tab==="attend"){ state.date = dateShift(state.date,-1); loadAttendance(); renderAll(); }
});
$("#ctxNext").addEventListener("click",()=>{
  if(state.tab==="month"){ state.month = ymShift(state.month,1); loadPayments(); renderAll(); }
  else if(state.tab==="reports"){ state.repMonth = ymShift(state.repMonth,1); if(state.repMonth!==state.month){ state.month = state.repMonth; loadPayments(); } renderAll(); }
  else if(state.tab==="attend"){ state.date = dateShift(state.date,1); loadAttendance(); renderAll(); }
});
document.addEventListener("click",(ev)=>{
  const c = ev.target.closest("[data-cls]");
  if(c && !c.dataset.act){ state.classFilter = c.dataset.cls; renderAll(); return; }
  const a = ev.target.closest("[data-acls]");
  if(a){ state.attClassFilter = a.dataset.acls; renderAttendance(); return; }
  const m = ev.target.closest("[data-mode]");
  if(m){ state.monthMode = m.dataset.mode; renderMonth(); return; }
});
$("#attDate").addEventListener("change",(e)=>{ state.date = e.target.value || dateNow(); loadAttendance(); renderAll(); });
$("#search").addEventListener("input",(e)=>{ state.search = e.target.value; renderStudents(); });

/* ---------------- actions ---------------- */
document.addEventListener("click", async (ev)=>{
  const btn = ev.target.closest("[data-act]");
  if(!btn) return;
  const act = btn.dataset.act;
  const id = btn.dataset.id;
  const st = id ? state.students.find(s=>s.id===id) : null;

  if(act==="toggle" && st){
    const p = state.payments[st.id];
    try{
      if(p){ await deleteDoc(doc(db,"payments",p.id)); toast("اتشال تسجيل الدفع"); }
      else{
        const amount = feeOf(st);
        await setDoc(doc(db,"payments", st.id+"__"+state.month), {studentId:st.id, month:state.month, amount, paidAt:serverTimestamp(), note:""});
        toast("تم تسجيل "+fmt(amount)+" جنيه");
      }
    }catch(e){ toast("فشل الحفظ: "+e.code); }
  }
  if(act==="wa-pay" && st){
    const p = state.payments[st.id];
    if(p) openWa(st.parentPhone, receiptText(st, Number(p.amount||0)));
    else openWa(st.parentPhone, reminderText(st));
  }
  if(act==="att" && st){
    const status = btn.dataset.st;
    try{
      const ref = doc(db,"attendance", st.id+"__"+state.date);
      const cur = state.attendance[st.id];
      if(cur && cur.status===status){
        await deleteDoc(ref); toast("اتشال تسجيل الحضور");
      }else{
        await setDoc(ref, {studentId:st.id, date:state.date, class:st.class||"", status, at:serverTimestamp()});
        toast(status==="present"?"حاضر: "+st.name:status==="late"?"متأخر: "+st.name:"غائب: "+st.name);
        beep(status!=="absent");
        if(status==="absent" && st.parentPhone){
          setTimeout(()=>{ if(confirm("إرسال إشعار غياب لولي أمر "+st.name+" على واتساب؟")) openWa(st.parentPhone, absenceText(st, state.date)); }, 300);
        }
      }
    }catch(e){ toast("فشل الحفظ: "+e.code); }
  }
  if(act==="edit" && st) openStudentSheet(st);
  if(act==="del" && st){
    if(confirm("تأكيد حذف الطالب «"+st.name+"» وكل سجلاته؟")){
      try{
        const pays = await getDocs(query(collection(db,"payments"), where("studentId","==",st.id)));
        const atts = await getDocs(query(collection(db,"attendance"), where("studentId","==",st.id)));
        const b = writeBatch(db);
        pays.docs.forEach(d=>b.delete(d.ref));
        atts.docs.forEach(d=>b.delete(d.ref));
        b.delete(doc(db,"students",st.id));
        await b.commit();
        toast("تم حذف الطالب");
      }catch(e){ toast("فشل الحذف: "+e.code); }
    }
  }
  if(act==="export-pay") exportPaymentsCsv();
  if(act==="export-att") exportAttendanceCsv();
  if(act==="rename-class") renameClass(btn.dataset.cls);
  if(act==="del-class") deleteClass(btn.dataset.cls);
});

/* ---------------- student sheet ---------------- */
const modalBg = $("#modalBg"), sheet = $("#sheet");
function closeSheet(){ modalBg.classList.remove("show"); sheet.innerHTML=""; }
modalBg.addEventListener("click",(e)=>{ if(e.target===modalBg) closeSheet(); });
$("#fabAdd").addEventListener("click",()=>openStudentSheet(null));

function openStudentSheet(st){
  const editing = !!st;
  const cls = allClasses();
  const opts = ['<option value="">بدون صف</option>'].concat(cls.map(c=>'<option value="'+esc(c)+'"'+((st&&st.class===c)?' selected':'')+'>'+esc(c)+'</option>')).join("");
  sheet.innerHTML =
    '<h3>'+(editing?"تعديل بيانات الطالب":"طالب جديد")+'</h3>'+
    '<div class="field"><label for="fName">اسم الطالب</label><input id="fName" value="'+(editing?esc(st.name):"")+'" placeholder="مثال: أحمد محمد"></div>'+
    '<div class="field"><label for="fClass">الصف</label><select id="fClass">'+opts+'</select>'+
      '<div class="hint">لو الصف مش موجود، ضيفه من الإعدادات.</div></div>'+
    '<div class="inline">'+
      '<div class="field"><label for="fFee">المصروف الشهري</label><input id="fFee" type="number" inputmode="numeric" min="0" value="'+(editing&&st.fee?esc(st.fee):"")+'" placeholder="'+(state.defaultFee||200)+'"></div>'+
      '<div class="field"><label for="fPhone">تليفون ولي الأمر (اختياري)</label><input id="fPhone" type="tel" inputmode="tel" value="'+(editing?esc(st.parentPhone||""):"")+'" placeholder="01xxxxxxxxx"></div>'+
    '</div>'+
    '<div class="sheet-actions"><button class="btn ghost" id="cancelSheet">إلغاء</button><button class="btn" id="saveStudent">حفظ</button></div>';
  modalBg.classList.add("show");
  $("#cancelSheet").addEventListener("click", closeSheet);
  $("#saveStudent").addEventListener("click", async ()=>{
    const name = $("#fName").value.trim();
    const clsV = $("#fClass").value;
    const feeRaw = $("#fFee").value.trim();
    const phone = $("#fPhone").value.trim();
    if(!name){ toast("اكتب اسم الطالب"); return; }
    const data = {name, class: clsV, fee: feeRaw===""?(state.defaultFee||0):Number(feeRaw), parentPhone: phone};
    try{
      if(editing){ await updateDoc(doc(db,"students",st.id), data); toast("تم التعديل"); }
      else{ await addDoc(collection(db,"students"), {...data, active:true, createdAt:serverTimestamp()}); toast("تمت الإضافة"); }
      closeSheet();
    }catch(e){ toast("فشل الحفظ: "+e.code); }
  });
}

/* ---------------- settings actions ---------------- */
$("#saveSettings").addEventListener("click", async ()=>{
  const v = Number($("#defaultFee").value||0);
  try{ await setDoc(doc(db,"settings","app"), {defaultFee:v}, {merge:true}); toast("تم حفظ الإعدادات"); }
  catch(e){ toast("فشل الحفظ: "+e.code); }
});
$("#addClass").addEventListener("click", async ()=>{
  const v = $("#newClass").value.trim();
  if(!v){ toast("اكتب اسم الصف"); return; }
  const cls = allClasses();
  if(cls.includes(v)){ toast("الصف موجود بالفعل"); return; }
  try{
    await setDoc(doc(db,"settings","app"), {classes: cls.concat([v])}, {merge:true});
    $("#newClass").value=""; toast("تمت إضافة الصف");
  }catch(e){ toast("فشل الحفظ: "+e.code); }
});
async function renameClass(oldName){
  const v = prompt("اسم الصف الجديد:", oldName);
  if(!v || v===oldName) return;
  const cls = allClasses().map(c=>c===oldName?v:c);
  try{
    await setDoc(doc(db,"settings","app"), {classes: cls}, {merge:true});
    const affected = state.students.filter(s=>(s.class||"")===oldName);
    const b = writeBatch(db);
    affected.forEach(s=>b.update(doc(db,"students",s.id), {class:v}));
    await b.commit();
    toast("تم تعديل الصف");
  }catch(e){ toast("فشل التعديل: "+e.code); }
}

async function deleteClass(name){
  const n = state.students.filter(s=>(s.class||"")===name).length;
  if(n){ toast("الصف فيه "+n+" طالب. انقلهم لصف تاني الأول"); return; }
  if(!confirm("حذف الصف «"+name+"»؟")) return;
  try{
    const cls = allClasses().filter(c=>c!==name);
    await setDoc(doc(db,"settings","app"), {classes: cls}, {merge:true});
    if(state.classFilter===name) state.classFilter="";
    if(state.attClassFilter===name) state.attClassFilter="";
    toast("تم حذف الصف");
    renderAll();
  }catch(e){ toast("فشل الحذف: "+e.code); }
}

/* ---------------- csv export ---------------- */
function downloadCsv(name, rows){
  const csv = rows.map(r=>r.map(c=>'"'+String(c==null?"":c).replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const blob = new Blob(["\ufeff"+csv], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href=url; a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(url), 3000);
}
function exportPaymentsCsv(){
  const list = filteredStudents(studentsSorted(), state.classFilter);
  const rows = [["الاسم","الصف","المصروف","الحالة","المبلغ المدفوع","الشهر"]];
  list.forEach(st=>{ const p=state.payments[st.id]; rows.push([st.name, st.class||"", feeOf(st), p?"مدفوع":"متأخر", p?Number(p.amount||0):0, state.month]); });
  downloadCsv("payments-"+state.month+".csv", rows);
}
function exportAttendanceCsv(){
  const list = filteredStudents(studentsSorted(), state.classFilter);
  const rows = [["الاسم","الصف","حاضر","متأخر","غائب","نسبة الحضور","الشهر"]];
  const agg = state.attReportCache || {};
  list.forEach(st=>{
    const a = agg[st.id] || {p:0,l:0,ab:0}; const total=a.p+a.l+a.ab;
    rows.push([st.name, st.class||"", a.p, a.l, a.ab, total?Math.round(((a.p+a.l)/total)*100)+"%":"0%", state.repMonth]);
  });
  downloadCsv("attendance-"+state.repMonth+".csv", rows);
}

/* ---------------- import ---------------- */
$("#importBtn").addEventListener("click", ()=>{
  sheet.innerHTML =
    '<h3>استيراد الطلاب من Excel</h3>'+
    '<div class="field"><label for="impFile">اختر ملف .xlsx أو .csv</label><input id="impFile" type="file" accept=".xlsx,.xls,.csv"></div>'+
    '<div class="note" style="text-align:right;line-height:1.9">الملف لازم يكون فيه صف عناوين بالأعمدة: '+
      '<b>الاسم</b> ، <b>الصف</b> ، <b>المصروف</b> ، <b>تليفون ولي الأمر</b> (اختياري).</div>'+
    '<button class="btn ghost block" id="tplBtn" style="margin-top:10px">تنزيل نموذج جاهز (CSV)</button>'+
    '<div id="impPreview" style="margin-top:12px"></div>'+
    '<div class="sheet-actions"><button class="btn ghost" id="cancelSheet2">إغلاق</button></div>';
  modalBg.classList.add("show");
  $("#cancelSheet2").addEventListener("click", closeSheet);
  $("#tplBtn").addEventListener("click", downloadTemplate);
  $("#impFile").addEventListener("change", handleImportFile);
});
function downloadTemplate(){
  downloadCsv("students-template.csv", [
    ["الاسم","الصف","المصروف","تليفون ولي الأمر"],
    ["أحمد محمد","الصف الثالث الإعدادي","150","01000000000"],
    ["مريم علي","الصف الثاني الإعدادي","120",""]
  ]);
}
function normalizeHeader(h){
  const s = String(h||"").trim().toLowerCase();
  if(/اسم|name/.test(s)) return "name";
  if(/صف|فصل|class|grade/.test(s)) return "class";
  if(/مصروف|مبلغ|fee|amount|price/.test(s)) return "fee";
  if(/تليفون|هاتف|موبايل|phone|mobile|whats/.test(s)) return "phone";
  return "";
}
async function handleImportFile(ev){
  const file = ev.target.files[0];
  if(!file) return;
  const box = $("#impPreview");
  box.innerHTML = '<div class="empty">جارٍ قراءة الملف…</div>';
  try{
    let rows = [];
    if(/\.csv$/i.test(file.name)){
      const text = await file.text();
      rows = parseCsv(text);
    }else{
      if(!window.XLSX) await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
      const buf = await file.arrayBuffer();
      const wb = window.XLSX.read(buf, {type:"array"});
      const ws = wb.Sheets[wb.SheetNames[0]];
      rows = window.XLSX.utils.sheet_to_json(ws, {header:1, raw:false, defval:""});
    }
    if(!rows.length){ box.innerHTML = '<div class="err">الملف فاضي.</div>'; return; }
    const head = rows[0].map(normalizeHeader);
    if(head.indexOf("name")<0){ box.innerHTML = '<div class="err">مش لاقي عمود «الاسم» في أول صف.</div>'; return; }
    const items = [];
    for(let i=1;i<rows.length;i++){
      const r = rows[i]; if(!r || !String(r[head.indexOf("name")]||"").trim()) continue;
      const get = (k)=>{ const j = head.indexOf(k); return j>=0 ? String(r[j]||"").trim() : ""; };
      const feeRaw = get("fee").replace(/[^\d.]/g,"");
      items.push({
        name: get("name"),
        class: get("class"),
        fee: feeRaw==="" ? (state.defaultFee||0) : Number(feeRaw),
        parentPhone: get("phone")
      });
    }
    if(!items.length){ box.innerHTML = '<div class="err">مفيش صفوف فيها أسماء.</div>'; return; }
    const preview = items.slice(0,8).map(it=>
      '<div class="row" style="padding:8px 0"><div class="who"><b>'+esc(it.name)+'</b><small>'+esc(it.class||"بدون صف")+' · '+fmt(it.fee)+' جنيه'+(it.parentPhone?' · '+esc(it.parentPhone):'')+'</small></div></div>').join("");
    box.innerHTML = '<div class="sec-title">معاينة: '+items.length+' طالب</div>'+preview+
      (items.length>8?'<div class="note">و '+(items.length-8)+' طالب كمان…</div>':'')+
      '<button class="btn block" id="impSave" style="margin-top:12px">حفظ '+items.length+' طالب</button>';
    $("#impSave").addEventListener("click", ()=>saveImport(items));
  }catch(e){
    box.innerHTML = '<div class="err">تعذّر قراءة الملف: '+esc(e.message||e)+'</div>';
  }
}
function parseCsv(text){
  const rows=[]; let row=[], cur="", q=false;
  for(let i=0;i<text.length;i++){
    const ch = text[i];
    if(q){
      if(ch==='"'){ if(text[i+1]==='"'){ cur+='"'; i++; } else q=false; }
      else cur+=ch;
    }else{
      if(ch==='"') q=true;
      else if(ch===','){ row.push(cur); cur=""; }
      else if(ch==="\n"){ row.push(cur); rows.push(row); row=[]; cur=""; }
      else if(ch==="\r"){}
      else cur+=ch;
    }
  }
  if(cur!=="" || row.length){ row.push(cur); rows.push(row); }
  return rows.filter(r=>r.some(c=>String(c).trim()!==""));
}
async function saveImport(items){
  const btn = $("#impSave"); if(btn){ btn.disabled = true; btn.textContent = "جارٍ الحفظ…"; }
  try{
    const cls = allClasses();
    const newCls = items.map(i=>i.class).filter(c=>c && !cls.includes(c));
    const uniqNew = Array.from(new Set(newCls));
    if(uniqNew.length) await setDoc(doc(db,"settings","app"), {classes: cls.concat(uniqNew)}, {merge:true});
    let batch = writeBatch(db), n = 0, total = 0;
    for(const it of items){
      batch.set(doc(collection(db,"students")), {name:it.name, class:it.class, fee:it.fee, parentPhone:it.parentPhone, active:true, createdAt:serverTimestamp()});
      n++; total++;
      if(n===400){ await batch.commit(); batch = writeBatch(db); n=0; }
    }
    if(n) await batch.commit();
    closeSheet(); toast("تم استيراد "+total+" طالب");
  }catch(e){
    toast("فشل الاستيراد: "+(e.code||e.message));
    if(btn){ btn.disabled=false; btn.textContent="حاول تاني"; }
  }
}
function loadScript(src){
  return new Promise((res,rej)=>{
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = ()=>rej(new Error("تعذّر تحميل مكتبة Excel"));
    document.head.appendChild(s);
  });
}

/* ---------------- QR cards ---------------- */
$("#cardsBtn").addEventListener("click", async ()=>{
  const list = filteredStudents(studentsSorted(), state.classFilter);
  if(!list.length){ toast("مفيش طلاب"); return; }
  sheet.innerHTML = '<h3>كروت QR'+(state.classFilter?" — "+esc(state.classFilter):"")+'</h3><div class="empty">جارٍ التجهيز…</div>';
  modalBg.classList.add("show");
  try{
    if(!window.qrcode) await loadScript("https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js");
    const cards = list.map(st=>{
      const qr = window.qrcode(0,"M"); qr.addData(st.id); qr.make();
      return '<div class="pcard">'+qr.createSvgTag({cellSize:3, margin:0})+'<b>'+esc(st.name)+'</b><small>'+esc(st.class||"")+'</small></div>';
    }).join("");
    sheet.innerHTML = '<h3>كروت QR'+(state.classFilter?" — "+esc(state.classFilter):"")+'</h3>'+
      '<div class="note no-print" style="text-align:right;margin-bottom:8px">اطبعها واقطعها، ووزّعها على الطلاب لمسحها في الحضور.</div>'+
      '<div class="print-grid">'+cards+'</div>'+
      '<div class="sheet-actions no-print"><button class="btn ghost" id="cancelSheet3">إغلاق</button><button class="btn" id="printCards">طباعة</button></div>';
    $("#cancelSheet3").addEventListener("click", closeSheet);
    $("#printCards").addEventListener("click", ()=>window.print());
  }catch(e){
    sheet.innerHTML = '<h3>كروت QR</h3><div class="err">تعذّر تجهيز الكروت: '+esc(e.message||e)+'</div>'+
      '<div class="sheet-actions"><button class="btn ghost" id="cancelSheet3">إغلاق</button></div>';
    $("#cancelSheet3").addEventListener("click", closeSheet);
  }
});

/* ---------------- scanner ---------------- */
let scanStream=null, scanTimer=null, scanDetector=null;
$("#scanBtn").addEventListener("click", openScanner);
function stopScan(){
  if(scanTimer){ clearInterval(scanTimer); scanTimer=null; }
  if(scanStream){ scanStream.getTracks().forEach(t=>t.stop()); scanStream=null; }
}
async function openScanner(){
  sheet.innerHTML =
    '<h3>مسح كود الطالب</h3>'+
    '<div class="scanbox" id="scanBox"><video id="scanVideo" playsinline muted></video><div class="scanline"></div></div>'+
    '<div class="field" style="margin-top:12px"><label for="manualCode">أو اكتب اسم/كود الطالب</label>'+
      '<input id="manualCode" placeholder="اسم الطالب أو الكود"></div>'+
    '<button class="btn block ghost" id="manualGo">تسجيل حضور يدوي</button>'+
    '<div id="scanResult"></div>'+
    '<div class="sheet-actions"><button class="btn ghost" id="closeScan">إغلاق</button></div>';
  modalBg.classList.add("show");
  $("#closeScan").addEventListener("click", ()=>{ stopScan(); closeSheet(); });
  $("#manualGo").addEventListener("click", ()=>{
    const v = $("#manualCode").value.trim();
    if(!v) return;
    const st = state.students.find(s=>s.id===v) || state.students.find(s=>(s.name||"").includes(v));
    if(st) markPresent(st);
    else toast("مش لاقي طالب بالاسم ده");
  });
  const video = $("#scanVideo");
  try{
    scanStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
    video.srcObject = scanStream; await video.play();
    if(!("BarcodeDetector" in window)){
      $("#scanResult").innerHTML = '<div class="note">المتصفح ده مش بيدعم المسح بالكاميرا. استخدم البحث بالاسم فوق.</div>';
      return;
    }
    scanDetector = new window.BarcodeDetector({formats:["qr_code","code_128","ean_13","code_39"]});
    scanTimer = setInterval(async ()=>{
      if(!scanStream || !video.videoWidth) return;
      try{
        const codes = await scanDetector.detect(video);
        if(codes && codes.length){
          const raw = String(codes[0].rawValue||"").trim();
          const st = state.students.find(s=>s.id===raw);
          if(st) markPresent(st);
        }
      }catch(e){}
    }, 500);
  }catch(e){
    $("#scanResult").innerHTML = '<div class="err">تعذّر تشغيل الكاميرا: '+esc(e.message||e)+'</div>';
  }
}
async function markPresent(st){
  try{
    await setDoc(doc(db,"attendance", st.id+"__"+state.date), {studentId:st.id, date:state.date, class:st.class||"", status:"present", at:serverTimestamp()});
    beep(true);
    const cur = state.attendance[st.id];
    $("#scanResult").innerHTML = '<div class="scan-hit"><b>'+esc(st.name)+'</b><small>'+esc(st.class||"")+(cur&&cur.status!=="present"?" — كان مسجل "+esc(cur.status):"")+'</small><div style="margin-top:6px"><span class="badge present">تم تسجيل الحضور</span></div></div>';
  }catch(e){ toast("فشل التسجيل: "+e.code); }
}

renderAll();
