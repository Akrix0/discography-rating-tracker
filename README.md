# Universal Discography & Rating Tracker

A modern web application for collecting discographies of any music artist, independently rating tracks and releases, keeping encrypted notes, and interacting socially with friends.

Built with **React + TypeScript + Vite + Tailwind CSS** (frontend) and **Express + libSQL / Turso** (backend), featuring **UA / EN** localization, **light / dark** themes, **PWA** support, and full responsiveness (`360px+` to desktop).

---

## Key Features

### Music Library & Rating
- **Clean start & 1-click import**: add any artist by name or Spotify link (`https://open.spotify.com/artist/...`), or rate standalone tracks without importing a full discography.
- **Hybrid discography search**: combines **Spotify API**, **MusicBrainz**, **Deezer**, **Apple/iTunes**, and **Wikidata** for accurate release, cover art, and tracklist collection (with multi-disc album support and duplicate / alternate-version filtering).
- **Two rating levels (0–100)**:
  - Compact single-row tracklist with drag-and-drop reordering for tracks sharing the same score, "Best track of release" medals, and rating timestamps (`rated_at`).
  - Album/EP/single ratings, individual or bulk release hiding, and a toggle to hide `Sped Up / Live / Remix / Deluxe` editions.
- **Hybrid player**: playback via **YouTube** or **Spotify Web Playback SDK** directly inside the app.

### Social Features & Privacy
- **Profiles & friends (`/friends`, `/users/:slug`)**: transliterated slug URLs, user search, followers, mutual friends, and rating comparisons.
- **Comments & 74 Apple emojis**: rating discussions with nested replies and Telegram-style reactions (1-to-1 + recent emojis).
- **Real-time messenger (`/chat`)** powered by **WebSockets** and **SSE notifications** for follows, comments, reactions, and messages.
- **Privacy & encryption**: visibility controls (`everyone`, `friends`, `only me`, allowlist) for ratings, notes, and connections; notes are encrypted on the server (`AES-256-GCM`).
- **Avatars via Cloudinary**: interactive square crop + zoom on the client and automatic optimization on the server.

### Security & Admin Panel (`/admin`)
- Protected `HttpOnly` cookie sessions, CSRF/CORS protection, rate-limiting, and CSP headers (`Helmet`).
- **Env-only admin access with a second password**: admin privileges are granted exclusively via environment variables (`ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`), and the panel itself is gated behind a separate password prompt (`dtr_admin_unlock`).
- **Analytics & activity**: online visitors, 24h/7d/30d stats, clickable user profiles, a filterable recent activity feed, and individual user history.

---

## Local Setup

### 1. Install dependencies
```powershell
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and fill in the required keys:
- `SESSION_SECRET`, `ENCRYPTION_KEY` — secrets for sessions and note encryption;
- `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` — optional (falls back to a local SQLite DB in `data/` when omitted);
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` — optional for avatar uploads;
- `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` — optional for `/admin` access.

### 3. Development mode
```powershell
npm run dev
```
- Frontend: [http://localhost:5173](http://localhost:5173)
- API / WebSocket: [http://localhost:3001](http://localhost:3001)

### 4. Production build
```powershell
npm run build
npm start
```
The application will be available at [http://localhost:3001](http://localhost:3001).
