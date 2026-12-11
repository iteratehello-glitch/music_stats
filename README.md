# ⚡ BitChord Pulse

> **A luxury, client-side music listening analytics and visual experience platform for raw `bitchord-backup-*.json` files.**
> 100% zero-backend, runs entirely inside the browser, and deploys for free as a static site on GitHub Pages (`github.io`).

---

## ✨ Highlights & Architecture

- **100% Client-Side & Zero-Backend:** Runs completely in the browser using modern Web Standards, IndexedDB, Canvas, and ES Modules. No Node.js backend server or API keys required.
- **High-Water Mark Incremental Synchronization Engine:** Upload newer backups anytime (e.g. at 1:00 PM, then at 2:00 PM). The engine computes exact deltas (`deltaMs`, `deltaPlays`), updates monthly and daily records with `Math.max` so cumulative totals never double-count, captures newly played songs into the `hourlyActivityLedger`, deduplicates search history, and displays celebratory glassmorphic toasts with confetti!
- **Raw JSON Auto-Sanitizer & Normalizer:** Handles broken Android local file paths (`file:///data/user/0/...`), parses stringified JSON arrays (`settings.search_history`), canonicalizes artist names (e.g. `A. R. Rahman` ↔ `A.R. Rahman`, `Hiroyuki SAWANO` ↔ `Hiroyuki Sawano`), preserves protected bands (`The Local Train`, `Sachin-Jigar`, `MAN WITH A MISSION`), and reconciles unindexed monthly time.
- **Autonomous Full-HD Cover Art & Artist Portrait Engine:**
  - **Rule A (Google/YT Upscaling):** Automatically converts low-res `=w120-h120` or `=w544-h544` thumbnails to `=w1000-h1000` crisp HD artwork.
  - **Rule B (Broken Local URI Repair):** Immediately falls back to `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg` (zero broken images) while a background async worker queries the free iTunes Search API for true square 1000×1000 HD cover art and 30-second audio previews, caching them permanently in IndexedDB.
  - **Artist Portraits:** 3-tier resolution pipeline: Priority 1 (BitChord Search History HD portrait) → Priority 2 (Deezer JSONP API / iTunes) → Priority 3 (Dynamic 2×2 luxury vinyl album mosaic avatar).
- **Executive Command Center Bento KPIs:** Total listening time (hours, minutes, seconds, milliseconds), completed plays, partials/skips, unique tracks/artists/albums, active days ratio, current & longest listening streaks.
- **Granular Temporal Visualizations (Hourly → Daily → Weekly → Monthly → Yearly):**
  - **Hourly:** 24-Hour Polar Circadian Clock, smooth spline curve of listening vs. search activity, daypart breakdown cards (Morning, Afternoon, Evening, Late Night), and a 7×24 Day-of-Week × Hour Heatmap Matrix.
  - **Daily:** Interactive Calendar Heatmap, Area Streamgraph, and the **Single-Day Time Machine** (click any day to inspect its full tracklist, hours, and percentage share).
  - **Weekly:** Day-of-Week Momentum Radar and weekday vs. weekend split.
  - **Monthly:** Monthly Horizon chart comparing daily-logged vs. baseline monthly time with #1 Song, #1 Artist, and #1 Album badges.
  - **Yearly:** Annual summary and intelligent run-rate velocity pace projections.
- **Artist Universe:** Editorial Podium cards for top 3 artists with high-res portraits, % share, playable mini-chips, and an interactive Artist Profile Drawer.
- **Song & Album Vault:** Cover Art Wall with vinyl slide-out hover animations, 3D jewel-case album showcases, Consistency / Obsession Index, and Skip vs. Savour analyzer.
- **Cultural Palette & Audiophile Rig:** Heuristic auto-classifier dividing listening into 5 cultural worlds (*Indian Melodies & Indie*, *J-Pop, Anime & Vocaloid*, *Western Indie & Pop*, *Game Soundtracks*, *Classical & Orchestral*), interactive artist collaboration force graph, BitChord audiophile signal chain badges, and a 7-band Equalizer spline visualizer.
- **Built-in Audio Preview Player:** Floating glass dock supporting both 30-second CD-quality iTunes AAC previews and a pop-out YouTube embed stream.
- **BitChord Wrapped 2026 Story Experience:** Full-screen 6-slide Instagram-style story with progress bars, chronotype assessment, anthem playback, and a **Downloadable 1080×1920 Share Card PNG** (`html2canvas`).

---

## 🚀 How to Run Locally

Because BitChord Pulse uses standard ES Modules (`type="module"`), serve the folder using any local HTTP static server:

### Option A: Using `npx serve` (Node.js)
```bash
npx serve .
```
Then open `http://localhost:3000` in your web browser.

### Option B: Using VS Code Live Server
Right-click `index.html` in VS Code and select **"Open with Live Server"**.

---

## 🌐 How to Deploy for Free to GitHub Pages (`github.io`)

1. **Push this repository to GitHub:**
   ```bash
   git add .
   git commit -m "Initial commit of BitChord Pulse"
   git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
   git push -u origin main
   ```
2. **Enable GitHub Pages:**
   - In your GitHub repository, go to **Settings** → **Pages**.
   - Under **Build and deployment** → **Source**, select **Deploy from a branch**.
   - Select branch **`main`** (or `master`) and folder **`/ (root)`**, then click **Save**.
3. **Your site is live!** In ~1 minute, visit `https://<YOUR_USERNAME>.github.io/<YOUR_REPO>/`.

---

## 📂 Incremental Syncing & File Handling

- **Drag & Drop:** Drag any raw `bitchord-backup-*.json` directly anywhere onto the page.
- **Navigation Bar Button:** Click **"Update / Upload (.json)"** in the top navigation bar.
- **Sync Local File:** Click **"Sync Local"** to link your local backup using the browser File System Access API.
- **Demo Mode:** Click **"Load Built-in Demo Backup"** to instantly test with `./bitchord-backup.json`.
- **Export Merged Master:** Click **"Database"** in the navigation bar to download your combined, deduplicated master database anytime.

---

## 🛡️ Privacy & Data Sovereignty

All parsing, cleaning, cover art caching, and database storage happens **100% client-side inside your own browser (IndexedDB)**. No audio listening records or personal data are ever uploaded to any third-party server.

