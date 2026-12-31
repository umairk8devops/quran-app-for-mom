# Quran — Ad-Free 📖

A simple, **ad-free Quran reader** made for my mom, as sadaqah jariyah.
No ads, no tracking, no accounts, nothing to buy — just the Quran, in large
easy-to-read text, with Urdu and English translation and audio recitation.

It is a plain HTML/CSS/JavaScript Progressive Web App (PWA): no build step,
no dependencies. Host it anywhere static (GitHub Pages works perfectly).

## Features

- **Full Quran** in Uthmani Arabic script (via the free [AlQuran Cloud API](https://alquran.cloud/api))
- **114 Surahs + 30 Juz (Para)** navigation, with search by surah name or number
- **Large Arabic text** with A− / A+ size controls and big touch targets —
  designed to be easy for older eyes and hands
- **Continue reading** — automatically remembers the last ayah read
- **★ Favorites** — bookmark any ayah
- **Translation toggle** — Urdu (Fateh Muhammad Jalandhry), English (Muhammad Asad), or off
- **Audio recitation** — Mishary Rashid Alafasy, per-ayah play, "Play all"
  with auto-advance, and a 🔁 repeat-ayah option for memorization
- **Dark mode** for night reading
- **Works offline** for surahs already read (service worker + local cache)
- **Installable** — Add to Home Screen on iPhone/Android and it opens like a real app

## Put it on Mom's iPhone (Add to Home Screen)

1. Open the app link in **Safari** on her iPhone.
2. Tap the **Share** button (square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**.
4. Tap **Add** (top right).

A "Quran" icon will appear on her home screen and open full-screen like an
app. Open each surah once while online so it is saved for offline reading.

## Run locally

```bash
cd quran-app-for-mom
python3 -m http.server 8000
# then open http://localhost:8000
```

(A local server is needed because service workers don't run from `file://`.)

## Deploy on GitHub Pages

1. Push this code to a GitHub repository.
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Choose branch **`main`** and folder **`/ (root)`**, then **Save**.
5. After a minute the app is live at
   `https://<username>.github.io/<repository>/` — send that link to Mom and
   follow the Add to Home Screen steps above.

## Data sources & credits

- Quran text and translations: [AlQuran Cloud](https://alquran.cloud)
  (`quran-uthmani`, `ur.jalandhry`, `en.asad` editions)
- Recitation audio: Mishary Rashid Alafasy via `cdn.islamic.network`
- Fonts: Amiri Quran, Noto Nastaliq Urdu (Google Fonts)

May Allah accept it. 🤲
