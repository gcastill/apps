# Chess Stats Hub

Unified chess analytics dashboard across **Chess.com** and **Lichess** with persistent incremental sync, ELO delta & W/D/L graphs, Activity & Net ELO Calendar Heatmap, Game Length & Phase Insights, Opening Leak Finder, interactive drill-down drawers, and a **Visual Move-by-Move Board Control (Attacked Squares) Game Analyzer**.

## Project Structure

```text
chess-stats-hub/
├── .gitignore
├── package.json
├── README.md
├── index.html             # Main application layout & Chessground CSS
└── src/
    ├── styles.css         # Theme, Chessground board skins, eval bar & heatmap styling
    └── js/
        ├── app.js         # Entry point, tab orchestration & global event bindings
        ├── state.js       # Shared app state, localStorage prefs & IndexedDB cache
        ├── utils.js       # Helpers, filtering, ELO delta computation & CSV export
        ├── api.js         # Chess.com & Lichess fetchers, PGN import & incremental sync
        ├── drilldown.js   # Interactive Game History drill-down drawer
        ├── charts.js      # Overview charts, calendar heatmap & WDL drag-to-zoom
        ├── views.js       # Accounts strip, Openings, Time & Tilt, and Game Log views
        ├── analyzer.js    # chess.js-powered PGN/FEN parser, captures & attack engine
        ├── engine.js      # Client-side Stockfish UCI Web Worker (MultiPV=3)
        └── analyzer-ui.js # Chessground SVG board, attack arrows, eval bar & move table
```

## How to Run Locally

Because the modular version uses native ES Modules (`<script type="module">`), serve the folder with any static HTTP server (opening `index.html` directly via `file://` is blocked by browser CORS for ES modules):

### Option 1 — Python (no install needed)
```bash
cd chess-stats-hub
python3 -m http.server 8000
```
Then open **http://localhost:8000** in your browser.

### Option 2 — Node.js / npx
```bash
cd chess-stats-hub
npm run dev
```
Then open **http://localhost:8000** in your browser.

## Initialize Git & Push to GitHub

```bash
cd chess-stats-hub
git init
git add .
git commit -m "Initial commit: Chess Stats Hub with visual square-attack analyzer"
git branch -M main
git remote add origin https://github.com/<your-username>/chess-stats-hub.git
git push -u origin main
```

## Optional: Free Hosting on GitHub Pages

1. Push the repository to GitHub (steps above).
2. In your GitHub repo, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Your app will be live at `https://<your-username>.github.io/chess-stats-hub/` (with persistent IndexedDB caching across sessions).
