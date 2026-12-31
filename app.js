"use strict";
/* Ad-free Quran reader — no ads, no tracking, no accounts.
   Text & translations: AlQuran Cloud API (api.alquran.cloud)
   Recitation: Mishary Rashid Alafasy via cdn.islamic.network */

const API = "https://api.alquran.cloud/v1";
const EDITIONS = "quran-uthmani,ur.jalandhry,en.asad";
const AUDIO_BASE = "https://cdn.islamic.network/quran/audio/128/ar.alafasy";
const BISMILLAH = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem("quranMom." + key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem("quranMom." + key, JSON.stringify(value)); } catch {} },
};

let settings = Object.assign(
  { fontSize: 36, translation: "ur", dark: false, repeat: false },
  store.get("settings", {})
);
let surahMeta = store.get("surahMeta", null);
let current = null; // {type:'surah'|'juz', number, title, ayahs:[...]}
let audio = new Audio();
let playingIndex = -1;

function saveSettings() { store.set("settings", settings); }
function applySettings() {
  document.body.classList.toggle("dark", settings.dark);
  document.documentElement.style.setProperty("--arabic-size", settings.fontSize + "px");
  $("darkBtn").textContent = settings.dark ? "☀️" : "🌙";
  document.querySelectorAll(".trans-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.trans === settings.translation));
  $("repeatBtn").classList.toggle("active", settings.repeat);
  $("repeatBtn").setAttribute("aria-pressed", String(settings.repeat));
}

/* ---------- data ---------- */
async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Network error " + res.status);
  const json = await res.json();
  if (json.code !== 200) throw new Error(json.status || "API error");
  return json.data;
}

async function loadMeta() {
  if (surahMeta) return surahMeta;
  const data = await fetchJSON(API + "/meta");
  surahMeta = data.surahs.references;
  store.set("surahMeta", surahMeta);
  return surahMeta;
}

function stripBismillah(text, surahNumber, numberInSurah) {
  // The Uthmani edition prefixes Bismillah to ayah 1 of most surahs.
  // We show it as a heading instead, so strip the prefix to avoid duplication.
  // Al-Fatiha (1) keeps it as its first ayah; At-Tawba (9) has none.
  if (numberInSurah !== 1 || surahNumber === 1 || surahNumber === 9) return text;
  // Compare without diacritics (their ordering varies), then drop the
  // first four words: Bismillah ir-Rahman ir-Rahim.
  const plain = text.replace(/[ً-ٰٟ]/g, "");
  if (!plain.startsWith("بسم")) return text;
  return text.split(/\s+/).slice(4).join(" ").trim();
}

function mergeEditions(editions) {
  const [arabic, urdu, english] = editions;
  return arabic.ayahs.map((a, i) => {
    const surahNumber = a.surah ? a.surah.number : arabic.number;
    const surahName = a.surah ? a.surah.englishName : arabic.englishName;
    return {
      global: a.number,
      surah: surahNumber,
      surahName,
      numberInSurah: a.numberInSurah,
      juz: a.juz,
      arabic: stripBismillah(a.text.replace(/^﻿/, ""), surahNumber, a.numberInSurah),
      urdu: urdu.ayahs[i] ? urdu.ayahs[i].text : "",
      english: english.ayahs[i] ? english.ayahs[i].text : "",
    };
  });
}

async function loadSurah(n) {
  const cacheKey = "surah." + n;
  const cached = store.get(cacheKey, null);
  if (cached) return cached;
  const editions = await fetchJSON(`${API}/surah/${n}/editions/${EDITIONS}`);
  const ayahs = mergeEditions(editions);
  store.set(cacheKey, ayahs);
  return ayahs;
}

async function loadJuz(n) {
  const cacheKey = "juz." + n;
  const cached = store.get(cacheKey, null);
  if (cached) return cached;
  // The API has no multi-edition Juz endpoint, so fetch each edition.
  const editions = await Promise.all(
    EDITIONS.split(",").map((e) => fetchJSON(`${API}/juz/${n}/${e}`))
  );
  const ayahs = mergeEditions(editions);
  store.set(cacheKey, ayahs);
  return ayahs;
}

/* ---------- home ---------- */
function showHome() {
  stopAudio();
  current = null;
  $("readerView").classList.add("hidden");
  $("homeView").classList.remove("hidden");
  $("backBtn").classList.add("hidden");
  $("appTitle").textContent = "القرآن الكريم";
  $("appSubtitle").textContent = "Ad-free Quran reader";
  renderContinue();
  renderFavorites();
  window.scrollTo(0, 0);
}

function renderContinue() {
  const last = store.get("lastRead", null);
  const card = $("continueCard");
  if (!last) { card.classList.add("hidden"); return; }
  card.classList.remove("hidden");
  $("continueText").textContent = `${last.surahName} — Ayah ${last.ayah}`;
  $("continueBtn").onclick = () => openSurah(last.surah, last.ayah);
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
        <span class="names"><span class="en-name">${s.englishName}</span>
        <div class="meta">${s.englishNameTranslation} · ${s.numberOfAyahs} ayahs · ${s.revelationType}</div></span>
        <span class="ar-name">${s.name.replace("سُورَةُ ", "")}</span>`;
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
    list.innerHTML = `<div class="empty">No favorites yet.<br>Tap ☆ on any ayah to save it here.</div>`;
    return;
  }
  favs.forEach((f) => {
    const btn = document.createElement("button");
    btn.className = "row";
    btn.innerHTML = `<span class="num">★</span>
      <span class="names"><span class="en-name">${f.surahName}</span>
      <div class="meta">Ayah ${f.ayah}</div></span>`;
    btn.onclick = () => openSurah(f.surah, f.ayah);
    list.appendChild(btn);
  });
}

/* ---------- reader ---------- */
async function openSurah(n, scrollToAyah) {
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
  await openReader({
    type: "juz", number: n,
    title: "Juz " + n, subtitle: "Para " + n + " of 30",
    showBismillah: false,
    load: () => loadJuz(n),
  });
}

async function openReader(cfg) {
  $("homeView").classList.add("hidden");
  $("readerView").classList.remove("hidden");
  $("backBtn").classList.remove("hidden");
  $("appTitle").textContent = cfg.title;
  $("appSubtitle").textContent = cfg.subtitle;
  $("bismillah").classList.toggle("hidden", !cfg.showBismillah);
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
  } catch (e) {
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
    let translationHtml = "";
    if (settings.translation === "ur" && item.urdu)
      translationHtml = `<div class="translation urdu">${item.urdu}</div>`;
    if (settings.translation === "en" && item.english)
      translationHtml = `<div class="translation">${item.english}</div>`;
    div.innerHTML = `
      <div class="ayah-head">
        <span class="ayah-ref">${item.surahName} ${item.surah}:${item.numberInSurah}</span>
        <button class="ayah-btn play-btn" aria-label="Play ayah">▶</button>
        <button class="ayah-btn fav-btn ${fav ? "fav" : ""}" aria-label="Favorite ayah">${fav ? "★" : "☆"}</button>
      </div>
      <div class="arabic">${item.arabic} <span style="color:var(--gold)">﴿${item.numberInSurah}﴾</span></div>
      ${translationHtml}`;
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
  store.set("lastRead", { surah: item.surah, ayah: item.numberInSurah, surahName: item.surahName });
}

function updateSurahNav() {
  const prev = $("prevSurahBtn"), next = $("nextSurahBtn");
  if (current.type !== "surah") { prev.classList.add("hidden"); next.classList.add("hidden"); return; }
  prev.classList.toggle("hidden", current.number <= 1);
  next.classList.toggle("hidden", current.number >= 114);
  prev.onclick = () => openSurah(current.number - 1);
  next.onclick = () => openSurah(current.number + 1);
}

/* ---------- audio ---------- */
function playAyah(idx) {
  if (!current || idx < 0 || idx >= current.ayahs.length) { stopAudio(); return; }
  const item = current.ayahs[idx];
  playingIndex = idx;
  audio.src = `${AUDIO_BASE}/${item.global}.mp3`;
  audio.play().catch(() => { $("readerStatus").textContent = "Audio could not play. Check connection."; });
  saveLastRead(item);
  document.querySelectorAll(".ayah").forEach((el, i) => el.classList.toggle("playing", i === idx));
  const el = document.querySelectorAll(".ayah")[idx];
  if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  $("audioBar").classList.remove("hidden");
  $("audioLabel").textContent = `${item.surahName} ${item.surah}:${item.numberInSurah}`;
  $("audioToggle").textContent = "⏸";
}
function stopAudio() {
  audio.pause();
  audio.removeAttribute("src");
  playingIndex = -1;
  $("audioBar").classList.add("hidden");
  document.querySelectorAll(".ayah.playing").forEach((el) => el.classList.remove("playing"));
}
audio.addEventListener("ended", () => {
  if (settings.repeat && playingIndex >= 0) { playAyah(playingIndex); return; }
  if (current && playingIndex + 1 < current.ayahs.length) playAyah(playingIndex + 1);
  else stopAudio();
});
$("audioToggle").onclick = () => {
  if (audio.paused) { audio.play(); $("audioToggle").textContent = "⏸"; }
  else { audio.pause(); $("audioToggle").textContent = "▶"; }
};
$("audioStop").onclick = stopAudio;
$("playAllBtn").onclick = () => playAyah(0);

/* ---------- controls ---------- */
$("backBtn").onclick = showHome;
$("darkBtn").onclick = () => { settings.dark = !settings.dark; saveSettings(); applySettings(); };
$("fontPlus").onclick = () => { settings.fontSize = Math.min(56, settings.fontSize + 3); saveSettings(); applySettings(); };
$("fontMinus").onclick = () => { settings.fontSize = Math.max(24, settings.fontSize - 3); saveSettings(); applySettings(); };
$("repeatBtn").onclick = () => { settings.repeat = !settings.repeat; saveSettings(); applySettings(); };
document.querySelectorAll(".trans-btn").forEach((b) => {
  b.onclick = () => { settings.translation = b.dataset.trans; saveSettings(); applySettings(); if (current) renderAyahs(); };
});
document.querySelectorAll(".tab").forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    $("surahList").classList.toggle("hidden", tab.dataset.tab !== "surahs");
    $("juzList").classList.toggle("hidden", tab.dataset.tab !== "juz");
    $("favList").classList.toggle("hidden", tab.dataset.tab !== "favorites");
    if (tab.dataset.tab === "juz") renderJuzList();
    if (tab.dataset.tab === "favorites") renderFavorites();
  };
});
$("searchInput").addEventListener("input", (e) => renderSurahList(e.target.value));

/* ---------- init ---------- */
applySettings();
renderJuzList();
renderFavorites();
renderContinue();
loadMeta()
  .then(() => renderSurahList())
  .catch(() => {
    $("surahList").innerHTML =
      `<div class="empty">Could not load the surah list.<br>Please connect to the internet once, then reopen.</div>`;
  });

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
