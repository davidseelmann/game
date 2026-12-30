// 100% Procedural Canvas 2D End-Game Screenshot Share Card generator & share helpers.
// Zero external images so canvas.toBlob() is never tainted.

import { hexPolygonPoints, hexToPixel, SQRT3 } from './hex.js';
import { getTheme } from './config.js';

export const DEFAULT_SHARE_URL = 'https://davidseelmann.github.io/game/';

export function buildShareSummary({
  verdictTitle = 'HexClash',
  modeLabel = 'vs Easy',
  totalCells = 61,
  scores = { 1: 0, 2: 0 },
  numPlayers = 2,
  starsEarned = 0,
  ratingStars = 1,
  eloText = '',
  shareUrl = DEFAULT_SHARE_URL,
} = {}) {
  const starStr = ratingStars > 0 ? ` ${'⭐'.repeat(Math.min(3, ratingStars))}` : '';
  const scoreParts = [];
  for (let p = 1; p <= numPlayers; p++) {
    scoreParts.push(p === 1 ? `Me ${scores[p] || 0}` : `C${p - 1} ${scores[p] || 0}`);
  }
  const scoreLine = numPlayers === 2 ? `${scores[1] || 0} - ${scores[2] || 0}` : scoreParts.join(' | ');
  const parts = [
    `HexClash${starStr} — ${verdictTitle}`,
    `${scoreLine} (${modeLabel} • ${totalCells} Hex)`,
  ];
  if (eloText) parts.push(eloText);
  if (starsEarned > 0) parts.push(`+${starsEarned}⭐`);
  parts.push(shareUrl);
  return parts.join('\n');
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawHexPath(ctx, cx, cy, size, flatTop = false) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (flatTop ? 60 * i : 60 * i - 30);
    const px = cx + size * Math.cos(angle);
    const py = cy + size * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawFivePointStar(ctx, cx, cy, outerR, filled = true) {
  const innerR = outerR * 0.46;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  if (filled) {
    const g = ctx.createLinearGradient(cx, cy - outerR, cx, cy + outerR);
    g.addColorStop(0, '#FFF8A6');
    g.addColorStop(0.55, '#FFC824');
    g.addColorStop(1, '#D97E00');
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = 'rgba(20, 28, 48, 0.72)';
  }
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#12151F';
  ctx.stroke();

  if (filled) {
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.beginPath();
    ctx.ellipse(cx - outerR * 0.22, cy - outerR * 0.3, outerR * 0.2, outerR * 0.11, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawOutlinedText(ctx, text, x, y, { font, fill = '#FFFFFF', stroke = '#12151F', lineWidth = 8, align = 'center' } = {}) {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, x, y + 3);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/**
 * Renders a crisp 1080x1350 procedural end-game share poster onto `canvas`.
 */
export function renderMatchShareCanvas(canvas, {
  state,
  areasInfo,
  names = { 1: 'You', 2: 'Computer', 3: 'Computer 2' },
  verdictTitle = 'YOU WIN!',
  modeLabel = 'vs Easy',
  ratingStars = 1,
  starsEarned = 0,
  isNewBest = false,
  eloText = '',
  theme = null,
  shareUrl = DEFAULT_SHARE_URL,
} = {}) {
  if (!canvas || !state) return null;
  const th = theme || getTheme('toybox');
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const fontDisplay = '"Lilita One", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
  const fontBody = '"Nunito", -apple-system, BlinkMacSystemFont, sans-serif';

  // 1. Theme atmospheric backdrop
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.42, 80, W * 0.5, H * 0.5, H * 0.72);
  bg.addColorStop(0, th.bgTop);
  bg.addColorStop(0.55, th.bgMid);
  bg.addColorStop(1, th.bgDeep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Rotating-style sunburst rays
  ctx.save();
  ctx.translate(W * 0.5, H * 0.48);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
  for (let i = 0; i < 16; i++) {
    const a0 = (Math.PI * 2 * i) / 16;
    const a1 = a0 + Math.PI / 36;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a0) * 1100, Math.sin(a0) * 1100);
    ctx.lineTo(Math.cos(a1) * 1100, Math.sin(a1) * 1100);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Confetti accent dots
  const dotColors = [th.p1.confetti, th.p2.confetti, th.accentGold, '#FFFFFF'];
  for (let i = 0; i < 34; i++) {
    const px = ((i * 197 + 43) % W);
    const py = ((i * 313 + 71) % H);
    const r = 4 + (i % 4) * 2.5;
    ctx.globalAlpha = 0.25 + (i % 3) * 0.14;
    ctx.fillStyle = dotColors[i % dotColors.length];
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Frame border
  drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 44);
  ctx.lineWidth = 8;
  ctx.strokeStyle = th.accentGold;
  ctx.stroke();

  // 2. Top Brand Pill
  drawRoundedRect(ctx, W / 2 - 200, 62, 400, 74, 37);
  const pillGrad = ctx.createLinearGradient(0, 62, 0, 136);
  pillGrad.addColorStop(0, '#3C5480');
  pillGrad.addColorStop(1, '#1A2740');
  ctx.fillStyle = pillGrad;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#12151F';
  ctx.stroke();

  drawOutlinedText(ctx, `HEXCLASH  •  ${state.totalCells} HEX`, W / 2, 99, {
    font: `900 32px ${fontDisplay}`,
    fill: '#FFF39C',
    lineWidth: 6,
  });

  // 3. Verdict Title
  const titleGrad = ctx.createLinearGradient(0, 160, 0, 240);
  titleGrad.addColorStop(0, '#FFF8A6');
  titleGrad.addColorStop(0.55, '#FFC724');
  titleGrad.addColorStop(1, '#E58E00');
  drawOutlinedText(ctx, verdictTitle.toUpperCase(), W / 2, 198, {
    font: `900 84px ${fontDisplay}`,
    fill: titleGrad,
    lineWidth: 14,
  });

  // 4. 1-2-3 Glossy Golden Stars
  const starY = 286;
  drawFivePointStar(ctx, W / 2 - 92, starY + 12, 38, ratingStars >= 1);
  drawFivePointStar(ctx, W / 2, starY - 8, 48, ratingStars >= 2);
  drawFivePointStar(ctx, W / 2 + 92, starY + 12, 38, ratingStars >= 3);

  // Meta badges row (mode / elo / new best / stars)
  const badges = [];
  badges.push({ text: modeLabel, bg: '#2B426B', fg: '#E6F2FF' });
  if (eloText) badges.push({ text: eloText, bg: '#166D3B', fg: '#D9FFE8' });
  if (starsEarned > 0) badges.push({ text: `+${starsEarned} ★`, bg: '#B86B00', fg: '#FFF5B0' });
  if (isNewBest) badges.push({ text: 'NEW BEST!', bg: '#D92646', fg: '#FFF066' });

  ctx.font = `900 24px ${fontBody}`;
  const badgeWidths = badges.map((b) => Math.max(120, ctx.measureText(b.text).width + 38));
  const totalBadgesW = badgeWidths.reduce((a, b) => a + b, 0) + (badges.length - 1) * 14;
  let bx = (W - totalBadgesW) / 2;
  const by = 352;
  for (let i = 0; i < badges.length; i++) {
    const bw = badgeWidths[i];
    drawRoundedRect(ctx, bx, by, bw, 46, 23);
    ctx.fillStyle = badges[i].bg;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#12151F';
    ctx.stroke();
    ctx.fillStyle = badges[i].fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badges[i].text, bx + bw / 2, by + 23);
    bx += bw + 14;
  }

  // 5. Procedural Final Hex Board Snapshot
  const boardCenterX = W / 2;
  const boardCenterY = 708;
  const baseHexSize = state.radius === 3 ? 52 : state.radius === 5 ? 36 : 43;
  const drawSize = baseHexSize * 0.92;
  const tileDepth = 5.5;

  let maxX = 0;
  const posMap = new Map();
  for (const c of state.coords) {
    const p = hexToPixel(c.q, c.r, baseHexSize);
    posMap.set(c.key, { x: boardCenterX + p.x, y: boardCenterY + p.y });
    maxX = Math.max(maxX, Math.abs(p.x) + (SQRT3 / 2) * baseHexSize);
  }
  const trayR = maxX + baseHexSize * 0.85;
  const bedR = maxX + baseHexSize * 0.44;

  // Tray shadow + lip + body + gold rim + bed
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.52)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 18;
  drawHexPath(ctx, boardCenterX, boardCenterY + 14, trayR, true);
  ctx.fillStyle = '#0D1321';
  ctx.fill();
  ctx.restore();

  drawHexPath(ctx, boardCenterX, boardCenterY, trayR, true);
  const trayGrad = ctx.createLinearGradient(0, boardCenterY - trayR, 0, boardCenterY + trayR);
  trayGrad.addColorStop(0, th.trayStone[0]);
  trayGrad.addColorStop(0.55, th.trayStone[1]);
  trayGrad.addColorStop(1, th.trayStone[2]);
  ctx.fillStyle = trayGrad;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#111521';
  ctx.stroke();

  drawHexPath(ctx, boardCenterX, boardCenterY, trayR - 8, true);
  ctx.lineWidth = 5;
  ctx.strokeStyle = th.trayGold[1];
  ctx.stroke();

  drawHexPath(ctx, boardCenterX, boardCenterY, bedR, true);
  const bedGrad = ctx.createLinearGradient(0, boardCenterY - bedR, 0, boardCenterY + bedR);
  bedGrad.addColorStop(0, th.trayBed[0]);
  bedGrad.addColorStop(1, th.trayBed[1]);
  ctx.fillStyle = bedGrad;
  ctx.fill();

  const teamPal = (owner) => (owner === 1 ? th.p1 : owner === 2 ? th.p2 : th.p3);
  const blockedPal = {
    depth: '#0F1420',
    grad: ['#515E78', '#30394D', '#1C2230'],
    stroke: '#0C1019',
  };

  // Tile depths
  for (const [key, owner] of state.cells.entries()) {
    const pos = posMap.get(key);
    if (!pos) continue;
    drawHexPath(ctx, pos.x, pos.y + tileDepth, drawSize, false);
    if (owner === -1) ctx.fillStyle = blockedPal.depth;
    else ctx.fillStyle = owner ? teamPal(owner).depth : th.emptyDepth;
    ctx.fill();
  }

  // Tile faces
  for (const [key, owner] of state.cells.entries()) {
    const pos = posMap.get(key);
    if (!pos) continue;
    drawHexPath(ctx, pos.x, pos.y, drawSize, false);
    const cols = owner === -1 ? blockedPal.grad : (owner ? teamPal(owner).grad : th.emptyTile);
    const g = ctx.createLinearGradient(pos.x, pos.y - drawSize, pos.x, pos.y + drawSize);
    g.addColorStop(0, cols[0]);
    g.addColorStop(0.52, cols[1]);
    g.addColorStop(1, cols[2]);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = owner === -1 ? blockedPal.stroke : (owner ? teamPal(owner).stroke : th.emptyStroke);
    ctx.stroke();
  }

  // Seamless links between same-owner neighbors (and adjacent blocked rock clusters)
  const drawnPairs = new Set();
  ctx.lineCap = 'round';
  for (const [key, owner] of state.cells.entries()) {
    if (owner === null) continue;
    const pA = posMap.get(key);
    const neighbors = state.neighborMap.get(key) || [];
    ctx.strokeStyle = owner === -1 ? blockedPal.grad[1] : teamPal(owner).grad[1];
    ctx.lineWidth = owner === -1 ? drawSize * 0.88 : drawSize * 0.96;
    for (const nk of neighbors) {
      if (state.cells.get(nk) !== owner) continue;
      const id = key < nk ? `${key}|${nk}` : `${nk}|${key}`;
      if (drawnPairs.has(id)) continue;
      drawnPairs.add(id);
      const pB = posMap.get(nk);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }
  }

  // Inner hex outlines + gloss (and rock facet emblem on blocked tiles)
  for (const [key, owner] of state.cells.entries()) {
    if (owner === null) continue;
    const pos = posMap.get(key);
    if (owner === -1) {
      const r = drawSize * 0.48;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - r);
      ctx.lineTo(pos.x + r * 0.86, pos.y - r * 0.2);
      ctx.lineTo(pos.x + r * 0.55, pos.y + r * 0.78);
      ctx.lineTo(pos.x - r * 0.65, pos.y + r * 0.72);
      ctx.lineTo(pos.x - r * 0.88, pos.y - r * 0.15);
      ctx.closePath();
      ctx.fillStyle = '#242B3C';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#0D111A';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - r);
      ctx.lineTo(pos.x + r * 0.86, pos.y - r * 0.2);
      ctx.lineTo(pos.x, pos.y + r * 0.08);
      ctx.lineTo(pos.x - r * 0.88, pos.y - r * 0.15);
      ctx.closePath();
      ctx.fillStyle = 'rgba(130, 148, 180, 0.45)';
      ctx.fill();
      continue;
    }
    drawHexPath(ctx, pos.x, pos.y, baseHexSize * 0.96, false);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.stroke();
  }

  // Compute collision-free area badge positions first so seed markers never collide underneath.
  const badgePlacements = [];
  const badgeCoveredKeys = new Set();
  if (areasInfo && Array.isArray(areasInfo.areas)) {
    for (const area of areasInfo.areas) {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      const nonSeed = [];
      for (const k of area.cells || []) {
        const p = posMap.get(k);
        if (!p) continue;
        sumX += p.x;
        sumY += p.y;
        count += 1;
        if (!state.seedKeys.has(k)) nonSeed.push(k);
      }
      let badgeKey = area.labelKey;
      if (count > 0) {
        const avgX = sumX / count;
        const avgY = sumY / count;
        const pool = nonSeed.length > 0 ? nonSeed : area.cells;
        let bestDistSq = Infinity;
        for (const k of pool) {
          const p = posMap.get(k);
          if (!p) continue;
          const dSq = (p.x - avgX) * (p.x - avgX) + (p.y - avgY) * (p.y - avgY);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            badgeKey = k;
          }
        }
      }
      if (!badgeKey || !posMap.has(badgeKey)) continue;
      badgePlacements.push({ area, badgeKey });
      badgeCoveredKeys.add(badgeKey);
    }
  }

  // Tactile recessed hex-core seed emblems
  const wellR = Math.max(9.5, drawSize * 0.34);
  const coreR = wellR * 0.68;
  for (const key of state.seedKeys) {
    if (badgeCoveredKeys.has(key)) continue;
    const owner = state.cells.get(key);
    if (!owner) continue;
    const pos = posMap.get(key);
    if (!pos) continue;
    const pal = teamPal(owner);

    // Recessed outer socket
    drawHexPath(ctx, pos.x, pos.y, wellR, false);
    ctx.fillStyle = 'rgba(8, 12, 22, 0.38)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.stroke();

    // Inner beveled hex core
    drawHexPath(ctx, pos.x, pos.y, coreR, false);
    const cg = ctx.createLinearGradient(pos.x, pos.y - coreR, pos.x, pos.y + coreR);
    cg.addColorStop(0, pal.gem[0]);
    cg.addColorStop(0.55, pal.gem[1]);
    cg.addColorStop(1, pal.gem[2]);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = pal.depth;
    ctx.stroke();

    // Specular highlight dot
    ctx.beginPath();
    ctx.arc(pos.x - coreR * 0.24, pos.y - coreR * 0.34, Math.max(1.8, coreR * 0.18), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
  }

  // Area size badges centered cleanly on collision-free tiles
  for (const { area, badgeKey } of badgePlacements) {
    const pos = posMap.get(badgeKey);
    if (!pos) continue;
    const r = String(area.size).length >= 2 ? 19 : 16.5;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = teamPal(area.owner).badge[1];
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    drawOutlinedText(ctx, String(area.size), pos.x, pos.y + 1, {
      font: `900 18px ${fontDisplay}`,
      fill: '#FFFFFF',
      lineWidth: 3.5,
    });
  }

  // 6. Player Score Cards at bottom
  const n = state.numPlayers || 2;
  const cardGap = 24;
  const cardsAreaW = W - 120;
  const cardW = (cardsAreaW - cardGap * (n - 1)) / n;
  const cardY = 1042;
  const cardH = 166;

  for (let p = 1; p <= n; p++) {
    const cx = 60 + (p - 1) * (cardW + cardGap);
    const pal = teamPal(p);
    const isWinner = state.winner === p;

    drawRoundedRect(ctx, cx, cardY, cardW, cardH, 28);
    const cg = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
    cg.addColorStop(0, pal.grad[0]);
    cg.addColorStop(0.55, pal.grad[1]);
    cg.addColorStop(1, pal.grad[2]);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.lineWidth = isWinner ? 8 : 5;
    ctx.strokeStyle = isWinner ? '#FFF066' : '#12151F';
    ctx.stroke();

    // Gloss highlight
    drawRoundedRect(ctx, cx + 10, cardY + 8, cardW - 20, 40, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();

    const label = `${names[p] || `P${p}`}${isWinner ? ' 👑' : ''}`;
    drawOutlinedText(ctx, label, cx + cardW / 2, cardY + 38, {
      font: `900 ${n === 3 ? 28 : 34}px ${fontDisplay}`,
      fill: '#FFFFFF',
      lineWidth: 6,
    });

    drawOutlinedText(ctx, String(state.scores[p] || 0), cx + cardW / 2, cardY + 106, {
      font: `900 74px ${fontDisplay}`,
      fill: '#FFF8A6',
      lineWidth: 10,
    });
  }

  // 7. Footer call-to-action bar
  ctx.font = `800 24px ${fontBody}`;
  ctx.fillStyle = 'rgba(255, 245, 210, 0.9)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${state.stats.expansions} Expansions  •  ${state.stats.merges} Merges  •  ${state.round} Rounds`,
    W / 2,
    1244
  );

  const cleanUrl = shareUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  drawOutlinedText(ctx, `PLAY FREE AT  ${cleanUrl}`, W / 2, 1288, {
    font: `900 26px ${fontDisplay}`,
    fill: '#7BF0FF',
    lineWidth: 5,
  });

  // Unused helper reference guard kept clean via hexPolygonPoints export awareness
  void hexPolygonPoints;

  return canvas;
}

export function canvasToBlob(canvas, type = 'image/png') {
  return new Promise((resolve) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), type);
  });
}

export async function downloadMatchCard(canvas, filename = 'hexclash-match.png') {
  const blob = await canvasToBlob(canvas);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function copyMatchCard(canvas, summaryText, shareUrl = DEFAULT_SHARE_URL) {
  const blob = await canvasToBlob(canvas);
  try {
    if (
      blob &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof window !== 'undefined' &&
      typeof window.ClipboardItem === 'function'
    ) {
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
      return { ok: true, mode: 'image' };
    }
  } catch {
    // Fallback to text copy below
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(summaryText || shareUrl);
      return { ok: true, mode: 'text' };
    }
  } catch {
    // ignore
  }
  return { ok: false, mode: 'none' };
}

export async function shareMatchCard(canvas, summaryText, shareUrl = DEFAULT_SHARE_URL) {
  const blob = await canvasToBlob(canvas);
  if (
    blob &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const file = new File([blob], 'hexclash-match.png', { type: 'image/png' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'HexClash Match Result',
          text: summaryText,
          url: shareUrl,
        });
        return { ok: true, method: 'native-file' };
      }
      await navigator.share({
        title: 'HexClash Match Result',
        text: summaryText,
        url: shareUrl,
      });
      return { ok: true, method: 'native-text' };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, method: 'cancelled' };
      }
    }
  }

  const downloaded = await downloadMatchCard(canvas);
  if (downloaded) return { ok: true, method: 'download' };
  return { ok: false, method: 'none' };
}
