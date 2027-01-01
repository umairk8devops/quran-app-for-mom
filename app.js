"use strict";
/* Ad-free Quran app — no ads, no tracking, no accounts.
   Text & translations: AlQuran Cloud API (api.alquran.cloud)
   Prayer times / Hijri / Qibla: AlAdhan API (api.aladhan.com)
   Recitation: cdn.islamic.network */

const API = "https://api.alquran.cloud/v1";
const EDITIONS = "quran-uthmani,ur.jalandhry,en.sahih,en.transliteration";
const RECITERS = [
  { id: "ar.alafasy", name: "Mishary Rashid Alafasy", bitrate: 128 },
  { id: "ar.abdulbasitmurattal", name: "Abdul Basit (Murattal)", bitrate: 192 },
  { id: "ar.husary", name: "Mahmoud Khalil Al-Husary", bitrate: 128 },
  { id: "ar.minshawi", name: "Mohamed Siddiq El-Minshawi", bitrate: 128 },
  { id: "ar.ahmedajamy", name: "Ahmed ibn Ali al-Ajamy", bitrate: 128 },
  { id: "ar.hanirifai", name: "Hani ar-Rifai", bitrate: 192 },
  { id: "ar.ibrahimakhbar", name: "Ibrahim Akhdar", bitrate: 32 },
];
const URDU_AUDIO = "https://cdn.islamic.network/quran/audio/64/ur.khan";
const FALLBACK_COORDS = { lat: 42.0975, lng: -88.5287, label: "Hampshire, IL" };

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem("quranMom." + key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem("quranMom." + key, JSON.stringify(value)); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let settings = Object.assign(
  { fontSize: 36, translation: "ur", theme: "light", repeat: false,
    translit: false, reciter: "ar.alafasy", urduAudio: false, readerMode: "line",
    mushafFit: false, fitScale: 1 },
  store.get("settings", {})
);
if (settings.dark && !store.get("settings", {}).theme) settings.theme = "dark";
let surahMeta = store.get("surahMeta", null);
let current = null;
let audio = new Audio();
let playingIndex = -1;
let playingUrdu = false;

function saveSettings() { store.set("settings", settings); }
function applySettings() {
  document.body.classList.toggle("dark", settings.theme === "dark");
  document.body.classList.toggle("sepia", settings.theme === "sepia");
  document.documentElement.style.setProperty("--arabic-size", settings.fontSize + "px");
  $("themeBtn").textContent = settings.theme === "dark" ? "☀️" : settings.theme === "sepia" ? "🌙" : "🌓";
  document.querySelectorAll(".trans-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.trans === settings.translation));
  document.querySelectorAll(".theme-opt").forEach((b) =>
    b.classList.toggle("active", b.dataset.theme === settings.theme));
  $("repeatBtn").classList.toggle("active", settings.repeat);
  $("repeatBtn").setAttribute("aria-pressed", String(settings.repeat));
  $("translitBtn").classList.toggle("active", settings.translit);
  $("translitBtn").setAttribute("aria-pressed", String(settings.translit));
  $("urduAudioChk").checked = settings.urduAudio;
  $("modeLineBtn").classList.toggle("active", settings.readerMode !== "mushaf");
  $("modeMushafBtn").classList.toggle("active", settings.readerMode === "mushaf");
}

/* ---------- data ---------- */
async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Network error " + res.status);
  const json = await res.json();
  if (json.code !== 200) throw new Error(json.status || "API error");
  return json.data;
}

let pageRefs = store.get("pageRefs", null);
let juzRefs = store.get("juzRefs", null);
async function loadMeta() {
  if (surahMeta && pageRefs) return surahMeta;
  const data = await fetchJSON(API + "/meta");
  surahMeta = data.surahs.references;
  pageRefs = data.pages.references;
  juzRefs = data.juzs.references;
  store.set("surahMeta", surahMeta);
  store.set("pageRefs", pageRefs);
  store.set("juzRefs", juzRefs);
  return surahMeta;
}
function pageForAyah(surah, ayah) {
  if (!pageRefs) return 1;
  let page = 1;
  pageRefs.forEach((r, i) => {
    if (r.surah < surah || (r.surah === surah && r.ayah <= ayah)) page = i + 1;
  });
  return page;
}

function stripBismillah(text, surahNumber, numberInSurah) {
  if (numberInSurah !== 1 || surahNumber === 1 || surahNumber === 9) return text;
  const plain = text.replace(/[ً-ٰٟ]/g, "");
  if (!plain.startsWith("بسم")) return text;
  return text.split(/\s+/).slice(4).join(" ").trim();
}

function mergeEditions(editions) {
  const [arabic, urdu, english, translit] = editions;
  return arabic.ayahs.map((a, i) => {
    const surahNumber = a.surah ? a.surah.number : arabic.number;
    const surahName = a.surah ? a.surah.englishName : arabic.englishName;
    return {
      global: a.number, surah: surahNumber, surahName,
      numberInSurah: a.numberInSurah, juz: a.juz,
      arabic: stripBismillah(a.text.replace(/^﻿/, ""), surahNumber, a.numberInSurah),
      urdu: urdu?.ayahs[i]?.text || "",
      english: english?.ayahs[i]?.text || "",
      translit: translit?.ayahs[i]?.text || "",
    };
  });
}

async function loadSurah(n) {
  const cacheKey = "surah2." + n;
  const cached = store.get(cacheKey, null);
  if (cached) return cached;
  const editions = await fetchJSON(`${API}/surah/${n}/editions/${EDITIONS}`);
  const ayahs = mergeEditions(editions);
  store.set(cacheKey, ayahs);
  return ayahs;
}

async function loadJuz(n) {
  const cacheKey = "juz2." + n;
  const cached = store.get(cacheKey, null);
  if (cached) return cached;
  const editions = await Promise.all(
    EDITIONS.split(",").map((e) => fetchJSON(`${API}/juz/${n}/${e}`))
  );
  const ayahs = mergeEditions(editions);
  store.set(cacheKey, ayahs);
  return ayahs;
}

async function loadPage(n) {
  const cacheKey = "page1." + n;
  const cached = store.get(cacheKey, null);
  if (cached) return cached;
  const editions = await Promise.all(
    ["quran-uthmani", "ur.jalandhry", "en.sahih"].map((e) => fetchJSON(`${API}/page/${n}/${e}`))
  );
  const ayahs = mergeEditions([...editions, null]);
  ayahs.forEach((a, i) => {
    a.page = editions[0].ayahs[i].page;
    a.manzil = editions[0].ayahs[i].manzil;
    a.surahArabicName = editions[0].ayahs[i].surah.name;
  });
  store.set(cacheKey, ayahs);
  return ayahs;
}

/* ---------- view switching / bottom nav ---------- */
const VIEW_TITLES = {
  homeView: ["القرآن الكريم", "Ad-free Quran app"],
  prayerView: ["🕌 Prayer Times", "نماز کے اوقات"],
  duasView: ["🤲 Duas & Adhkar", "دعائیں اور اذکار"],
  tasbihView: ["📿 Tasbih", "تسبیح"],
  moreView: ["☰ More", "مزید"],
};
let prayerLoaded = false;

function showView(viewId) {
  stopAudio();
  current = null;
  document.body.classList.remove("fit-mode");
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== viewId));
  document.querySelectorAll(".nav-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === viewId));
  $("backBtn").classList.add("hidden");
  const [t, s] = VIEW_TITLES[viewId] || VIEW_TITLES.homeView;
  $("appTitle").textContent = t;
  $("appSubtitle").textContent = s;
  window.scrollTo(0, 0);
  if (viewId === "homeView") { renderContinue(); renderFavorites(); }
  if (viewId === "prayerView" && !prayerLoaded) { prayerLoaded = true; loadPrayer(); }
}
document.querySelectorAll(".nav-btn").forEach((b) => { b.onclick = () => showView(b.dataset.view); });

/* ---------- home ---------- */
function renderContinue() {
  const last = store.get("lastRead", null);
  const card = $("continueCard");
  if (!last) { card.classList.add("hidden"); return; }
  card.classList.remove("hidden");
  $("continueText").textContent = last.page && last.mode === "mushaf"
    ? `${last.surahName} — Mushaf page ${last.page}`
    : `${last.surahName} — Ayah ${last.ayah}`;
  $("continueBtn").onclick = () => {
    if (last.page && last.mode === "mushaf") { settings.readerMode = "mushaf"; saveSettings(); applySettings(); openMushafPage(last.page); }
    else openSurah(last.surah, last.ayah);
  };
}

async function loadVerseOfDay() {
  const today = new Date();
  const dayNum = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000);
  const global = (dayNum % 6236) + 1;
  const cacheKey = "verseDay." + dayNum;
  let v = store.get(cacheKey, null);
  try {
    if (!v) {
      const editions = await fetchJSON(`${API}/ayah/${global}/editions/quran-uthmani,ur.jalandhry,en.sahih`);
      const [ar, ur, en] = editions;
      v = { arabic: ar.text, urdu: ur.text, english: en.text,
            surah: ar.surah.number, surahName: ar.surah.englishName, ayah: ar.numberInSurah };
      store.set(cacheKey, v);
    }
    $("verseArabic").textContent = v.arabic;
    $("verseTrans").textContent = settings.translation === "en" ? v.english : v.urdu;
    $("verseTrans").classList.toggle("urdu", settings.translation !== "en");
    $("verseRef").textContent = `${v.surahName} ${v.surah}:${v.ayah}`;
    const btn = $("verseOpenBtn");
    btn.classList.remove("hidden");
    btn.onclick = () => openSurah(v.surah, v.ayah);
  } catch {
    $("verseCard").classList.add("hidden");
  }
}

function renderSurahList(filter = "") {
  const list = $("surahList");
  list.innerHTML = "";
  const q = filter.trim().toLowerCase();
  (surahMeta || [])
    .filter((s) => !q || String(s.number) === q ||
      s.englishName.toLowerCase().includes(q) ||
      s.englishNameTranslation.toLowerCase().includes(q) ||
      s.name.includes(filter.trim()))
    .forEach((s) => {
      const btn = document.createElement("button");
      btn.className = "row";
      btn.innerHTML = `<span class="num">${s.number}</span>
        <span class="names"><span class="en-name">${esc(s.englishName)}</span>
        <div class="meta">${esc(s.englishNameTranslation)} · ${s.numberOfAyahs} ayahs · ${esc(s.revelationType)}</div></span>
        <span class="ar-name">${esc(s.name.replace("سُورَةُ ", ""))}</span>`;
      btn.onclick = () => openSurah(s.number);
      list.appendChild(btn);
    });
  if (!list.children.length) list.innerHTML = `<div class="empty">No surah found.</div>`;
}

function renderJuzList() {
  const list = $("juzList");
  if (list.children.length) return;
  for (let n = 1; n <= 30; n++) {
    const btn = document.createElement("button");
    btn.className = "row";
    btn.innerHTML = `<span class="num">${n}</span>
      <span class="names"><span class="en-name">Juz ${n}</span>
      <div class="meta">Para ${n} of 30</div></span>
      <span class="ar-name">الجزء ${n}</span>`;
    btn.onclick = () => openJuz(n);
    list.appendChild(btn);
  }
}

function getFavorites() { return store.get("favorites", []); }
function isFavorite(surah, ayah) {
  return getFavorites().some((f) => f.surah === surah && f.ayah === ayah);
}
function toggleFavorite(item) {
  let favs = getFavorites();
  if (isFavorite(item.surah, item.numberInSurah)) {
    favs = favs.filter((f) => !(f.surah === item.surah && f.ayah === item.numberInSurah));
  } else {
    favs.push({ surah: item.surah, ayah: item.numberInSurah, surahName: item.surahName });
  }
  store.set("favorites", favs);
  renderFavorites();
}
function renderFavorites() {
  const list = $("favList");
  list.innerHTML = "";
  const favs = getFavorites();
  if (!favs.length) {
    list.innerHTML = `<div class="empty">No saved ayahs yet.<br>Tap ☆ on any ayah to save it here.</div>`;
    return;
  }
  favs.forEach((f) => {
    const btn = document.createElement("button");
    btn.className = "row";
    btn.innerHTML = `<span class="num">★</span>
      <span class="names"><span class="en-name">${esc(f.surahName)}</span>
      <div class="meta">Ayah ${f.ayah}</div></span>`;
    btn.onclick = () => openSurah(f.surah, f.ayah);
    list.appendChild(btn);
  });
}

/* verse search (translation keyword) */
let searchTimer = null;
$("searchInput").addEventListener("input", (e) => {
  const q = e.target.value;
  renderSurahList(q);
  clearTimeout(searchTimer);
  const box = $("searchResults");
  if (q.trim().length < 3 || /^\d+$/.test(q.trim())) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  searchTimer = setTimeout(async () => {
    try {
      const data = await fetchJSON(`${API}/search/${encodeURIComponent(q.trim())}/all/en.sahih`);
      const matches = (data.matches || []).slice(0, 20);
      if (!matches.length) { box.classList.add("hidden"); return; }
      box.innerHTML = `<div class="card-label">Verses matching “${esc(q.trim())}” (${data.count})</div>`;
      matches.forEach((m) => {
        const btn = document.createElement("button");
        btn.className = "row";
        btn.innerHTML = `<span class="num">${m.surah.number}:${m.numberInSurah}</span>
          <span class="names"><span class="en-name">${esc(m.surah.englishName)}</span>
          <div class="meta">${esc(m.text.slice(0, 140))}…</div></span>`;
        btn.onclick = () => openSurah(m.surah.number, m.numberInSurah);
        box.appendChild(btn);
      });
      box.classList.remove("hidden");
    } catch { box.classList.add("hidden"); }
  }, 600);
});

/* ---------- reader ---------- */
async function openSurah(n, scrollToAyah) {
  if (settings.readerMode === "mushaf") {
    await loadMeta().catch(() => {});
    return openMushafPage(pageForAyah(n, scrollToAyah || 1));
  }
  const meta = (surahMeta || []).find((s) => s.number === n);
  await openReader({
    type: "surah", number: n,
    title: meta ? meta.englishName : "Surah " + n,
    subtitle: meta ? `${meta.englishNameTranslation} · ${meta.numberOfAyahs} ayahs` : "",
    showBismillah: n !== 1 && n !== 9,
    load: () => loadSurah(n),
    scrollToAyah,
  });
}
async function openJuz(n) {
  if (settings.readerMode === "mushaf") {
    await loadMeta().catch(() => {});
    const ref = (juzRefs || [])[n - 1];
    return openMushafPage(ref ? pageForAyah(ref.surah, ref.ayah) : 1);
  }
  await openReader({
    type: "juz", number: n, title: "Juz " + n, subtitle: "Para " + n + " of 30",
    showBismillah: false, load: () => loadJuz(n),
  });
}
async function openReader(cfg) {
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== "readerView"));
  document.querySelectorAll(".nav-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === "homeView"));
  $("backBtn").classList.remove("hidden");
  $("appTitle").textContent = cfg.title;
  $("appSubtitle").textContent = cfg.subtitle;
  $("bismillah").classList.toggle("hidden", !cfg.showBismillah);
  $("mushafWrap").classList.add("hidden");
  document.body.classList.remove("fit-mode");
  $("ayahList").classList.remove("hidden");
  $("ayahList").innerHTML = "";
  $("readerStatus").textContent = "Loading…";
  window.scrollTo(0, 0);
  try {
    const ayahs = await cfg.load();
    current = { ...cfg, ayahs };
    $("readerStatus").textContent = "";
    renderAyahs();
    updateSurahNav();
    if (cfg.scrollToAyah) {
      const el = document.getElementById("ayah-" + cfg.scrollToAyah);
      if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    }
  } catch {
    $("readerStatus").innerHTML =
      "Could not load. Please check the internet connection and try again.<br>" +
      `<button class="big-btn" style="margin-top:14px" onclick="location.reload()">Retry</button>`;
  }
}

function renderAyahs() {
  const wrap = $("ayahList");
  wrap.innerHTML = "";
  current.ayahs.forEach((item, idx) => {
    const div = document.createElement("article");
    div.className = "ayah";
    div.id = "ayah-" + item.numberInSurah + (current.type === "juz" ? "-" + item.surah : "");
    const fav = isFavorite(item.surah, item.numberInSurah);
    let html = "";
    if (settings.translit && item.translit)
      html += `<div class="translit">${esc(item.translit)}</div>`;
    if ((settings.translation === "ur" || settings.translation === "both") && item.urdu)
      html += `<div class="translation urdu">${esc(item.urdu)}</div>`;
    if ((settings.translation === "en" || settings.translation === "both") && item.english)
      html += `<div class="translation">${esc(item.english)}</div>`;
    div.innerHTML = `
      <div class="ayah-head">
        <span class="ayah-ref">${esc(item.surahName)} ${item.surah}:${item.numberInSurah}</span>
        <button class="ayah-btn play-btn" aria-label="Play ayah">▶</button>
        <button class="ayah-btn fav-btn ${fav ? "fav" : ""}" aria-label="Save ayah">${fav ? "★" : "☆"}</button>
      </div>
      <div class="arabic">${esc(item.arabic)} <span class="ayah-marker">﴿${item.numberInSurah}﴾</span></div>
      ${html}`;
    div.querySelector(".play-btn").onclick = () => playAyah(idx);
    div.querySelector(".fav-btn").onclick = (ev) => {
      toggleFavorite(item);
      const nowFav = isFavorite(item.surah, item.numberInSurah);
      ev.currentTarget.textContent = nowFav ? "★" : "☆";
      ev.currentTarget.classList.toggle("fav", nowFav);
    };
    div.addEventListener("click", () => saveLastRead(item));
    wrap.appendChild(div);
  });
}
function saveLastRead(item) {
  store.set("lastRead", { surah: item.surah, ayah: item.numberInSurah, surahName: item.surahName,
    page: current && current.type === "mushaf" ? current.number : (item.page || null),
    mode: settings.readerMode });
}
function updateSurahNav() {
  const prev = $("prevSurahBtn"), next = $("nextSurahBtn");
  if (current.type !== "surah") { prev.classList.add("hidden"); next.classList.add("hidden"); return; }
  prev.classList.toggle("hidden", current.number <= 1);
  next.classList.toggle("hidden", current.number >= 114);
  prev.onclick = () => openSurah(current.number - 1);
  next.onclick = () => openSurah(current.number + 1);
}

/* ---------- mushaf page mode ---------- */
const arabicNum = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
async function openMushafPage(n) {
  n = Math.max(1, Math.min(604, n));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== "readerView"));
  document.querySelectorAll(".nav-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === "homeView"));
  $("backBtn").classList.remove("hidden");
  $("bismillah").classList.add("hidden");
  $("ayahList").classList.add("hidden");
  $("mushafWrap").classList.remove("hidden");
  $("prevSurahBtn").classList.add("hidden");
  $("nextSurahBtn").classList.add("hidden");
  $("readerStatus").textContent = "Loading page " + n + "…";
  window.scrollTo(0, 0);
  try {
    const ayahs = await loadPage(n);
    current = { type: "mushaf", number: n, ayahs };
    $("readerStatus").textContent = "";
    renderMushaf();
    const first = ayahs[0];
    if (first) saveLastRead(first);
    // prefetch neighbours for smooth page turns
    if (n < 604) loadPage(n + 1).catch(() => {});
    if (n > 1) loadPage(n - 1).catch(() => {});
  } catch {
    $("readerStatus").innerHTML =
      "Could not load this page. Please check the internet connection and try again.<br>" +
      `<button class="big-btn" style="margin-top:14px" onclick="location.reload()">Retry</button>`;
  }
}
function renderMushaf() {
  const ayahs = current.ayahs;
  const first = ayahs[0], last = ayahs[ayahs.length - 1];
  const surahNames = [...new Set(ayahs.map((a) => a.surahArabicName || a.surahName))];
  $("appTitle").textContent = "📖 Mushaf · مصحف";
  $("appSubtitle").textContent = `Page ${current.number} of 604 · ${first.surahName} · Juz ${first.juz}`;
  $("mushafPageInput").value = current.number;
  $("mushafPrevBtn").disabled = current.number <= 1;
  $("mushafNextBtn").disabled = current.number >= 604;
  let body = "";
  ayahs.forEach((item, idx) => {
    if (item.numberInSurah === 1) {
      body += `</p><div class="surah-banner">${esc(item.surahArabicName || item.surahName)}</div>`;
      if (item.surah !== 1 && item.surah !== 9)
        body += `<div class="mushaf-bismillah">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
      body += `<p class="mushaf-text">`;
    }
    body += `<span class="mushaf-ayah" data-idx="${idx}">${esc(item.arabic)} <span class="mushaf-marker">﴿${arabicNum(item.numberInSurah)}﴾</span></span> `;
  });
  $("mushafPage").innerHTML = `
    <div class="mushaf-top">
      <span>${esc(surahNames.join(" · "))}</span>
      <span class="mushaf-pagenum">${arabicNum(current.number)}</span>
      <span>الجزء ${arabicNum(first.juz)}</span>
    </div>
    <p class="mushaf-text">${body}</p>
    <div class="mushaf-foot">
      <span>المنزل ${arabicNum(first.manzil || 1)}</span>
      <span>${esc(last.surahName)} ${last.surah}:${last.numberInSurah}</span>
    </div>`;
  document.querySelectorAll(".mushaf-ayah").forEach((el) => {
    el.onclick = () => showAyahSheet(Number(el.dataset.idx));
  });
  applyFitLayout();
}

/* ---------- mushaf fit-whole-page (fullscreen) mode ---------- */
function fitMushafText() {
  const page = $("mushafPage");
  if (!document.body.classList.contains("fit-mode")) return;
  page.classList.remove("fit-scroll");
  const fits = (px) => {
    page.style.setProperty("--fit-size", px + "px");
    return page.scrollHeight <= page.clientHeight + 1;
  };
  let lo = 13, hi = Math.min(76, Math.max(40, window.innerWidth / 11));
  if (!fits(lo)) { // even smallest size overflows (tiny/landscape screen): allow scroll rather than clip text
    page.style.setProperty("--fit-size", lo + "px");
    page.classList.add("fit-scroll");
    return;
  }
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  // A-/A+ in fit mode scale within the fit: smaller leaves margin, bigger caps at fit size (never scrolls)
  const target = Math.max(13, Math.min(lo, lo * (settings.fitScale || 1)));
  page.style.setProperty("--fit-size", target.toFixed(1) + "px");
}
function applyFitLayout() {
  const on = !!settings.mushafFit && current && current.type === "mushaf" &&
    !$("mushafWrap").classList.contains("hidden");
  document.body.classList.toggle("fit-mode", on);
  $("fitBar").classList.toggle("hidden", !on);
  $("fitToggleBtn").textContent = settings.mushafFit
    ? "⛶ Fit whole page: ON · پورا صفحہ"
    : "⛶ Fit whole page · پورا صفحہ ایک اسکرین پر";
  if (on && current) {
    $("fitPageLabel").textContent = `Page ${current.number} / 604`;
    $("fitPrevBtn").disabled = current.number <= 1;
    $("fitNextBtn").disabled = current.number >= 604;
    requestAnimationFrame(() => {
      fitMushafText();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitMushafText);
    });
  }
}
function setMushafFit(on) {
  settings.mushafFit = on;
  saveSettings();
  applyFitLayout();
  const wrap = $("mushafWrap");
  if (on) {
    // Real fullscreen where supported (iPad/desktop/Android); iPhone Safari
    // has no element fullscreen, so the fit layout alone fills the screen there.
    const req = wrap.requestFullscreen || wrap.webkitRequestFullscreen;
    if (req && !document.fullscreenElement) {
      try { const p = req.call(wrap); if (p && p.catch) p.catch(() => {}); } catch {}
      setTimeout(fitMushafText, 350);
    }
  } else if (document.fullscreenElement || document.webkitFullscreenElement) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (exit) { try { exit.call(document); } catch {} }
  }
}
$("fitToggleBtn").onclick = () => setMushafFit(!settings.mushafFit);
$("fitExitBtn").onclick = () => setMushafFit(false);
$("fitPrevBtn").onclick = () => { stopAudio(); openMushafPage(current.number - 1); };
$("fitNextBtn").onclick = () => { stopAudio(); openMushafPage(current.number + 1); };
$("fitFontMinus").onclick = () => {
  settings.fitScale = Math.max(0.75, (settings.fitScale || 1) - 0.08);
  saveSettings(); fitMushafText();
};
$("fitFontPlus").onclick = () => {
  settings.fitScale = Math.min(1.25, (settings.fitScale || 1) + 0.08);
  saveSettings(); fitMushafText();
};
let fitResizeTimer = null;
window.addEventListener("resize", () => {
  if (!document.body.classList.contains("fit-mode")) return;
  clearTimeout(fitResizeTimer);
  fitResizeTimer = setTimeout(fitMushafText, 120);
});
document.addEventListener("fullscreenchange", () => setTimeout(fitMushafText, 150));
let sheetIndex = -1;
function showAyahSheet(idx) {
  const item = current.ayahs[idx];
  if (!item) return;
  sheetIndex = idx;
  saveLastRead(item);
  $("sheetRef").textContent = `${item.surahName} ${item.surah}:${item.numberInSurah}`;
  $("sheetArabic").textContent = item.arabic;
  $("sheetUrdu").textContent = item.urdu || "";
  $("sheetUrdu").classList.toggle("hidden", !item.urdu);
  $("sheetEnglish").textContent = item.english || "";
  $("sheetEnglish").classList.toggle("hidden", !item.english);
  const fav = isFavorite(item.surah, item.numberInSurah);
  $("sheetFavBtn").textContent = fav ? "★ Saved" : "☆ Save";
  $("ayahSheet").classList.remove("hidden");
}
$("sheetClose").onclick = () => $("ayahSheet").classList.add("hidden");
$("sheetPlayBtn").onclick = () => { if (sheetIndex >= 0) playAyah(sheetIndex); };
$("sheetFavBtn").onclick = () => {
  const item = current.ayahs[sheetIndex];
  if (!item) return;
  toggleFavorite(item);
  $("sheetFavBtn").textContent = isFavorite(item.surah, item.numberInSurah) ? "★ Saved" : "☆ Save";
};
$("mushafPrevBtn").onclick = () => { stopAudio(); openMushafPage(current.number - 1); };
$("mushafNextBtn").onclick = () => { stopAudio(); openMushafPage(current.number + 1); };
$("mushafGoBtn").onclick = () => {
  const n = parseInt($("mushafPageInput").value, 10);
  if (n >= 1 && n <= 604) { stopAudio(); openMushafPage(n); }
};
$("mushafPageInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("mushafGoBtn").click(); });
let touchX = null;
$("mushafPage").addEventListener("touchstart", (e) => { touchX = e.changedTouches[0].clientX; }, { passive: true });
$("mushafPage").addEventListener("touchend", (e) => {
  if (touchX == null || !current || current.type !== "mushaf") return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) < 70) return;
  stopAudio();
  openMushafPage(current.number + (dx < 0 ? 1 : -1));
}, { passive: true });
async function setReaderMode(mode) {
  if (settings.readerMode === mode) return;
  settings.readerMode = mode;
  saveSettings(); applySettings();
  stopAudio();
  $("ayahSheet").classList.add("hidden");
  if (!current) return;
  const first = current.ayahs && current.ayahs[0];
  if (mode === "mushaf") {
    await loadMeta().catch(() => {});
    openMushafPage(first ? pageForAyah(first.surah, first.numberInSurah) : 1);
  } else if (first) {
    openSurah(first.surah, first.numberInSurah);
  }
}
$("modeLineBtn").onclick = () => setReaderMode("line");
$("modeMushafBtn").onclick = () => setReaderMode("mushaf");

/* ---------- audio ---------- */
function reciterAudioUrl(global) {
  const r = RECITERS.find((x) => x.id === settings.reciter) || RECITERS[0];
  return `https://cdn.islamic.network/quran/audio/${r.bitrate}/${r.id}/${global}.mp3`;
}
function playAyah(idx) {
  if (!current || idx < 0 || idx >= current.ayahs.length) { stopAudio(); return; }
  const item = current.ayahs[idx];
  playingIndex = idx;
  playingUrdu = false;
  audio.src = reciterAudioUrl(item.global);
  audio.play().catch(() => { $("readerStatus").textContent = "Audio could not play. Check connection."; });
  saveLastRead(item);
  document.querySelectorAll(".ayah").forEach((el, i) => el.classList.toggle("playing", i === idx));
  document.querySelectorAll(".mushaf-ayah").forEach((el, i) => el.classList.toggle("playing", i === idx));
  const el = document.querySelectorAll(current.type === "mushaf" ? ".mushaf-ayah" : ".ayah")[idx];
  if (el && !document.body.classList.contains("fit-mode"))
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  $("audioBar").classList.remove("hidden");
  $("audioLabel").textContent = `${item.surahName} ${item.surah}:${item.numberInSurah}`;
  $("audioToggle").textContent = "⏸";
}
function stopAudio() {
  audio.pause();
  audio.removeAttribute("src");
  playingIndex = -1;
  playingUrdu = false;
  $("audioBar").classList.add("hidden");
  document.querySelectorAll(".ayah.playing,.mushaf-ayah.playing").forEach((el) => el.classList.remove("playing"));
}
audio.addEventListener("ended", () => {
  if (playingIndex < 0 || !current) return;
  const item = current.ayahs[playingIndex];
  if (settings.urduAudio && !playingUrdu) {
    playingUrdu = true;
    audio.src = `${URDU_AUDIO}/${item.global}.mp3`;
    $("audioLabel").textContent = `${item.surahName} ${item.surah}:${item.numberInSurah} — Urdu`;
    audio.play().catch(() => advanceAudio());
    return;
  }
  advanceAudio();
});
function advanceAudio() {
  if (settings.repeat && playingIndex >= 0) { playAyah(playingIndex); return; }
  if (current && playingIndex + 1 < current.ayahs.length) playAyah(playingIndex + 1);
  else if (current && current.type === "mushaf" && current.number < 604) {
    openMushafPage(current.number + 1).then(() => playAyah(0));
  }
  else stopAudio();
}
$("audioToggle").onclick = () => {
  if (audio.paused) { audio.play(); $("audioToggle").textContent = "⏸"; }
  else { audio.pause(); $("audioToggle").textContent = "▶"; }
};
$("audioStop").onclick = stopAudio;
$("playAllBtn").onclick = () => playAyah(0);

/* ---------- prayer times / qibla / hijri ---------- */
function getCoords() { return store.get("coords", FALLBACK_COORDS); }
function fmtTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}
async function loadPrayer() {
  const c = getCoords();
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dateStr = `${dd}-${mm}-${now.getFullYear()}`;
  try {
    const data = await fetchJSON(
      `https://api.aladhan.com/v1/timings/${dateStr}?latitude=${c.lat}&longitude=${c.lng}&method=2&school=1`);
    const t = data.timings, hijri = data.date.hijri;
    $("hijriDate").textContent =
      `${hijri.day} ${hijri.month.en} ${hijri.year} AH`;
    $("gregDate").textContent = now.toLocaleDateString(undefined,
      { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const order = [["Fajr", "فجر"], ["Sunrise", "طلوع آفتاب"], ["Dhuhr", "ظہر"],
                   ["Asr", "عصر"], ["Maghrib", "مغرب"], ["Isha", "عشاء"]];
    const nowMins = now.getHours() * 60 + now.getMinutes();
    let nextName = null, nextMins = null;
    $("prayerList").innerHTML = order.map(([name, ur]) => {
      const [h, m] = t[name].split(":").map(Number);
      const mins = h * 60 + m;
      const isNext = nextName === null && mins > nowMins && name !== "Sunrise";
      if (isNext) { nextName = name; nextMins = mins; }
      return `<div class="prayer-row ${isNext ? "next" : ""}">
        <span class="prayer-name">${name} <span class="prayer-urdu">${ur}</span></span>
        <span class="prayer-time">${fmtTime(t[name])}</span></div>`;
    }).join("");
    if (nextName) {
      const diff = nextMins - nowMins;
      $("nextPrayer").textContent =
        `Next: ${nextName} in ${Math.floor(diff / 60)}h ${diff % 60}m`;
    } else {
      $("nextPrayer").textContent = `Next: Fajr tomorrow ${fmtTime(t.Fajr)}`;
    }
    $("prayerPlace").textContent = `Times for ${c.label} · ISNA method · Hanafi Asr`;
  } catch {
    $("hijriDate").textContent = "Could not load prayer times.";
    $("prayerPlace").textContent = "Please check the internet connection.";
  }
  loadQibla(c);
}
async function loadQibla(c) {
  try {
    const data = await fetchJSON(`https://api.aladhan.com/v1/qibla/${c.lat}/${c.lng}`);
    const deg = Math.round(data.data.direction);
    $("qiblaNeedle").style.transform = `rotate(${deg}deg) translateY(-52px)`;
    $("qiblaText").textContent = `Qibla is ${deg}° from North (northeast)`;
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") {
      $("compassBtn").classList.remove("hidden");
      $("compassBtn").onclick = async () => {
        try {
          const res = await DeviceOrientationEvent.requestPermission();
          if (res === "granted") startCompass(deg);
        } catch {}
      };
    } else if (window.DeviceOrientationEvent) {
      startCompass(deg);
    }
  } catch {
    $("qiblaText").textContent = "Could not load Qibla direction.";
  }
}
function startCompass(qiblaDeg) {
  window.addEventListener("deviceorientationabsolute", (e) => {
    let heading = e.webkitCompassHeading;
    if (heading == null && e.alpha != null) heading = 360 - e.alpha;
    if (heading == null) return;
    const rel = qiblaDeg - heading;
    $("qiblaNeedle").style.transform = `rotate(${rel}deg) translateY(-52px)`;
    $("qiblaText").textContent = Math.abs(((rel + 540) % 360) - 180) > 170
      ? "🕋 You are facing the Qibla"
      : `Qibla is ${Math.round(qiblaDeg)}° from North — turn to the Kaaba marker`;
  }, true);
}
$("locateBtn").onclick = () => {
  if (!navigator.geolocation) { $("prayerPlace").textContent = "Location not available on this device."; return; }
  $("prayerPlace").textContent = "Finding your location…";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      store.set("coords", { lat: pos.coords.latitude, lng: pos.coords.longitude, label: "your location" });
      loadPrayer();
    },
    () => { $("prayerPlace").textContent = "Location permission denied — showing Hampshire, IL times."; },
    { timeout: 10000 }
  );
};

/* ---------- duas ---------- */
function renderDuas(kind) {
  const list = $("duaList");
  list.innerHTML = "";
  (DUAS[kind] || []).forEach((d) => {
    const card = document.createElement("article");
    card.className = "dua-card";
    card.innerHTML = `
      <div class="dua-head"><span class="dua-title">${esc(d.title)}</span>
      <span class="dua-ref">${esc(d.ref)}${d.repeat > 1 ? " · ×" + d.repeat : ""}</span></div>
      <div class="arabic dua-arabic">${esc(d.arabic)}</div>
      <div class="translit">${esc(d.translit)}</div>
      <div class="translation">${esc(d.meaning)}</div>
      ${d.repeat > 1 ? `<button class="big-btn secondary dua-count-btn">Count: <span>0</span> / ${d.repeat}</button>` : ""}`;
    const btn = card.querySelector(".dua-count-btn");
    if (btn) {
      let n = 0;
      btn.onclick = () => {
        n = Math.min(d.repeat, n + 1);
        btn.querySelector("span").textContent = n;
        if (navigator.vibrate) navigator.vibrate(15);
        if (n >= d.repeat) btn.textContent = "✓ Done — Alhamdulillah";
      };
    }
    list.appendChild(card);
  });
}
document.querySelectorAll(".dua-tab").forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll(".dua-tab").forEach((t) => t.classList.toggle("active", t === tab));
    renderDuas(tab.dataset.dua);
  };
});

/* ---------- tasbih ---------- */
let tasbih = Object.assign({ count: 0, target: 33, rounds: 0, dhikr: "سُبْحَانَ ٱللَّهِ|SubhanAllah" },
  store.get("tasbih", {}));
function renderTasbih() {
  const [ar, name] = tasbih.dhikr.split("|");
  $("dhikrArabic").textContent = ar;
  $("dhikrName").textContent = name;
  $("tasbihCount").textContent = tasbih.count;
  $("tasbihTargetLabel").textContent = "Target: " + tasbih.target;
  $("tasbihRounds").textContent = tasbih.rounds > 0
    ? `Completed rounds: ${tasbih.rounds} · Total today saved on this phone` : "";
  document.querySelectorAll(".dhikr-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.dhikr === tasbih.dhikr));
  store.set("tasbih", tasbih);
}
$("tasbihBtn").onclick = () => {
  tasbih.count++;
  if (navigator.vibrate) navigator.vibrate(12);
  if (tasbih.count >= tasbih.target) {
    tasbih.rounds++;
    tasbih.count = 0;
    if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
  }
  renderTasbih();
};
$("tasbihResetBtn").onclick = () => { tasbih.count = 0; renderTasbih(); };
$("tasbihTargetBtn").onclick = () => {
  tasbih.target = tasbih.target === 33 ? 100 : tasbih.target === 100 ? 500 : 33;
  renderTasbih();
};
document.querySelectorAll(".dhikr-btn").forEach((b) => {
  b.onclick = () => { tasbih.dhikr = b.dataset.dhikr; tasbih.count = 0; renderTasbih(); };
});

/* ---------- 99 names ---------- */
function renderNames(filter = "") {
  const q = filter.trim().toLowerCase();
  $("namesList").innerHTML = NAMES_99
    .map(([ar, name, meaning], i) => ({ ar, name, meaning, n: i + 1 }))
    .filter((x) => !q || x.name.toLowerCase().includes(q) || x.meaning.toLowerCase().includes(q))
    .map((x) => `<div class="name-card">
        <div class="name-num">${x.n}</div>
        <div class="name-arabic">${esc(x.ar)}</div>
        <div class="name-en">${esc(x.name)}</div>
        <div class="name-meaning">${esc(x.meaning)}</div>
      </div>`).join("") || `<div class="empty">No name found.</div>`;
}
$("namesSearch").addEventListener("input", (e) => renderNames(e.target.value));

/* ---------- controls ---------- */
$("backBtn").onclick = () => showView("homeView");
$("themeBtn").onclick = () => {
  settings.theme = settings.theme === "light" ? "sepia" : settings.theme === "sepia" ? "dark" : "light";
  saveSettings(); applySettings();
};
document.querySelectorAll(".theme-opt").forEach((b) => {
  b.onclick = () => { settings.theme = b.dataset.theme; saveSettings(); applySettings(); };
});
function bumpFont(delta) {
  settings.fontSize = Math.max(24, Math.min(56, settings.fontSize + delta));
  saveSettings(); applySettings();
}
$("fontPlus").onclick = () => bumpFont(3);
$("fontMinus").onclick = () => bumpFont(-3);
$("fontPlus2").onclick = () => bumpFont(3);
$("fontMinus2").onclick = () => bumpFont(-3);
$("repeatBtn").onclick = () => { settings.repeat = !settings.repeat; saveSettings(); applySettings(); };
$("translitBtn").onclick = () => {
  settings.translit = !settings.translit; saveSettings(); applySettings();
  if (current && current.type !== "mushaf") renderAyahs();
};
$("urduAudioChk").onchange = (e) => { settings.urduAudio = e.target.checked; saveSettings(); };
document.querySelectorAll(".trans-btn").forEach((b) => {
  b.onclick = () => {
    settings.translation = b.dataset.trans; saveSettings(); applySettings();
    if (current && current.type !== "mushaf") renderAyahs();
    loadVerseOfDay();
  };
});
document.querySelectorAll("#homeView .tab").forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll("#homeView .tab").forEach((t) => t.classList.toggle("active", t === tab));
    $("surahList").classList.toggle("hidden", tab.dataset.tab !== "surahs");
    $("juzList").classList.toggle("hidden", tab.dataset.tab !== "juz");
    $("favList").classList.toggle("hidden", tab.dataset.tab !== "favorites");
    if (tab.dataset.tab === "juz") renderJuzList();
    if (tab.dataset.tab === "favorites") renderFavorites();
  };
});

/* reciter select */
const reciterSelect = $("reciterSelect");
RECITERS.forEach((r) => {
  const opt = document.createElement("option");
  opt.value = r.id; opt.textContent = r.name;
  reciterSelect.appendChild(opt);
});
reciterSelect.value = settings.reciter;
reciterSelect.onchange = () => { settings.reciter = reciterSelect.value; saveSettings(); };

/* ---------- init ---------- */
applySettings();
renderJuzList();
renderFavorites();
renderContinue();
renderDuas("morning");
renderTasbih();
renderNames();
loadVerseOfDay();
loadMeta()
  .then(() => renderSurahList())
  .catch(() => {
    $("surahList").innerHTML =
      `<div class="empty">Could not load the surah list.<br>Please connect to the internet once, then reopen.</div>`;
  });

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
