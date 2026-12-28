import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, doc, onSnapshot, addDoc, getDoc, getDocs, setDoc, deleteDoc, deleteField, updateDoc, runTransaction, increment, arrayUnion, query, where, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); kids.flat().forEach(k => e.append(k)); return e; };

if (firebaseConfig.apiKey === "PASTE_HERE") { $("cfgWarn").hidden = false; throw new Error("firebase config missing"); }
const app = initializeApp(firebaseConfig), db = getFirestore(app), auth = getAuth(app);

const BASE_DEPTS = ["الصيانة العامة", "صيانة IS", "صيانة الكولد إند", "صيانة المكابس", "فريق التغييرات", "التشكيل", "مخزن مستلزمات"];
const BASE_LOCS = ["مصنع ١", "مصنع ٢", "مصنع ٣", "مخزن ٤"];
const extraLocs = () => { try { return JSON.parse(localStorage.getItem("xlocs") || "[]"); } catch (e) { return []; } };
let LOCS = [...BASE_LOCS], metaLocs = [];
async function loadMetaLocs() {
  try { const s = await getDoc(doc(db, "meta", "locations")); const l = s.exists() ? s.data().list : null; if (Array.isArray(l)) metaLocs = l; } catch (e) {}
  fillLocs();
}
function fillLocs() {
  LOCS = [...new Set([...BASE_LOCS, ...metaLocs, ...extraLocs(), ...parts.flatMap(p => Array.isArray(p.locs) ? p.locs : [])])];
  renderLocBoxes("flocs", null);
  renderLocBoxes("elocs", editPart ? (editPart.locs || []) : null);
}
function renderLocBoxes(id, selected) {
  const box = $(id); if (!box) return;
  const sel = new Set(selected || [...box.querySelectorAll("input:checked")].map(i => i.value));
  box.style.cssText = "display:flex;flex-wrap:wrap;gap:6px 14px;margin:4px 0";
  box.replaceChildren(...LOCS.map(l => el("label", { className: "lbl", style: "margin:0" }, el("input", { type: "checkbox", value: l, checked: sel.has(l) }), " " + l)));
}
const checkedLocs = id => { const b = $(id); return b ? [...b.querySelectorAll("input:checked")].map(i => i.value) : []; };
const extraDepts = () => { try { return JSON.parse(localStorage.getItem("xdepts") || "[]"); } catch (e) { return []; } };
let DEPTS = [...BASE_DEPTS];
const DSEL = [["deptFilter", "كل الأقسام"], ["fdept", "القسم (اختياري)"], ["edept", "القسم"], ["rdept", "قسمك (اختياري)"]];
// الأقسام = الأساسية + اللي المالك أضافها + أي قسم مستخدم في قطعة (عشان يظهر لكل الناس)
function fillDepts() {
  DEPTS = [...new Set([...BASE_DEPTS, ...extraDepts(), ...parts.map(p => p.dept).filter(Boolean)])];
  DSEL.forEach(([id, first]) => { const s = $(id), v = s.value; s.replaceChildren(el("option", { value: "", textContent: first }), ...DEPTS.map(d => el("option", { value: d, textContent: d }))); s.value = DEPTS.includes(v) ? v : ""; });
}
let deptF = "", editPart = null;
let parts = [];
const openCards = new Set();   // الكروت اللي المستخدم فتح تفاصيلها
fillDepts(); loadMetaLocs();
$("deptFilter").onchange = e => { deptF = e.target.value; render(); };
let cat = "الكل", isOwner = false, reqPart = null, unsubReq = null;
const flash = t => { const m = $("msg"); m.textContent = t; m.hidden = false; setTimeout(() => m.hidden = true, 6000); };
const arN = n => String(n).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);
// بحث ذكي: توحيد الحروف العربية والأرقام عشان الكتابة المختلفة توصل لنفس القطعة
const normAr = t => String(t || "").toLowerCase()
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
  .replace(/[إأآا]/g, "ا").replace(/ة/g, "ه").replace(/[ىي]/g, "ي")
  .replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ـ/g, "")
  .replace(/[ً-ٰٟ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// ---- عناصر شارة NEW: بتتحقن من هنا بدل تعديل index.html ----
(function injectNewBadgeUI() {
  [["new-badge.css?v=20261210B", "data-newbadge"], ["card-details.css?v=20261210B", "data-carddetails"]].forEach(([href, attr]) => {
    if (document.querySelector("link[" + attr + "]")) return;
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = href; l.setAttribute(attr, "1");
    document.head.append(l);
  });
  const top = document.querySelector("#lb .lbTop"), nm = document.getElementById("lbName");
  if (top && nm && !document.getElementById("lbNew")) {
    const sp = document.createElement("span");
    sp.id = "lbNew"; sp.className = "newpill lbNew"; sp.textContent = "NEW"; sp.hidden = true;
    nm.after(sp);
  }
  const equ = document.getElementById("equ");
  if (equ && !document.getElementById("enew")) {
    const lab = document.createElement("label");
    lab.className = "lbl";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.id = "enew";
    lab.append(cb, " شارة NEW ظاهرة على القطعة");
    const hint = document.createElement("p"); hint.id = "enewHint"; hint.className = "hint";
    equ.closest("label").after(lab, hint);
  }
})();

// ---- شارة NEW: تظهر لوحدها ١٤ يوم من تاريخ الإضافة، وتتشال لوحدها بعدهم، والمخزن يقدر يشيلها بإيده في أي وقت ----
const NEW_MS = 14 * 864e5;
const tsMs = v => !v ? 0 : (typeof v === "number" ? v : (v instanceof Date ? v.getTime() : (typeof v.toMillis === "function" ? v.toMillis() : (v.seconds ? v.seconds * 1000 : 0))));
// آخر لحظة الشارة ظاهرة (0 = مش ظاهرة)
function newEndsAt(p) {
  if (!p) return 0;
  if (p.newOff === true) return 0;              // المخزن شالها بإيده
  const u = tsMs(p.newUntil); if (u) return u;  // مدة مخصصة
  const c = tsMs(p.createdAt); return c ? c + NEW_MS : 0;
}
const isNewPart = p => newEndsAt(p) > Date.now();
const newDaysLeft = p => Math.max(1, Math.ceil((newEndsAt(p) - Date.now()) / 864e5));

// عرض فوري من نسخة محفوظة محليًا، وبعدها تحديث من السيرفر
const PARTS_CACHE = "partsCache1";
function readPartsCache() {
  try {
    const o = JSON.parse(localStorage.getItem(PARTS_CACHE) || "null");
    if (!o || !Array.isArray(o.parts) || !o.parts.length) return null;
    if (Date.now() - (o.t || 0) > 14 * 864e5) return null;
    return o.parts;
  } catch (e) { return null; }
}
function writePartsCache(ps) { try { localStorage.setItem(PARTS_CACHE, JSON.stringify({ t: Date.now(), parts: ps })); } catch (e) {} }
{ const c = readPartsCache(); if (c) { window.__ld = true; parts = c; render(); } }
onSnapshot(collection(db, "parts"), s => { window.__ld = true; parts = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)); render(); renderLow(); writePartsCache(parts); openDeepPart(); },
  e => flash("تعذر تحميل القطع: " + e.message));

// ---- الصور: نسخة صغيرة (thumb) للقائمة، وكل صورة كاملة في مستند لوحدها بيتحمّل لما تفتح القطعة ----
// الصورة الأولى في partimg/{id}، والباقي في partimg/{id}__2 .. __n (كل صورة تحت حد المستند 1MB)
const imgDocId = (pid, i) => (i <= 1 ? pid : pid + "__" + i);
// كاش في الذاكرة + نسخة عرض مضغوطة (~1000px) عشان التقليب يبقى فوري
const imgCache = new Map();
// كاش دائم في المتصفح (IndexedDB) عشان الزيارة التانية تبقى فورية
const idbImg = (() => { let p; return () => p || (p = new Promise((res, rej) => { const r = indexedDB.open("partsimg", 1); r.onupgradeneeded = () => r.result.createObjectStore("img"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); })();
async function idbImgGet(k) { try { const d = await idbImg(); return await new Promise(res => { const q = d.transaction("img", "readonly").objectStore("img").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } }
async function idbImgPut(k, v) { try { const d = await idbImg(); d.transaction("img", "readwrite").objectStore("img").put(v, k); } catch (e) {} }
const dispId = (pid, i) => imgDocId(pid, i) + "d";
async function getPartImg(pid, idx) {
  const k = pid + "|" + idx;
  if (imgCache.has(k)) return imgCache.get(k);
  try { const s = await getDoc(doc(db, "partimg", imgDocId(pid, idx))); const v = s.exists() ? (s.data().img || "") : ""; if (v) imgCache.set(k, v); return v; } catch (e) { return ""; }
}
async function makeDisplay(src) {
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  return encJpeg(im, 1200, 0.75);
}
async function getDisplayImg(pid, idx) {
  const k = pid + "|d" + idx;
  if (imgCache.has(k)) return imgCache.get(k);
  const stored = await idbImgGet(k);
  if (stored) { imgCache.set(k, stored); return stored; }
  try { const s = await getDoc(doc(db, "partimg", dispId(pid, idx))); if (s.exists() && s.data().img) { imgCache.set(k, s.data().img); idbImgPut(k, s.data().img); return s.data().img; } } catch (e) {}
  const full = await getPartImg(pid, idx);
  if (!full) return "";
  let small = full;
  try { small = await makeDisplay(full); if (isOwner) setDoc(doc(db, "partimg", dispId(pid, idx)), { img: small }).catch(() => {}); } catch (e) {}
  imgCache.set(k, small); idbImgPut(k, small);
  return small;
}
async function preloadPart(p) { const n = Math.max(1, p.nimg || 1); await Promise.all(Array.from({ length: n }, (_, k) => getDisplayImg(p.id, k + 1).catch(() => ""))); }
async function loadPartImgs(p) {
  const n = Math.max(1, p.nimg || 1);
  const arr = await Promise.all(Array.from({ length: n }, (_, k) => getDisplayImg(p.id, k + 1).catch(() => "")));
  return arr.filter(Boolean);
}

// ---- معرض الصور: كل صورة لوحدها، بزوم (قرّب بإصبعين على الموبايل، أو عجلة/دبل كليك على الكمبيوتر) ----
let lbPart = null, lbImgs = [], lbIdx = 0, lbScale = 1, lbX = 0, lbY = 0;
const ZMAX = 8;
const lbImg = () => $("lbImg");
const lbApply = () => { const i = lbImg(); i.style.transform = "translate3d(" + lbX + "px," + lbY + "px,0) scale(" + lbScale + ")"; i.style.cursor = lbScale > 1 ? "grab" : "zoom-in"; };
const lbClamp = () => {
  const r = $("lbStage").getBoundingClientRect(), i = lbImg();
  const mx = Math.max(0, (i.clientWidth * lbScale - r.width) / 2), my = Math.max(0, (i.clientHeight * lbScale - r.height) / 2);
  lbX = Math.min(mx, Math.max(-mx, lbX)); lbY = Math.min(my, Math.max(-my, lbY));
};
function lbZoomTo(s, cx, cy) {
  s = Math.min(ZMAX, Math.max(1, s));
  const r = $("lbStage").getBoundingClientRect(), px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2), k = s / lbScale;
  lbX = px - (px - lbX) * k; lbY = py - (py - lbY) * k; lbScale = s;
  if (s === 1) { lbX = 0; lbY = 0; }
  lbClamp(); lbApply();
}
function lbShow() {
  lbImg().src = lbImgs[lbIdx] || "";
  lbScale = 1; lbX = 0; lbY = 0; lbApply();
  $("lbCount").textContent = lbImgs.length > 1 ? "صورة " + arN(lbIdx + 1) + " من " + arN(lbImgs.length) : "";
  $("lbPrev").hidden = $("lbNext").hidden = lbImgs.length < 2;
  [...$("lbThumbs").children].forEach((b, i) => b.classList.toggle("on", i === lbIdx));
}
function lbThumbs() { $("lbThumbs").replaceChildren(...lbImgs.map((s, i) => el("img", { className: "lbTh" + (i === lbIdx ? " on" : ""), src: s, alt: "", onclick: () => { lbIdx = i; lbShow(); } }))); }
function lbNav(d) { if (lbImgs.length < 2) return; lbIdx = (lbIdx + d + lbImgs.length) % lbImgs.length; lbShow(); }
// زرار الرجوع في الموبايل: فتح المعرض بيضيف history state، والرجوع بيقفل المعرض ويرجّع نفس مكان الصفحة
let lbScrollY = 0, lbHist = false;
function lbHide() { $("lb").hidden = true; document.body.classList.remove("lbnoscroll"); lbPart = null; lbImgs = []; }
function closeGallery() {
  if ($("lb").hidden) return;
  lbHide();
  if (lbHist) { lbHist = false; history.back(); }
}
function lbPopClose() {
  if ($("lb").hidden) return;
  lbHist = false;
  lbHide();
  const y = lbScrollY;
  requestAnimationFrame(() => window.scrollTo(0, y));
}
window.addEventListener("popstate", lbPopClose);
async function openGallery(p) {
  if (!lbHist) { lbScrollY = window.scrollY; lbHist = true; history.pushState({ lb: 1 }, ""); }
  lbPart = p; lbImgs = p.thumb ? [p.thumb] : [];
  $("lbName").textContent = p.name;
  $("lbNew").hidden = !isNewPart(p);
  $("lbThumbs").replaceChildren();
  $("lbSplit").hidden = !(isOwner && !p.nimg);
  $("lb").hidden = false; document.body.classList.add("lbnoscroll");
  lbShow();
  preloadPart(p).then(() => { if (lbPart === p) lbThumbs(); }).catch(() => {});
  let list = [];
  try { list = await loadPartImgs(p); } catch (e) { flash("تعذر تحميل الصور: " + e.message); }
  if (lbPart !== p) return;
  if (list.length) { lbImgs = list; lbIdx = 0; lbShow(); lbThumbs(); }
}
// ---- فصل الصورة المدموجة القديمة لأربع صور منفصلة (للمالك) ----
async function splitLegacy(p) {
  const s = await getDoc(doc(db, "partimg", p.id));
  const src = s.exists() ? s.data().img || "" : "";
  if (!src) throw new Error("مفيش صورة كاملة للقطعة دي");
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("الصورة مش بتتقرا")); i.src = src; });
  const W = im.width, H = im.height, cw = W / 2, ch = H / 2;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(im, 0, 0);
  let three = false;
  try {
    const band = g.getImageData(Math.max(0, Math.round(cw) - 3), Math.round(ch) + 10, 6, Math.max(1, Math.round(ch) - 20)).data;
    let non = 0; const tot = band.length / 4;
    for (let i = 0; i < band.length; i += 4) if (band[i] < 245 || band[i + 1] < 245 || band[i + 2] < 245) non++;
    three = non / tot > 0.02;
  } catch (e) {}
  const cells = three ? [[0, 0, cw, ch], [cw, 0, cw, ch], [cw / 2, ch, cw, ch]] : [[0, 0, cw, ch], [cw, 0, cw, ch], [0, ch, cw, ch], [cw, ch, cw, ch]];
  const outs = cells.map(([x, y, w, h]) => {
    const cc = document.createElement("canvas"); cc.width = Math.round(w); cc.height = Math.round(h);
    const gg = cc.getContext("2d"); gg.fillStyle = "#fff"; gg.fillRect(0, 0, cc.width, cc.height); gg.drawImage(c, x, y, w, h, 0, 0, cc.width, cc.height);
    let d = cc.toDataURL("image/jpeg", 0.88);
    for (const q of [0.72, 0.6]) { if (d.length < 900000) break; d = cc.toDataURL("image/jpeg", q); }
    return d;
  });
  const orig = await getDoc(doc(db, "partimg", p.id + "__orig"));
  if (!orig.exists()) await setDoc(doc(db, "partimg", p.id + "__orig"), { img: src });
  for (let i = 0; i < outs.length; i++) await setDoc(doc(db, "partimg", imgDocId(p.id, i + 1)), { img: outs[i] });
  const thumb = await makeThumb(outs[0]);
  await updateDoc(doc(db, "parts", p.id), { nimg: outs.length, thumb });
  return outs.length;
}
const makeThumb = src => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => {
    const k = Math.min(1, 360 / Math.max(i.width, i.height));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
    for (const q of [0.72, 0.6, 0.5]) { const d = c.toDataURL("image/jpeg", q); if (d.length < 60000) return res(d); }
    res(c.toDataURL("image/jpeg", 0.4));
  };
  i.onerror = () => rej(new Error("تعذر تجهيز النسخة الصغيرة"));
  i.src = src;
});

// ---- تفاصيل الكارت: سطرين وبعدهم «المزيد» يفتح الباقي ----
function detailLines(p) {
  return [
    (p.code ? p.code + " · " : "") + p.cat + (p.dept ? " · " + p.dept : ""),
    ...(p.model ? ["موديل: " + p.model] : []),
    ...((p.locs && p.locs.length) ? ["المكان: " + p.locs.join("، ")] : []),
    ...(p.loc ? ["تفاصيل المكان: " + p.loc] : []),
    ...(p.dims ? ["المقاس: " + p.dims] : []),
    ...(p.notes ? [p.notes] : [])
  ].filter(Boolean);
}
function detailsBlock(p) {
  const open = openCards.has(p.id);
  const d = el("div", { className: "details" + (open ? " open" : ""), textContent: detailLines(p).join("\n") });
  d.dataset.pid = p.id;
  const b = el("button", { className: "more", type: "button", textContent: open ? "أقل" : "المزيد", hidden: !open });
  b.setAttribute("aria-expanded", open ? "true" : "false");
  b.onclick = ev => {
    ev.stopPropagation();
    const nowOpen = !d.classList.contains("open");
    d.classList.toggle("open", nowOpen);
    if (nowOpen) openCards.add(p.id); else openCards.delete(p.id);
    b.textContent = nowOpen ? "أقل" : "المزيد";
    b.setAttribute("aria-expanded", nowOpen ? "true" : "false");
  };
  return el("div", { className: "detailwrap" }, d, b);
}
// الزرار «المزيد» يظهر بس لو التفاصيل فعلاً أطول من سطرين
function measureDetails() {
  const grid = $("grid"); if (!grid) return;
  grid.querySelectorAll(".details").forEach(d => {
    const b = d.nextElementSibling;
    if (!b || !b.classList.contains("more")) return;
    if (d.classList.contains("open")) { b.hidden = false; return; }
    b.hidden = d.scrollHeight <= d.clientHeight + 2;
  });
}
let mdt = 0;
window.addEventListener("resize", () => { clearTimeout(mdt); mdt = setTimeout(measureDetails, 150); });

// ---- صلاحية الاستخدام: شريط رفيع على كارت القطعة ----
function expInfo(p) {
  if (!p || !p.exp) return null;
  const now = Date.now(), end = Number(p.exp), start = Number(p.exp0 || (end - 30 * 864e5));
  const total = Math.max(1, end - start), left = end - now;
  const pct = Math.max(0, Math.min(1, left / total));
  let color = "#2e7d32", cls = "";
  if (left <= 0) { color = "#c62828"; cls = "over"; }
  else if (pct < 0.15) { color = "#c62828"; cls = "crit"; }
  else if (pct < 0.4) { color = "#e08a1e"; cls = "soon"; }
  const label = left <= 0 ? "انتهت مدة الاستخدام"
    : left < 864e5 ? ("باقي " + arN(Math.max(1, Math.ceil(left / 36e5))) + " ساعة")
    : ("باقي " + arN(Math.ceil(left / 864e5)) + " يوم");
  return { pct, color, label, cls };
}
const EXP_DAYS = { d1: 1, d3: 3, w1: 7, w2: 14, m1: 30, m3: 90, m6: 180, y1: 365 };

function render() {
  fillDepts(); fillLocs(); deptF = $("deptFilter").value;
  const cats = [...new Set(parts.map(p => p.cat))];
  const chips = $("chips"); chips.replaceChildren(...["الكل", ...cats].map(c => el("button", { type: "button", className: "chip" + (c === cat ? " on" : ""), textContent: c, onclick: () => { cat = c; render(); } })));
  $("cats").replaceChildren(...cats.map(c => el("option", { value: c })));
  const qWords = normAr($("q").value).split(" ").filter(Boolean);
  const shown = parts.filter(p => (cat === "الكل" || p.cat === cat) && (!deptF || p.dept === deptF) && qWords.every(w => normAr(`${p.name} ${p.code || ""} ${p.cat} ${p.model || ""} ${p.loc || ""} ${(p.locs || []).join(" ")} ${p.notes || ""} ${p.dept || ""} ${p.dims || ""} ${p.qtyu ? "تقريبي مش متأكد" : ""}`).includes(w)));
  $("empty").textContent = window.__ld ? "مفيش نتائج." : "جاري التحميل..."; $("empty").hidden = !!window.__ld && shown.length > 0;
  $("grid").replaceChildren(...shown.map(p => {
    const nImg = Math.max(1, p.nimg || 1); let ci = 0;
    const img = el("img", { src: p.thumb || p.img || "", alt: p.name, loading: "lazy", onclick: () => openGallery(p) });
    const arN = n => String(n).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);
    const cnt = el("span", { className: "imgcount", textContent: "صورة " + arN(1) + " من " + arN(nImg) });
    const step = async d => { ci = (ci + d + nImg) % nImg; cnt.textContent = "صورة " + arN(ci + 1) + " من " + arN(nImg);
      preloadPart(p).catch(() => {});
      try { const v = await getDisplayImg(p.id, ci + 1); if (v) img.src = v; } catch (e) {} };
    const nav = (txt, d, side, lab) => { const b = el("button", { type: "button", textContent: txt,
      style: "position:absolute;top:50%;transform:translateY(-50%);" + side + ":6px;z-index:3;width:32px;height:32px;border:0;border-radius:50%;background:rgba(59,36,36,.55);color:#fff;font-size:18px;line-height:1;cursor:pointer",
      onclick: e => { e.stopPropagation(); step(d); } }); b.setAttribute("aria-label", lab); return b; };
    const isNew = isNewPart(p);
    const ex = expInfo(p);
    const expBox = ex ? el("div", { className: "expwrap" + (ex.cls ? " " + ex.cls : "") },
      el("span", { className: "exptxt", textContent: ex.label }),
      el("div", { className: "expbar" }, el("div", { className: "expfill", style: "width:" + (ex.pct * 100).toFixed(1) + "%;background:" + ex.color }))) : null;
    const thumbWrap = el("div", { className: "thumbwrap", style: "position:relative" }, img, ...(isNew ? [el("span", { className: "newpill", textContent: "NEW", title: "قطعة جديدة" })] : []), ...(nImg > 1 ? [cnt, nav("‹", 1, "left", "الصورة التالية"), nav("›", -1, "right", "الصورة السابقة")] : []), ...(expBox ? [expBox] : []));
    let swx = null;
    thumbWrap.addEventListener("touchstart", e => { swx = e.touches[0].clientX; }, { passive: true });
    thumbWrap.addEventListener("touchend", e => { if (swx === null) return; const dx = e.changedTouches[0].clientX - swx; swx = null; if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1); }, { passive: true });
    const card = el("div", { className: "card" }, thumbWrap,
      el("div", { className: "name", textContent: p.name }),
      detailsBlock(p),
      el("div", { className: p.qty > 0 ? "" : "out", textContent: p.qty > 0 ? (p.qtyu ? "متاح: حوالي " + p.qty + " (العدد غير مؤكد)" : "متاح: " + p.qty) : "خلصت" }),
      el("div", { className: "row" },
        el("button", { className: "btn", type: "button", disabled: p.qty <= 0, textContent: "اطلب", style: "flex:1", onclick: () => openReq(p) }),
        el("button", { className: "btn sec", type: "button", textContent: "واتساب", title: "مشاركة القطعة على واتساب", onclick: () => sharePart(p) })));
    if (isOwner) card.append(el("div", { className: "row" },
      el("button", { className: "btn sec", type: "button", textContent: "+1", onclick: () => updateDoc(doc(db, "parts", p.id), { qty: p.qty + 1 }) }),
      el("button", { className: "btn sec", type: "button", textContent: "-1", disabled: p.qty <= 0, onclick: () => updateDoc(doc(db, "parts", p.id), { qty: p.qty - 1 }) }),
 ...(isNew ? [el("button", { className: "btn sec newoff", type: "button", textContent: "شيل NEW", onclick: async () => { try { await updateDoc(doc(db, "parts", p.id), { newOff: true, newUntil: deleteField() }); flash("اتشالت شارة NEW من " + p.name + " — لو عايز ترجّعها: تعديل ← علّم على شارة NEW"); } catch (e) { flash("تعذر شيل الشارة: " + e.message); } } })] : []),
      el("button", { className: "btn sec", type: "button", textContent: "تعديل", onclick: () => openEdit(p) }),
 (() => { const s = el("select", { className: "inp", title: "نقل لقسم آخر" }, el("option", { value: "", textContent: "نقل إلى…" }), ...DEPTS.filter(d => d !== p.dept).map(d => el("option", { value: d, textContent: d }))); s.onchange = async () => { if (!s.value) return; const to = s.value; if (confirm("نقل " + p.name + " إلى " + to + "؟")) { try { await updateDoc(doc(db, "parts", p.id), { dept: to }); flash("تم نقل القطعة إلى " + to); } catch (e) { flash("تعذر النقل: " + e.message); } } s.value = ""; }; return s; })(),
 el("button", { className: "btn sec", type: "button", textContent: "حذف", onclick: () => deletePart(p) })));
    return card;
  }));
  requestAnimationFrame(measureDetails);
}
$("q").oninput = render;
function renderLow() {
 const low = parts.filter(p => p.qty <= 0).sort((x, y) => x.qty - y.qty);
 $("lowList").replaceChildren(...(low.length ? low.map(p => el("div", { className: "req" }, el("div", { className: "name", textContent: p.name }), el("div", { className: p.qty > 0 ? "low" : "out", textContent: p.qty > 0 ? "باقي " + p.qty : "خلصت" }))) : [el("p", { className: "hint", textContent: "مفيش قطع خلصت." })]));
}
// ---- edit part ----
function openEdit(p) {
 editPart = p; $("eerr").textContent = "";
 $("ename").value = p.name; $("ecode").value = p.code || ""; $("ecat").value = p.cat; $("edept").value = p.dept || ""; $("emodel").value = p.model || ""; $("eloc").value = p.loc || ""; $("edims").value = p.dims || ""; $("enotes").value = p.notes || ""; $("eqty").value = p.qty; $("equ").checked = !!p.qtyu;
 $("enew").checked = isNewPart(p);
 if ($("eexp")) {
   $("eexp").value = "keep";
   const ex = expInfo(p);
   $("eexpHint").textContent = ex ? ("الصلاحية الحالية: " + ex.label + " — اختر مدة جديدة لو عايز تغيّرها.") : "مفيش صلاحية محددة. اختر مدة لو عايز تحددها.";
 }
 $("enewHint").textContent = isNewPart(p) ? ("الشارة ظاهرة دلوقتي، وهتتشال لوحدها بعد " + newDaysLeft(p) + " يوم. شيل العلامة عشان تشيلها فورًا.") : "الشارة مش ظاهرة. علّم عليها لو عايز ترجّعها ١٤ يوم من دلوقتي.";
 renderLocBoxes("elocs", p.locs || []);
 $("editModal").hidden = false;
}
$("ecancel").onclick = () => $("editModal").hidden = true;
$("esave").onclick = async () => {
 const name = $("ename").value.trim(), c = $("ecat").value.trim();
 if (!name || !c) { $("eerr").textContent = "الاسم والتصنيف مطلوبين"; return; }
 $("esave").disabled = true;
 try {
 const upd = { name, code: $("ecode").value.trim(), cat: c, dept: $("edept").value, model: $("emodel").value.trim(), loc: $("eloc").value.trim(), dims: $("edims").value.trim(), notes: $("enotes").value.trim(), locs: checkedLocs("elocs"), qty: (n => $("equ").checked && !n ? 1 : n)(Math.max(0, parseInt($("eqty").value) || 0)), qtyu: $("equ").checked };
 const ev = $("eexp") ? $("eexp").value : "keep";
 if (ev === "clear") { upd.exp = deleteField(); upd.exp0 = deleteField(); }
 else if (ev && ev !== "keep" && EXP_DAYS[ev]) { upd.exp0 = Date.now(); upd.exp = Date.now() + EXP_DAYS[ev] * 864e5; }
 const wantNew = $("enew").checked, curNew = isNewPart(editPart);
 if (wantNew !== curNew) {
   if (wantNew) { upd.newOff = false; upd.newUntil = new Date(Date.now() + NEW_MS); }
   else { upd.newOff = true; upd.newUntil = deleteField(); }
 }
 await updateDoc(doc(db, "parts", editPart.id), upd);
 $("editModal").hidden = true; flash("تم حفظ التعديل.");
 } catch (e) { $("eerr").textContent = "تعذر الحفظ: " + e.message; }
 $("esave").disabled = false;
};
// ---- نافذة إعدادات المخزن ----
// ---- تابات إدارة المخزن: «الصفحة الرئيسية» + «القطع والطلبات» + «الإعدادات» ----
const TABS = ["tabBtnHome", "tabBtnMain", "tabBtnSet"];
const TAB_KEY = "pc.tab";
let activeTab = (() => { try { const t = localStorage.getItem(TAB_KEY); return TABS.includes(t) ? t : "tabBtnMain"; } catch { return "tabBtnMain"; } })();
// home = الكتالوج زي ما الزوار شايفينه، main/set = لوحة الإدارة لوحدها
function showTab(which, keepScroll) {
  if (!TABS.includes(which)) which = "tabBtnMain";
  activeTab = which;
  try { localStorage.setItem(TAB_KEY, which); } catch {}
  TABS.forEach(id => { const b = $(id); if (b) b.classList.toggle("on", id === which); });
  $("tabMain").hidden = which !== "tabBtnMain";
  $("tabSet").hidden = which !== "tabBtnSet";
  const home = which === "tabBtnHome";
  $("owner").hidden = !isOwner || home;
  setAdminMode(isOwner && !home);
  if (which === "tabBtnSet") loadVisits();
  if (!keepScroll) window.scrollTo({ top: 0, behavior: "auto" });
}
TABS.forEach(id => { const b = $(id); if (b) b.onclick = () => showTab(id); });

// ---- export (CSV opens in Excel) ----
let reqs = [];
function download(name, rows) {
 const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
 const blob = new Blob(["\ufeff" + rows.map(r => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
 const a = el("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
}
const stamp = () => new Date().toISOString().slice(0, 10);
$("expParts").onclick = () => download(`parts-${stamp()}.csv`, [["الاسم", "رقم القطعة", "التصنيف", "القسم", "الموديل", "المكان", "المقاس", "ملاحظات", "الكمية", "العدد مؤكد؟"], ...parts.map(p => [p.name, p.code, p.cat, p.dept, p.model, p.loc, p.dims, p.notes, p.qtyu ? p.qty + " (تقريبي)" : p.qty, p.qtyu ? "لا" : "نعم"])]);
$("expReqs").onclick = () => download(`requests-${stamp()}.csv`, [["القطعة", "اسم الطالب", "قسم الطالب", "رقم/إيميل", "الوقت", "الحالة", "تم التسليم"], ...reqs.map(r => [r.partName, r.name, r.dept, r.phone, r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString("ar-EG") : "", ({ pending: "في الانتظار", rejected: "مرفوض" })[r.status] || "تمت الموافقة", r.done ? "نعم" : "لا"])]);

// ---- نسخة احتياطية كاملة (JSON فيه الصور) + تحويل القطع القديمة للنظام السريع ----
$("backup").onclick = async () => {
  $("backup").disabled = true;
  try {
    const snap = await getDocs(collection(db, "partimg")), imgMap = {};
    snap.forEach(d => { const parts_ = d.id.split("__"), suf = parts_[1]; if (suf === "orig") return; (imgMap[parts_[0]] = imgMap[parts_[0]] || [])[Number(suf || 1) - 1] = d.data().img; });
    const iso = t => t && t.toDate ? t.toDate().toISOString() : null;
    const data = { exportedAt: new Date().toISOString(), parts: parts.map(p => ({ ...p, createdAt: iso(p.createdAt), img: p.img || (imgMap[p.id] || [])[0] || null, imgs: (imgMap[p.id] || []).filter(Boolean) })), requests: reqs.map(r => ({ ...r, createdAt: iso(r.createdAt), decidedAt: iso(r.decidedAt) })) };
    const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" })), download: `backup-${stamp()}.json` });
    document.body.append(a); a.click(); a.remove();
    flash("اتنزّلت النسخة الاحتياطية (" + data.parts.length + " قطعة).");
  } catch (e) { flash("تعذر النسخ الاحتياطي: " + e.message); }
  $("backup").disabled = false;
};
$("migrate").onclick = async () => {
  const st = $("migStatus"), todo = parts.filter(p => p.img || !p.thumb);
  if (!todo.length) { st.textContent = "كل القطع على النظام السريع بالفعل."; return; }
  $("migrate").disabled = true;
  let ok = 0, fail = 0;
  for (const p of todo) {
    st.textContent = "جاري تحويل " + (ok + fail + 1) + " من " + todo.length + ": " + p.name;
    try {
      let src = p.img;
      if (!src) { const s = await getDoc(doc(db, "partimg", p.id)); src = s.exists() ? s.data().img : ""; }
      if (!src) throw new Error("مفيش صورة");
      const thumb = p.thumb || await makeThumb(src);
      await setDoc(doc(db, "partimg", p.id), { img: src });
      await updateDoc(doc(db, "parts", p.id), { thumb, img: deleteField() });
      ok++;
    } catch (e) { fail++; console.error("migrate failed", p.id, e); }
  }
  st.textContent = "تم تحويل " + ok + " قطعة" + (fail ? "، وفشل " + fail + " (التفاصيل في الـconsole)" : "") + ".";
  $("migrate").disabled = false;
};

// ---- حذف قطعة مع كل صورها ----
function deletePart(p) {
  if (!confirm("حذف " + p.name + "؟")) return;
  const n = Math.max(1, p.nimg || 1), ids = [p.id + "__orig", ...Array.from({ length: n }, (_, k) => imgDocId(p.id, k + 1))];
  deleteDoc(doc(db, "parts", p.id)).catch(() => {});
  ids.forEach(id => deleteDoc(doc(db, "partimg", id)).catch(() => {}));
}

// ---- ربط أزرار المعرض ----
$("lbClose").onclick = closeGallery;
$("lbPrev").onclick = () => lbNav(-1);
$("lbNext").onclick = () => lbNav(1);
$("lbZoomIn").onclick = () => { const r = $("lbStage").getBoundingClientRect(); lbZoomTo(lbScale * 1.7, r.left + r.width / 2, r.top + r.height / 2); if (lbScale > 1.5 && lbPart) getPartImg(lbPart.id, lbIdx + 1).then(f => { if (f && lbImgs[lbIdx] !== f) { lbImgs[lbIdx] = f; lbShow(); } }).catch(() => {}); };
$("lbZoomOut").onclick = () => { const r = $("lbStage").getBoundingClientRect(); lbZoomTo(lbScale / 1.7, r.left + r.width / 2, r.top + r.height / 2); };
$("lbReset").onclick = () => { lbScale = 1; lbX = 0; lbY = 0; lbApply(); };
document.addEventListener("keydown", e => {
  if ($("lb").hidden) return;
  if (e.key === "Escape") closeGallery();
  else if (e.key === "ArrowLeft") lbNav(1);
  else if (e.key === "ArrowRight") lbNav(-1);
});
const lbStageEl = $("lbStage"), lbPts = new Map();
let lbPinch = null, lbDrag = null, lbMoved = 0;
lbStageEl.addEventListener("pointerdown", e => {
  try { lbStageEl.setPointerCapture(e.pointerId); } catch (err) {}
  lbPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lbPts.size === 2) { const [a, b] = [...lbPts.values()]; lbPinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: lbScale, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; lbDrag = null; lbMoved = 99; }
  else if (lbPts.size === 1) { lbDrag = { x: e.clientX, y: e.clientY, sx: lbX, sy: lbY, s: lbScale }; lbMoved = 0; }
});
lbStageEl.addEventListener("pointermove", e => {
  if (!lbPts.has(e.pointerId)) return;
  lbPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lbPts.size >= 2 && lbPinch) {
    const [a, b] = [...lbPts.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    lbZoomTo(lbPinch.s * d / lbPinch.d, mx, my);
    lbX += mx - lbPinch.mx; lbY += my - lbPinch.my; lbPinch.mx = mx; lbPinch.my = my; lbClamp(); lbApply();
  } else if (lbDrag) {
    const dx = e.clientX - lbDrag.x, dy = e.clientY - lbDrag.y;
    lbMoved = Math.max(lbMoved, Math.hypot(dx, dy));
    if (lbDrag.s > 1) { lbX = lbDrag.sx + dx; lbY = lbDrag.sy + dy; lbClamp(); lbApply(); }
  }
});
const lbEnd = e => {
  lbPts.delete(e.pointerId);
  if (lbPts.size < 2) lbPinch = null;
  if (lbPts.size === 0) {
    if (lbDrag && lbDrag.s === 1 && lbMoved > 45) { const dx = e.clientX - lbDrag.x, dy = e.clientY - lbDrag.y; if (Math.abs(dx) > Math.abs(dy)) lbNav(dx < 0 ? 1 : -1); }
    lbDrag = null;
  }
};
lbStageEl.addEventListener("pointerup", lbEnd);
lbStageEl.addEventListener("pointercancel", lbEnd);
lbStageEl.addEventListener("wheel", e => { e.preventDefault(); lbZoomTo(lbScale * Math.exp(-e.deltaY * 0.0018), e.clientX, e.clientY); }, { passive: false });
lbStageEl.addEventListener("dblclick", e => {
  e.preventDefault();
  if (lbScale > 1.05) { lbScale = 1; lbX = 0; lbY = 0; lbApply(); } else lbZoomTo(2.6, e.clientX, e.clientY);
});
$("lbSplit").onclick = async () => {
  const p = lbPart; if (!p) return;
  if (!confirm("هفصل الصورة المدموجة لصور منفصلة؟ (الصورة الأصلية بتتحفظ ومش بتتمسح)")) return;
  const b = $("lbSplit"); b.disabled = true; b.textContent = "جاري الفصل…";
  try { const n = await splitLegacy(p); flash("اتفصلت لـ " + n + " صور منفصلة."); await openGallery({ ...p, nimg: n }); }
  catch (e) { flash("تعذر الفصل: " + e.message); }
  b.disabled = false; b.textContent = "افصل الصور";
};
$("splitAll").onclick = async () => {
  const todo = parts.filter(p => !p.nimg);
  if (!todo.length) { flash("كل القطع صورها منفصلة بالفعل."); return; }
  if (!confirm("هفصل صور " + todo.length + " قطعة قديمة لصور منفصلة. العملية ممكن تاخد دقيقة. نكمل؟")) return;
  const b = $("splitAll"), st = $("migStatus"); b.disabled = true;
  let ok = 0, fail = 0;
  for (const p of todo) {
    st.textContent = "فصل صور " + (ok + fail + 1) + " من " + todo.length + ": " + p.name;
    try { await splitLegacy(p); ok++; } catch (e) { fail++; console.error("split failed", p.id, e); }
  }
  st.textContent = "تم فصل " + ok + " قطعة" + (fail ? "، وفشل " + fail + " (التفاصيل في الـconsole)" : "") + ".";
  b.disabled = false;
};

// ---- مشاركة قطعة على واتساب بلينك مباشر ----
const partLink = p => location.origin + location.pathname + "?part=" + encodeURIComponent(p.id);
function sharePart(p) {
  const txt = "قطعة من مخزن قنديل: " + p.name + (p.code ? " (" + p.code + ")" : "")
    + "\nالكمية: " + (p.qty > 0 ? p.qty : "خلصت")
    + ((p.locs && p.locs.length) ? "\nالمكان: " + p.locs.join("، ") : "")
    + (p.dims ? "\nالمقاس: " + p.dims : "")
    + "\n" + partLink(p);
  window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank");
}
// لينك مباشر: ?part=ID يفتح صور القطعة على طول أول ما البيانات توصل
let deepPart = new URLSearchParams(location.search).get("part");
function openDeepPart() {
  if (!deepPart) return;
  const p = parts.find(x => x.id === deepPart);
  if (p) { deepPart = null; openGallery(p); }
}

// ---- request a part ----
function openReq(p) { reqPart = p; $("rtitle").textContent = "طلب: " + p.name; $("rname").value = localStorage.getItem("rname") || ""; $("rphone").value = localStorage.getItem("rphone") || ""; $("rdept").value = localStorage.getItem("rdept") || ""; $("rerr").textContent = ""; $("reqModal").hidden = false; }
$("rcancel").onclick = () => $("reqModal").hidden = true;
$("rsend").onclick = async () => {
  const name = $("rname").value.trim(), phone = $("rphone").value.trim();
  if (!name) { $("rerr").textContent = "اكتب اسمك"; return; }
  $("rsend").disabled = true;
  try {
    const cur = parts.find(x => x.id === reqPart.id);
    if (!cur || cur.qty <= 0) throw new Error("القطعة خلصت");
    const ref = await addDoc(collection(db, "requests"), { partId: reqPart.id, partName: cur.name, name, phone, dept: $("rdept").value, qty: 1, status: "pending", createdAt: serverTimestamp(), done: false });
    rememberMyReq(ref.id);
    localStorage.setItem("rname", name); localStorage.setItem("rphone", phone); localStorage.setItem("rdept", $("rdept").value);
    $("reqModal").hidden = true; flash("تم ارسال الطلب");
  } catch (e) { $("rerr").textContent = e.message; }
  $("rsend").disabled = false;
};

// ---- موافقة / رفض الطلبات: الكمية بتنقص بعد الموافقة بس ----
const badge = el("span", { id: "reqBadge", className: "badge", hidden: true, title: "طلبات في انتظار موافقتك", role: "button", tabIndex: 0, "aria-label": "افتح الطلبات في إدارة المخزن" });
$("ownerBtn").after(badge);
function highlightPendingRequests() {
  const pending = [...$("reqs").querySelectorAll(".req.pending")];
  pending.forEach(row => {
    row.style.outline = "3px solid #df4a3f";
    row.style.outlineOffset = "2px";
    setTimeout(() => { row.style.outline = ""; row.style.outlineOffset = ""; }, 5000);
  });
  // سكرول فوري (مش smooth) ويتكرر بعد ما الصور والعناصر تحمّل وتحرّك الصفحة
  const go = () => { const t = $("reqs").querySelector(".req.pending") || $("reqs"); t.scrollIntoView({ behavior: "auto", block: "center" }); };
  go(); [300, 800, 1600].forEach(ms => setTimeout(() => { if (location.hash === "#requests") go(); }, ms));
}
function openRequests() {
  if (!isOwner) {
    $("owner").hidden = true;
    $("login").hidden = false;
    $("email").focus({ preventScroll: true });
    return;
  }
  $("login").hidden = true;
  showTab("tabBtnMain", true);
  highlightPendingRequests();
  clearNotifs();
}
function goToRequests() {
  if (location.hash !== "#requests") history.replaceState(null, "", "#requests");
  openRequests();
}
badge.onclick = goToRequests;
badge.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goToRequests(); } };
window.addEventListener("hashchange", () => { if (location.hash === "#requests") openRequests(); });
const baseTitle = document.title;
function setBadge(n) { badge.textContent = n; badge.hidden = !n; document.title = n ? "(" + n + ") " + baseTitle : baseTitle; }
// إشعار المتصفح: بيشتغل والصفحة مفتوحة أو في الخلفية. مش بيوصل لو المتصفح اتقفل خالص.
let reqSeen = false, swReg = null, ac = null;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then(r => swReg = r).catch(() => {});
const beep = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator(), g = ac.createGain(); o.connect(g); g.connect(ac.destination); o.frequency.value = 880; g.gain.value = 0.2; o.start(); o.stop(ac.currentTime + 0.35); } catch (e) {} };
async function notify(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const opt = { body, vibrate: [200, 100, 200, 100, 300], tag: "newreq", renotify: true };
  try { if (swReg) { await swReg.showNotification(title, opt); return; } } catch (e) {}
  try { const n = new Notification(title, opt); n.onclick = () => { try { n.close(); } catch (e) {} try { window.focus(); } catch (e) {} goToRequests(); }; } catch (e) {}
}
// يقفل أي إشعار ظاهر (لما تفتح الطلبات أو ترجع للصفحة)
async function clearNotifs() { try { const r = swReg || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration()); if (r) (await r.getNotifications()).forEach(n => n.close()); } catch (e) {} }
document.addEventListener("visibilitychange", () => { if (!document.hidden && isOwner) clearNotifs(); });
window.addEventListener("focus", () => { if (isOwner) clearNotifs(); });
const notifBtn = el("button", { className: "btn sec wide", type: "button" });
const updNotif = () => { const p = "Notification" in window ? Notification.permission : "none"; notifBtn.textContent = p === "granted" ? "إشعارات المتصفح شغالة ✓" : p === "denied" ? "الإشعارات مقفولة من إعدادات المتصفح" : p === "none" ? "المتصفح مش بيدعم الإشعارات" : "فعّل إشعارات المتصفح"; };
notifBtn.onclick = async () => { beep(); if (!("Notification" in window)) return; try { await Notification.requestPermission(); } catch (e) {} updNotif(); notify("تم تفعيل الإشعارات", "هيوصلك إشعار لما حد يطلب قطعة."); };
updNotif(); $("reqs").before(notifBtn);
async function approveReq(ref) {
  let approx = false;
  try {
    await runTransaction(db, async tx => {
      const rs = await tx.get(ref);
      if (!rs.exists()) throw new Error("الطلب اتحذف");
      const r = rs.data();
      if ((r.status || "approved") !== "pending") throw new Error("الطلب ده اتعالج قبل كده");
      const pref = doc(db, "parts", r.partId), ps = await tx.get(pref);
      if (!ps.exists()) throw new Error("القطعة اتحذفت");
      const p = ps.data(), need = r.qty || 1;
      if (p.qty < need && !p.qtyu) throw new Error("الكمية المتاحة (" + p.qty + ") أقل من المطلوب (" + need + "). ارفض الطلب أو عدّل الكمية الأول.");
      approx = !!p.qtyu;
      tx.update(pref, { qty: Math.max(0, p.qty - need) });
      tx.update(ref, { status: "approved", decidedAt: serverTimestamp() });
    });
    flash(approx ? "تمت الموافقة ونقصت الكمية. العدد كان تقريبي، راجع الكمية الفعلية." : "تمت الموافقة ونقصت الكمية.");
  } catch (e) { flash("تعذرت الموافقة: " + e.message); }
}
async function rejectReq(ref) {
  try {
    await runTransaction(db, async tx => {
      const rs = await tx.get(ref);
      if (!rs.exists()) throw new Error("الطلب اتحذف");
      if ((rs.data().status || "approved") !== "pending") throw new Error("الطلب ده اتعالج قبل كده");
      tx.update(ref, { status: "rejected", decidedAt: serverTimestamp() });
    });
    flash("تم رفض الطلب. الكمية زي ما هي.");
  } catch (e) { flash("تعذر الرفض: " + e.message); }
}

// ---- ارتفاع الهيد الثابت (سطرين) عشان القفلة على المحتوى تسيب مساحته ----
const setHdrH = () => { const hd = document.querySelector("header"); if (hd) document.documentElement.style.setProperty("--hdr", hd.offsetHeight + "px"); };
setHdrH(); addEventListener("resize", setHdrH); addEventListener("load", setHdrH);

// ---- وضع الإدارة: الكتالوج يتخفي ولوحة الإدارة تبدأ من أول الصفحة ----
const setAdminMode = on => {
  [document.querySelector(".intro"), $("cfgWarn"), $("q"), $("deptFilter"), $("chips"), $("myReqs"), $("grid"), $("empty")]
    .filter(Boolean).forEach(e => { e.style.display = on ? "none" : ""; });
};

// ---- owner login ----
$("ownerBtn").onclick = () => { if (isOwner) showTab("tabBtnMain"); else { $("login").hidden = false; $("email").focus(); } };
$("cancelLogin").onclick = () => $("login").hidden = true;
$("doLogin").onclick = async () => { $("loginErr").textContent = ""; try { await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value); $("pass").value = ""; } catch { $("loginErr").textContent = "الإيميل أو الباسورد غلط"; } };
$("logout").onclick = () => signOut(auth);
onAuthStateChanged(auth, u => {
  isOwner = !!u; $("login").hidden = true; $("ownerBtn").textContent = "إدارة المخزن"; $("tabsBar").hidden = !u; $("logout").hidden = !u;
  if (u) showTab(activeTab, true); else { $("owner").hidden = true; setAdminMode(false); }
  setHdrH(); if (u) window.scrollTo({ top: 0, behavior: "auto" });
  if (unsubReq) { unsubReq(); unsubReq = null; }
  setBadge(0); reqSeen = false;
  if (u && location.hash === "#requests") openRequests();
  else if (!u && location.hash === "#requests") { $("login").hidden = false; $("email").focus({ preventScroll: true }); }
  if (u) unsubReq = onSnapshot(query(collection(db, "requests"), orderBy("createdAt", "desc")), s => {
    const docs = s.docs, st = d => d.data().status || "approved"; // الطلبات القديمة (قبل نظام الموافقة) اتخصمت فعلًا
    reqs = docs.map(d => d.data());
    const ordered = [...docs.filter(d => st(d) === "pending"), ...docs.filter(d => st(d) !== "pending")];
    if (!reqSeen) reqSeen = true; else s.docChanges().forEach(c => { const r = c.doc.data(); if (c.type === "added" && r.status === "pending") { notify("طلب جديد: " + r.partName, r.name + (r.dept ? " (" + r.dept + ")" : "") + " طلب القطعة دي. افتح إدارة المخزن للموافقة."); beep(); } });
    setBadge(docs.filter(d => st(d) === "pending").length);
    $("reqs").replaceChildren(...(s.empty ? [el("p", { className: "hint", textContent: "مفيش طلبات." })] : ordered.map(d => {
      const r = d.data(), t = r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString("ar-EG") : "", sx = st(d);
      const label = sx === "pending" ? "في انتظار موافقتك" : sx === "rejected" ? "مرفوض" : "تمت الموافقة";
      return el("div", { className: "req" + (r.done ? " done" : "") + (sx === "pending" ? " pending" : "") },
        el("div", {}, el("div", { className: "name", textContent: `${r.partName} ← ${r.name}` }), el("div", { className: "meta", textContent: `${r.dept ? r.dept + " · " : ""}${r.phone || "بدون رقم"} · ${t}` }), el("div", { className: "meta st-" + sx, textContent: label })),
        el("div", { className: "row" },
          ...(sx === "pending" ? [
            el("button", { className: "btn", type: "button", textContent: "موافقة", onclick: e => { e.target.disabled = true; approveReq(d.ref).finally(() => e.target.disabled = false); } }),
            el("button", { className: "btn sec", type: "button", textContent: "رفض", onclick: () => rejectReq(d.ref) })
          ] : sx === "approved" ? [el("button", { className: "btn sec", type: "button", textContent: r.done ? "رجّع" : "تم التسليم", onclick: () => updateDoc(d.ref, { done: !r.done }) })] : []),
          el("button", { className: "btn sec", type: "button", textContent: "حذف", onclick: () => { if (confirm("حذف الطلب؟")) deleteDoc(d.ref); } })));
    })));
    if (location.hash === "#requests") highlightPendingRequests();
  }, e => flash("تعذر تحميل الطلبات: " + e.message));
  render();
});

// ---- add part: capture up to 4 shots, saved separately ----
let shots = [], dimsEdited = false;
const dimsOf = () => shots.filter(b => b.mm).flatMap(b => Array.isArray(b.mm) ? b.mm.map(d => d.kind + " " + d.txt) : [b.mm.kind + " " + b.mm.mm + " مم"]).join("، ");
const drawShots = () => {
  $("shots").replaceChildren(...[0, 1, 2, 3].map(i => el("div", { className: "shot" }, shots[i] ? el("img", { src: URL.createObjectURL(shots[i]), alt: "لقطة " + (i + 1) }) : "لقطة " + (i + 1) + (i > 2 ? " (اختياري)" : ""))));
  $("shoot").disabled = $("gallery").disabled = shots.length >= 4; if (!dimsEdited) $("fdims").value = dimsOf(); checkSave(); persistShots();
};
$("fdims").oninput = () => dimsEdited = true;
// ننسخ بايتات الصورة فورًا قبل ما نفرّغ الحقل (على أندرويد تفريغ الحقل بيبوّظ الملف فتظهر الصورة مكسورة)
// وبعدها بنجهّز كل صورة: نحوّلها JPEG بحد أقصى 1600px عشان الدمج والحفظ، ونحوّل HEIC لو الجهاز مش بيقراها
const imgFromBlob = b => new Promise((res, rej) => { const u = URL.createObjectURL(b), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); }; i.src = u; });
const shrink = async b => {
  const im = await imgFromBlob(b), k = Math.min(1, 1600 / Math.max(im.width, im.height));
  const c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  return await new Promise((res, rej) => c.toBlob(x => x ? res(x) : rej(new Error("encode")), "image/jpeg", 0.88));
};
let heicLib = null;
const heicToJpeg = async b => {
  if (!heicLib) { await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"; s.onload = res; s.onerror = () => rej(new Error("تعذر تحميل محول HEIC")); document.head.append(s); }); heicLib = window.heic2any; }
  const out = await heicLib({ blob: b, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
};
const normShot = async f => {
  const buf = await f.arrayBuffer(); if (!buf.byteLength) throw new Error("الملف فاضي");
  const b = new Blob([buf], { type: f.type || "image/jpeg" });
  try { return await shrink(b); } catch (e) {}
  try { return await shrink(await heicToJpeg(b)); } catch (e) { throw new Error(/heic|heif/i.test((f.type || "") + " " + (f.name || "")) ? "صورة HEIC اتعذّر تحويلها" : "صيغة الصورة دي مش مدعومة"); }
};
const addFiles = async e => {
  const inp = e.target, fl = [...inp.files].slice(0, 4 - shots.length);
  const got = [], bad = [];
  for (const f of fl) { try { got.push(await normShot(f)); } catch (err) { bad.push(err.message); } }
  inp.value = "";
  if (bad.length) flash("في " + bad.length + " صورة ما اتقرتش (" + bad[0] + "). جرّب تختارها تاني أو حوّلها JPEG.");
  shots = [...shots, ...got].slice(0, 4); drawShots();
};
$("cam").onchange = addFiles; $("pick").onchange = addFiles;
// ---- الكاميرا = شاشة القياس AR (WebXR): قيس، التقط لقطة بالقياس، كرر لحد ٤ لقطات، وارجع للفورم ----
$("shoot").onclick = () => startAR();
$("plain").onclick = () => $("cam").click();
$("gallery").onclick = () => $("pick").click();
$("clear").onclick = () => { dimsEdited = false; shots = []; drawShots(); };
const loadImg = f => new Promise((res, rej) => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("في لقطة مش بتتقرا، امسح اللقطات وجرّب تاني")); i.src = u; });
// كل صورة بتتحفظ لوحدها من غير دمج: نجهّزها JPEG بحد أقصى 1600px وتفضل تحت حد المستند (1MB)
const encJpeg = (im, maxSide, q) => {
  const k = Math.min(1, maxSide / Math.max(im.width, im.height));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
};
async function fitData(blob) {
  const im = await imgFromBlob(blob);
  for (const [side, q] of [[1600, 0.88], [1400, 0.8], [1200, 0.72], [1000, 0.62], [800, 0.55]]) { const d = encJpeg(im, side, q); if (d.length < 900000) return d; }
  return encJpeg(im, 700, 0.5);
}
const checkSave = () => $("save").disabled = !(shots.length && $("fname").value.trim() && $("fcat").value.trim());
["fname", "fcat"].forEach(i => $(i).oninput = checkSave);
$("save").onclick = async () => {
  $("save").disabled = true; $("saveErr").textContent = "";
  const ref = doc(collection(db, "parts")), written = [];
  const done = () => { shots = []; ["fname", "fcode", "fcat", "fmodel", "floc", "fnotes", "fdims"].forEach(i => $(i).value = ""); dimsEdited = false; $("fdept").value = ""; $("fqty").value = "1"; $("fqtyu").checked = false; drawShots(); flash("تمت إضافة القطعة."); localStorage.removeItem("draft"); localStorage.removeItem("draftu"); };
  try {
    const datas = [];
    for (const b of shots) datas.push(await fitData(b)); // كل صورة لوحدها
    const thumb = await makeThumb(datas[0]);
    for (let i = 0; i < datas.length; i++) { const id = imgDocId(ref.id, i + 1); await setDoc(doc(db, "partimg", id), { img: datas[i] }); written.push(id); }
    await setDoc(ref, { name: $("fname").value.trim(), code: $("fcode").value.trim(), cat: $("fcat").value.trim(), dept: $("fdept").value, model: $("fmodel").value.trim(), loc: $("floc").value.trim(), dims: $("fdims").value.trim(), notes: $("fnotes").value.trim(), locs: checkedLocs("flocs"), qty: (n => $("fqtyu").checked && !n ? 1 : n)(Math.max(0, parseInt($("fqty").value) || 0)), qtyu: $("fqtyu").checked, ...expFields(), thumb, nimg: datas.length, createdAt: serverTimestamp() });
    done();
  } catch (e) {
    for (const id of written) deleteDoc(doc(db, "partimg", id)).catch(() => {});
    if (e && e.code === "already-exists") { done(); return; }
    $("saveErr").textContent = "تعذر الحفظ: " + e.message; checkSave();
  }
};
function expFields() {
  const v = $("fexp") ? $("fexp").value : "";
  const d = EXP_DAYS[v] || 0;
  return d ? { exp0: Date.now(), exp: Date.now() + d * 864e5 } : {};
}
// ---- حفظ مؤقت للصور والبيانات لحد ما تحفظ القطعة (لو المتصفح اتقفل في الخلفية) ----
let idbOk = false;
const idb = () => new Promise((res, rej) => { const r = indexedDB.open("draft", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function persistShots() { if (!idbOk) return; try { const d = await idb(), s = d.transaction("s", "readwrite").objectStore("s"); s.clear(); shots.forEach((b, i) => s.put({ blob: b, mm: b.mm || null }, i)); } catch (e) {} }
async function restoreShots() {
 try { const d = await idb(), all = await new Promise((res, rej) => { const q = d.transaction("s").objectStore("s").getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  shots = all.map(x => { if (x.mm) x.blob.mm = x.mm; return x.blob; }).filter(b => b && b.size > 0).slice(0, 4); } catch (e) {}
 idbOk = true; drawShots();
 if (shots.length) flash("رجّعت الصور اللي كانت متصورة.");
}
const DF = ["fname", "fcode", "fcat", "fdept", "fmodel", "floc", "fnotes", "fdims", "fqty"];
const saveDraft = () => { try { localStorage.setItem("draft", JSON.stringify(DF.map(i => $(i).value))); } catch (e) {} };
$("fqtyu").addEventListener("change", () => { try { localStorage.setItem("draftu", $("fqtyu").checked ? "1" : ""); } catch (e) {} });
if (localStorage.getItem("draftu")) $("fqtyu").checked = true;
DF.forEach(i => { $(i).addEventListener("input", saveDraft); $(i).addEventListener("change", saveDraft); });
try { const d = JSON.parse(localStorage.getItem("draft") || "null"); if (d) DF.forEach((i, k) => { if (d[k]) $(i).value = d[k]; }); } catch (e) {}
if ($("fdims").value) dimsEdited = true;
restoreShots();

// ---- إضافة قسم جديد (المالك) ----
$("addDept").onclick = () => {
 const n = $("newDept").value.trim(); if (!n) return;
 if (DEPTS.includes(n)) { flash("القسم موجود بالفعل."); return; }
 localStorage.setItem("xdepts", JSON.stringify([...extraDepts(), n])); $("newDept").value = ""; fillDepts(); $("fdept").value = n; flash("تمت إضافة القسم: " + n);
};

// ---- إضافة مكان جديد (المالك) ----
$("addLoc").onclick = async () => {
 const n = $("newLoc").value.trim(); if (!n) return;
 if (LOCS.includes(n)) { flash("المكان موجود بالفعل."); return; }
 const list = [...new Set([...BASE_LOCS, ...metaLocs, ...extraLocs(), n])];
 let saved = false;
 try { await setDoc(doc(db, "meta", "locations"), { list }); metaLocs = list; saved = true; } catch (e) {}
 if (!saved) localStorage.setItem("xlocs", JSON.stringify([...extraLocs(), n]));
 $("newLoc").value = ""; fillLocs(); flash("تمت إضافة المكان: " + n);
};


// ---- AR measuring camera ----
const fmtLen = m => { const mm = m * 1000; return mm < 1000 ? mm.toFixed(0) + " مم" : (m * 100).toFixed(1) + " سم"; };
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mul4v = (m, v) => { const o = [0, 0, 0, 0]; for (let r = 0; r < 4; r++) o[r] = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]; return o; };
const project = (proj, view, p, W, H) => { const c = mul4v(proj, mul4v(view, [p[0], p[1], p[2], 1])); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * W, (1 - (c[1] / c[3] * 0.5 + 0.5)) * H]; };
let xrSession = null;
const A = { start: null, end: null, hit: null, list: [], proj: null, view: null, gl: null, glb: null, refSpace: null, src: null, wantShot: false };
const SH = { base: null, meas: [], rot: 0, proj: null, view: null };
const arCv = $("arCv"), actx = arCv.getContext("2d");
const arMsg = t => { $("arMsg").textContent = t; };
const arToast = (t, ms) => { const e = $("arToast"); e.textContent = t; e.style.display = "block"; setTimeout(() => e.style.display = "none", ms || 3500); };
function arRender() {
  const W = arCv.width = innerWidth, H = arCv.height = innerHeight, ctx = actx;
  ctx.clearRect(0, 0, W, H);
  const pr = p => p && A.proj ? project(A.proj, A.view, p, W, H) : null;
  const draw = (a, b, col) => { const pa = pr(a), pb = pr(b); if (!pa || !pb) return;
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
    ctx.fillStyle = "#fff"; [pa, pb].forEach(q => { ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, 7); ctx.fill(); });
    const mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2; ctx.font = "bold 22px sans-serif"; ctx.textAlign = "center";
    const t = fmtLen(dist3(a, b)); ctx.lineWidth = 5; ctx.strokeStyle = "#000"; ctx.strokeText(t, mx, my - 12); ctx.fillStyle = "#ffd24a"; ctx.fillText(t, mx, my - 12); };
  A.list.forEach(m => draw(m[0], m[1], "#17a05a"));
  if (A.start && !A.end && A.hit) draw(A.start, A.hit, "#ffd24a");
  if (A.start && A.end) draw(A.start, A.end, "#ffd24a");
  const rp = pr(A.hit) || [W / 2, H / 2];
  ctx.strokeStyle = A.hit ? "#3df58c" : "#ff6b6b"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(rp[0], rp[1], 18, 0, 7); ctx.moveTo(rp[0] - 26, rp[1]); ctx.lineTo(rp[0] + 26, rp[1]); ctx.moveTo(rp[0], rp[1] - 26); ctx.lineTo(rp[0], rp[1] + 26); ctx.stroke();
}
function arUpdateText() {
  let t = "—";
  if (A.start && A.end) t = fmtLen(dist3(A.start, A.end)); else if (A.start && A.hit) t = fmtLen(dist3(A.start, A.hit));
  $("arLen").textContent = t; $("arCount").textContent = "اللقطات: " + shots.length + " / 4";
  if (!A.hit) arMsg("حرّك الموبايل ببطء على السطح لحد ما النقطة تظهر");
  else if (!A.start) arMsg("حط النقطة على أول الشيء واضغط على الشاشة");
  else if (!A.end) arMsg("حرّك مع الشيء، وعند الآخر اضغط تاني");
  else arMsg('تم. اضغط "قياس جديد" لقياس تاني');
}
function onSelect() {
  if (A.end) return;
  if (!A.hit) { arMsg("مفيش سطح متتبّع، حرّك الكاميرا شوية"); return; }
  if (!A.start) A.start = A.hit.slice(); else { A.end = A.hit.slice(); A.list.push([A.start, A.end]); }
  if (navigator.vibrate) navigator.vibrate(30);
  arUpdateText();
}
async function startAR() {
  if (shots.length >= 4) { flash("وصلت ٤ لقطات. امسح اللقطات لو عايز تعيد."); return; }
  if (!navigator.xr) { flash("المتصفح ده مش بيدعم قياس AR. افتح الصفحة من Chrome، أو استخدم زرار الكاميرا العادية."); return; }
  const root = $("arRoot");
  try {
    root.style.display = "block";
    const s = await navigator.xr.requestSession("immersive-ar", { requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay", "camera-access"], domOverlay: { root } });
    xrSession = s;
    const gl = document.createElement("canvas").getContext("webgl", { xrCompatible: true });
    await gl.makeXRCompatible?.();
    s.updateRenderState({ baseLayer: new XRWebGLLayer(s, gl) });
    A.gl = gl; A.glb = null; try { A.glb = new XRWebGLBinding(s, gl); } catch (e) {}
    A.refSpace = await s.requestReferenceSpace("local");
    const viewer = await s.requestReferenceSpace("viewer");
    A.src = await s.requestHitTestSource({ space: viewer });
    A.start = A.end = A.hit = null; A.list = []; A.wantShot = false; $("arPrev").style.display = "none"; arUpdateText();
    s.addEventListener("select", onSelect);
    s.addEventListener("end", () => { xrSession = null; root.style.display = "none"; $("arPrev").style.display = "none"; A.src = null; drawShots(); });
    const hist = [];
    const loop = (t, frame) => {
      if (!xrSession) return;
      xrSession.requestAnimationFrame(loop);
      gl.bindFramebuffer(gl.FRAMEBUFFER, xrSession.renderState.baseLayer.framebuffer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const vp = frame.getViewerPose(A.refSpace);
      if (vp && vp.views[0]) { A.proj = vp.views[0].projectionMatrix; A.view = vp.views[0].transform.inverse.matrix; if (A.wantShot) { A.wantShot = false; grabShot(gl, vp.views[0]); } }
      const r = A.src && frame.getHitTestResults(A.src);
      if (r && r.length) { const p = r[0].getPose(A.refSpace);
        if (p) { const q = p.transform.position; hist.push([q.x, q.y, q.z]); if (hist.length > 7) hist.shift();
          A.hit = [0, 1, 2].map(i => { const v = hist.map(h => h[i]).sort((a, b) => a - b); return v[v.length >> 1]; }); } }
      else { A.hit = null; hist.length = 0; }
      arUpdateText(); arRender();
    };
    s.requestAnimationFrame(loop);
  } catch (e) {
    root.style.display = "none"; xrSession = null;
    flash("مقدرتش أشغّل قياس AR: " + (e && e.message ? e.message : e) + ". تأكد إنك في Chrome و\"Google Play Services for AR\" متثبت، أو استخدم زرار الكاميرا العادية.");
  }
}
$("arExit").onclick = () => { if (xrSession) xrSession.end(); };
$("arNew").onclick = () => { A.start = A.end = null; arUpdateText(); };
$("arUndo").onclick = () => { if (A.end) { A.list.pop(); A.end = null; } else if (A.start) A.start = null; arUpdateText(); };
["arBar", "arPrev"].forEach(id => $(id).addEventListener("beforexrselect", e => e.preventDefault()));
function grabShot(gl, view) {
  const cam = view.camera;
  SH.meas = A.list.map(m => [m[0].slice(), m[1].slice()]);
  if (A.start && !A.end && A.hit) SH.meas.push([A.start.slice(), A.hit.slice()]);
  SH.proj = Array.from(A.proj); SH.view = Array.from(A.view); SH.base = null;
  if (cam && A.glb) {
    try {
      const tex = A.glb.getCameraImage(cam), w = cam.width, h = cam.height;
      const fb = gl.createFramebuffer(), old = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("fb");
      const px = new Uint8ClampedArray(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, old); gl.deleteFramebuffer(fb);
      const t = document.createElement("canvas"); t.width = w; t.height = h; t.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0);
      const b = document.createElement("canvas"); b.width = w; b.height = h; const g = b.getContext("2d"); g.translate(0, h); g.scale(1, -1); g.drawImage(t, 0, 0);
      SH.base = b; SH.rot = ((w > h) !== (innerWidth > innerHeight)) ? 1 : 0;
    } catch (e) { SH.base = null; }
  }
  showPrev();
}
const kindOf = () => $("arKind").value;
function composeShot() {
  const base = SH.base; let W = base.width, H = base.height;
  const rot = SH.rot % 4, sw = rot % 2 ? H : W, sh = rot % 2 ? W : H, k = Math.min(1, 1600 / Math.max(sw, sh));
  const c = document.createElement("canvas"); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext("2d"); g.save(); g.scale(k, k); g.translate(sw / 2, sh / 2); g.rotate(rot * Math.PI / 2); g.drawImage(base, -W / 2, -H / 2); g.restore();
  const CW = c.width, CH = c.height, fs = Math.max(18, Math.round(CW / 22)), lw = Math.max(3, Math.round(CW / 200));
  SH.meas.forEach(m => {
    const pa = project(SH.proj, SH.view, m[0], CW, CH), pb = project(SH.proj, SH.view, m[1], CW, CH); if (!pa || !pb) return;
    g.strokeStyle = "#ffd24a"; g.lineWidth = lw; g.beginPath(); g.moveTo(pa[0], pa[1]); g.lineTo(pb[0], pb[1]); g.stroke();
    g.fillStyle = "#fff"; [pa, pb].forEach(q => { g.beginPath(); g.arc(q[0], q[1], lw * 2, 0, 7); g.fill(); });
    g.font = "bold " + fs + "px sans-serif"; g.textAlign = "center"; const t = kindOf() + " " + fmtLen(dist3(m[0], m[1]));
    const x = (pa[0] + pb[0]) / 2, y = (pa[1] + pb[1]) / 2 - fs * 0.5; g.lineWidth = fs / 4; g.strokeStyle = "#000"; g.strokeText(t, x, y); g.fillStyle = "#ffd24a"; g.fillText(t, x, y);
  });
  return c;
}
function showPrev() {
  if (!SH.meas.length) { arToast("اعمل قياس الأول (اضغط على أول الشيء وآخره) وبعدين التقط", 3500); return; }
  if (!SH.base) {
    // الموبايل مادّيش صورة الكاميرا من جوه الـAR: نسجل المقاس بس في خانة المقاس، والصورة تتاخد من الكاميرا العادية أو المعرض
    const txt = SH.meas.map(m => kindOf() + " " + fmtLen(dist3(m[0], m[1]))).join("، ");
    $("fdims").value = ($("fdims").value ? $("fdims").value + "، " : "") + txt; dimsEdited = true; saveDraft();
    arToast("الموبايل ما سمحش بأخد الصورة من جوه القياس. اتسجل المقاس: " + txt + ". صوّر الصورة بالكاميرا العادية أو من المعرض.", 7000); return;
  }
  $("arPrevImg").src = composeShot().toDataURL("image/jpeg", 0.85); $("arPrev").style.display = "flex";
}
$("arShot").onclick = () => { if (shots.length >= 4) { arToast("وصلت ٤ لقطات"); return; } if (!A.hit && !A.end && !A.list.length) { arToast("لازم قياس الأول"); return; } A.wantShot = true; };
$("arRot").onclick = () => { SH.rot = (SH.rot + 1) % 4; showPrev(); };
$("arKind").onchange = () => { if (SH.base) showPrev(); };
$("arRetry").onclick = () => { $("arPrev").style.display = "none"; };
$("arUse").onclick = () => {
  const dims = SH.meas.map(m => ({ kind: kindOf(), txt: fmtLen(dist3(m[0], m[1])) }));
  composeShot().toBlob(b => {
    if (!b || shots.length >= 4) return;
    b.mm = dims; shots.push(b); $("arPrev").style.display = "none";
    A.start = A.end = null; A.list = []; drawShots(); arUpdateText();
    if (shots.length >= 4) { arToast("٤ لقطات تمام. برجعك للفورم."); setTimeout(() => { if (xrSession) xrSession.end(); }, 900); }
    else arToast("اتحفظت اللقطة " + shots.length + " من ٤. قيس وصوّر اللقطة اللي بعدها، أو اضغط خروج.", 3000);
  }, "image/jpeg", 0.85);
};

// ---- عداد الزيارات (المالك بس اللي يشوفه) ----
const dayId = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
async function loadVisits() {
  const box = $("visitStats"); if (!box) return;
  try {
    const s = await getDocs(collection(db, "visits")); const m = {};
    s.docs.forEach(d => {
      const data = d.data() || {}; const l = Array.isArray(data.log) ? data.log : [];
      m[d.id] = Math.max(0, (data.n || 0) - l.filter(isOursEntry).length);
    });
    const today = m[dayId()] || 0; let week = 0, all = 0;
    for (const k in m) { all += m[k]; if (Date.now() - new Date(k + "T12:00:00+02:00").getTime() < 7 * 864e5) week += m[k]; }
    box.textContent = "النهارده: " + today + " | آخر 7 أيام: " + week + " | الإجمالي: " + all + " (كل فتحة للموقع في جلسة جديدة بتتحسب مرة، وزياراتك انت وزيارات الاختبار مش بتتحسب)";
    const entries = [];
    s.docs.forEach(d => { const l = d.data().log; if (Array.isArray(l)) l.forEach(e => { if (e && e.t) entries.push(e); }); });
    entries.sort((a, b) => b.t - a.t);
    const logs = entries.slice(0, 60);
    const lg = $("visitLog");
    if (lg) {
      if (!logs.length) { lg.textContent = "مفيش تفاصيل زيارات مسجّلة لسه."; }
      else lg.replaceChildren(...logs.map(e => {
        const t = new Date(e.t);
        const dstr = t.toLocaleDateString("ar-EG", { day: "numeric", month: "long" });
        const hm = String(t.getHours()).padStart(2, "0") + ":" + String(t.getMinutes()).padStart(2, "0");
        const place = [e.city, e.region].filter(Boolean).join("، ");
        const parts = [];
        if (isOursEntry(e)) parts.push(el("b", { textContent: INSTINCT_LABEL, style: "background:#ffe8cc;color:#8a4b00;border:1px solid #f0b878;border-radius:6px;padding:2px 7px;font-size:12px" }));
        parts.push(
          el("b", { textContent: dstr + " — " + hm }),
          el("span", { textContent: devName(e.ua) || e.dev || "" }),
          el("span", { textContent: place || "مكان غير معروف" }),
          el("span", { textContent: e.isp || "" }),
          el("span", { textContent: e.ip || "", style: "color:#8a7a6a" })
        );
        if (place) parts.push(el("a", { href: "https://maps.google.com/?q=" + encodeURIComponent(place), target: "_blank", rel: "noopener", textContent: "الخريطة (تقريبي)", style: "color:#8a4b00;font-weight:700" }));
        return el("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:13px;padding:7px 2px;border-bottom:1px solid #eee2d2" }, ...parts);
      }));
    }
  } catch (e) { box.textContent = "تعذر تحميل الزيارات"; }
}

// ---- اسم الجهاز من الـuser agent ----
function devName(ua) {
  if (!ua) return "";
  let m = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build|\s*\))/);
  if (m && m[1] && !/^[KW]$|^Android$/.test(m[1].trim())) return "أندرويد " + m[1].trim();
  if (/iPhone/.test(ua)) return "آيفون";
  if (/iPad/.test(ua)) return "آيباد";
  if (/Android/.test(ua)) return "أندرويد";
  if (/Windows/.test(ua)) return "ويندوز";
  if (/Macintosh/.test(ua)) return "ماك";
  if (/Linux/.test(ua)) return "لينكس";
  return "";
}

// ---- تسجيل تفاصيل الزيارة (IP + المكان + الشبكة) ----
// علامة على متصفح Instinct نفسه: زياراته تتسجل في السجل باسم واضح ومش بتزيد عدّاد الزيارات.
// العلامة بتتحط مرة واحدة على المتصفح ده بس (بفتح الموقع بـ ?instinct=1)، وبعدها بتفضل محفوظة.
const INSTINCT_FLAG = "instinctVisit";
const INSTINCT_UA = "Instinct-Test";
const INSTINCT_LABEL = "زيارة اختبار — Instinct";
// زيارات Instinct بتتسجل في السجل بعلامة واضحة، وبس؛ العداد بيخصمها وقت العرض.
const isOursEntry = e => !!e && (e.test === true || (typeof e.ua === "string" && e.ua.indexOf(INSTINCT_UA) === 0));
function isInstinctVisit() {
  try {
    if (new URLSearchParams(location.search).get("instinct") === "1") localStorage.setItem(INSTINCT_FLAG, "1");
    return localStorage.getItem(INSTINCT_FLAG) === "1";
  } catch (e) { return false; }
}
async function logVisit() {
  const day = dayId();
  const mine = isInstinctVisit();
  let info = {};
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch("https://ipwho.is/", { cache: "no-store", signal: ctl.signal });
    clearTimeout(tm);
    const j = await r.json();
    if (j && j.success !== false) info = { ip: j.ip || "", city: j.city || "", region: j.region || "", isp: (j.connection && j.connection.isp) || "", lat: j.latitude || null, lon: j.longitude || null };
  } catch (e) {}
  const dev = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? "موبايل" : "كمبيوتر";
  const entry = { t: Date.now(), dev, ua: (navigator.userAgent || "").slice(0, 180), ...info };
  if (mine) { entry.dev = INSTINCT_LABEL; entry.ua = INSTINCT_UA; }
  try { await setDoc(doc(db, "visits", day), { n: increment(1), log: arrayUnion(entry) }, { merge: true }); }
  catch (e) { if (!mine) { try { await setDoc(doc(db, "visits", day), { n: increment(1) }, { merge: true }); } catch (e2) {} } }
}
let visitDone = false;
onAuthStateChanged(auth, u => {
  if (u) { loadVisits(); }
  if (visitDone) return; visitDone = true; if (u) return;
  try { if (sessionStorage.getItem("vc")) return; sessionStorage.setItem("vc", "1"); } catch (e) {}
  logVisit();
});

// ---- متابعة حالة طلباتي: اللي طلب يقدر يشوف حالة طلبه من نفس الموبايل ----
const myReqIds = () => { try { return JSON.parse(localStorage.getItem("myReqs") || "[]"); } catch (e) { return []; } };
function rememberMyReq(id) {
  try { localStorage.setItem("myReqs", JSON.stringify([id, ...myReqIds()].slice(0, 10))); } catch (e) {}
  watchMyReqs();
}
const myReqState = new Map(), myReqUnsub = new Map();
function renderMyReqs() {
  const box = $("myReqs"); if (!box) return;
  const rows = myReqIds().map(id => myReqState.get(id)).filter(Boolean);
  box.hidden = !rows.length;
  const label = r => r.done ? "تم التسليم ✓" : r.status === "pending" ? "في انتظار موافقة المخزن" : r.status === "rejected" ? "اترفض — كلم المخزن" : "اتوافق عليه، جاهز للاستلام";
  $("myReqList").replaceChildren(...rows.map(r => el("div", { className: "req" },
    el("div", {}, el("div", { className: "name", textContent: r.partName }), el("div", { className: "meta", textContent: label(r) })))));
}
function watchMyReqs() {
  myReqIds().forEach(id => {
    if (myReqUnsub.has(id)) return;
    myReqUnsub.set(id, onSnapshot(doc(db, "requests", id), s => {
      if (s.exists()) myReqState.set(id, s.data()); else myReqState.delete(id);
      renderMyReqs();
    }, () => {}));
  });
}
watchMyReqs();
