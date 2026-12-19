// ============================================================================
// Standard Chess Opening Book Prefix Matcher (SAN-based, Zero-Dependency)
// ============================================================================

const OPENING_LINES = [
  // 1. e4 openings
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7',
  'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4',
  'e4 e5 Nf3 Nc6 Bb5 f5',
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3',
  'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5',
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6',
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5',
  'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4',
  'e4 e5 Nf3 Nc6 Nc3 Nf6 d4 exd4',
  'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4',
  'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6',
  'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4',
  'e4 e5 Nc3 Nf6 Bc4 Nxe4',
  'e4 e5 Nc3 Nc6 Bc4 Nf6 d3',
  'e4 e5 f4 exf4 Nf3 g5',
  'e4 e5 f4 d5 exd5 exf4',
  'e4 e5 Bc4 Nf6 d3 Nc6 Nf3',
  'e4 e5 d4 exd4 Qxd4 Nc6',
  // Sicilian Defense
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6',
  'e4 c5 Nf3 d6 Bb5+ Bd7 Bxd7+ Qxd7',
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5',
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6',
  'e4 c5 Nf3 Nc6 Bb5 g6 O-O Bg7',
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6',
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6',
  'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4',
  'e4 c5 c3 d5 exd5 Qxd5 d4',
  'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7',
  'e4 c5 Nc3 d6 f4 Nc6 Nf3',
  'e4 c5 d4 cxd4 c3 dxc3 Nxc3',
  'e4 c5 f4 d5 exd5 Nf6',
  // French Defense
  'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7',
  'e4 e6 d4 d5 Nc3 Bb4 e5 c5',
  'e4 e6 d4 d5 Nd2 c5 exd5 exd5',
  'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7',
  'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3',
  'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6',
  // Caro-Kann Defense
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5',
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7',
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6',
  'e4 c6 d4 d5 e5 c5',
  'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6',
  'e4 c6 d4 d5 exd5 cxd5 c4 Nf6',
  'e4 c6 Nf3 d5 Nc3 Bg4',
  // Scandinavian, Pirc, Modern, Alekhine, Owen
  'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6',
  'e4 d5 exd5 Nf6 d4 Nxd5 Nf3',
  'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7',
  'e4 d6 d4 Nf6 Nc3 g6 f4 Bg7',
  'e4 g6 d4 Bg7 Nc3 d6',
  'e4 Nf6 e5 Nd5 d4 d6 Nf3',
  'e4 b6 d4 Bb7 Bd3',
  // 1. d4 openings (Queen's Gambit, Slav, London, Jobava, Colle, Trompowsky)
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7',
  'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5',
  'd4 d5 c4 e6 Nf3 Nf6 g3 Be7 Bg2',
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4',
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6',
  'd4 d5 c4 c6 cxd5 cxd5 Nc3 Nf6',
  'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4',
  'd4 d5 c4 dxc4 e4',
  'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6',
  'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6',
  'd4 d5 Bf4 c5 e3 Nc6 c3',
  'd4 d5 Nf3 Nf6 Bf4 c5 e3 Nc6',
  'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5',
  'd4 d5 Nc3 Nf6 Bf4 e6 e3',
  'd4 d5 Nc3 Nf6 Bf4 c5 e3',
  'd4 d5 e4 dxe4 Nc3 Nf6 f3',
  // Indian Defenses (KID, Nimzo, QID, Grünfeld, Benoni, Dutch)
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O',
  'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4',
  'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3',
  'd4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O',
  'd4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2',
  'd4 Nf6 c4 e6 Nf3 d5 g3 Be7 Bg2',
  'd4 Nf6 c4 e6 Nf3 Bb4+ Bd2',
  'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5',
  'd4 Nf6 c4 c5 d5 b5',
  'd4 Nf6 Nf3 g6 Bf4 Bg7 e3 O-O',
  'd4 Nf6 Nf3 d5 Bf4 c5 e3',
  'd4 Nf6 Nf3 e6 Bf4 b6 e3',
  'd4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O',
  'd4 Nf6 Bf4 d5 e3 c5 c3',
  'd4 Nf6 Bg5 Ne4 Bf4 d5',
  'd4 Nf6 Nc3 d5 Bf4 e6 e3',
  'd4 f5 g3 Nf6 Bg2 e6 Nf3',
  'd4 f5 c4 Nf6 Nc3 e6',
  'd4 e6 c4 Nf6 Nf3 d5',
  'd4 e6 Nf3 Nf6 Bf4 c5',
  // Flank openings (English, Réti, King's Indian Attack, Nimzo-Larsen, Bird)
  'c4 e5 Nc3 Nf6 Nf3 Nc6 g3',
  'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7',
  'c4 Nf6 Nc3 e6 e4 d5',
  'c4 Nf6 Nc3 g6 g3 Bg7 Bg2 O-O',
  'c4 e6 Nf3 d5 g3 Nf6 Bg2',
  'Nf3 d5 g3 Nf6 Bg2 e6 O-O',
  'Nf3 d5 c4 d4 b4',
  'Nf3 Nf6 g3 g6 Bg2 Bg7 O-O O-O',
  'Nf3 Nf6 c4 g6 Nc3 Bg7 e4 d6',
  'g3 d5 Bg2 Nf6 Nf3 e6 O-O',
  'b3 e5 Bb2 Nc6 e3 Nf6',
  'f4 d5 Nf3 Nf6 e3 g6'
];

const BOOK_PREFIXES = new Set();
for (const line of OPENING_LINES) {
  const moves = line.trim().split(/\s+/);
  let prefix = '';
  for (let i = 0; i < moves.length; i++) {
    prefix = i === 0 ? moves[i] : `${prefix} ${moves[i]}`;
    BOOK_PREFIXES.add(prefix);
  }
}

/**
 * Returns the last consecutive 1-based ply index (0..positions.length-1)
 * that stays inside standard opening book theory.
 */
export function getBookPlyDepth(positions) {
  if (!Array.isArray(positions) || positions.length < 2) return 0;
  let prefix = '';
  let lastBookPly = 0;
  for (let i = 1; i < positions.length; i++) {
    const san = String(positions[i]?.san || '').replace(/[+#!?]+$/g, '');
    if (!san) break;
    prefix = i === 1 ? san : `${prefix} ${san}`;
    if (BOOK_PREFIXES.has(prefix)) {
      lastBookPly = i;
    } else {
      break;
    }
  }
  return lastBookPly;
}

const mastersFenCache = new Map(); // normalizedFen -> boolean
const MASTERS_MIN_GAMES = 5;

function normalizeFenKey(fen) {
  if (!fen || typeof fen !== 'string') return '';
  return fen.split(' ').slice(0, 4).join(' ');
}

async function isFenInMastersBook(fen) {
  const key = normalizeFenKey(fen);
  if (!key) return false;
  if (mastersFenCache.has(key)) {
    return mastersFenCache.get(key);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&topGames=0&moves=0`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const total = (Number(data.white) || 0) + (Number(data.draws) || 0) + (Number(data.black) || 0);
    const inBook = total >= MASTERS_MIN_GAMES;
    mastersFenCache.set(key, inBook);
    return inBook;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * On-demand binary search against Lichess Masters Explorer (<= 4 tiny requests)
 * to detect the exact last book ply across all openings & transpositions.
 * Falls back cleanly to the local opening book when offline.
 */
export async function detectBookPlyDepthAsync(positions, maxBookPly = 16) {
  const localDepth = getBookPlyDepth(positions);
  if (!Array.isArray(positions) || positions.length < 2) return localDepth;

  let lo = 1;
  let hi = Math.min(positions.length - 1, maxBookPly);
  let best = 0;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const fen = positions[mid]?.fen;
    if (!fen) break;
    const inBook = await isFenInMastersBook(fen);
    if (inBook === null) {
      // Network/rate-limit error — fall back cleanly to local book
      return Math.max(localDepth, best);
    }
    if (inBook) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return Math.max(localDepth, best);
}
