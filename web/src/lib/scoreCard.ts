import { answerText } from './category';
import type { GuessResult } from './api';
import { appUrl, distanceEmoji, km, pts, worldKm } from './format';
import { t } from './i18n';
import type { Lang } from './i18n';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function rankLabel(pct: number, lang: Lang): string {
  const s = t(lang);
  if (pct >= 85) return s.rankLegend;
  if (pct >= 68) return s.rankSharp;
  if (pct >= 48) return s.rankSolid;
  if (pct >= 28) return s.rankWarm;
  return s.rankNew;
}

export function tierColor(distanceKm: number): string {
  if (distanceKm <= 350) return '#6cb928';
  if (distanceKm <= 1200) return '#f0b429';
  if (distanceKm <= 3000) return '#e67e22';
  return '#ec4f55';
}

export interface ScoreCardPayload {
  title: string;
  dateKey?: string;
  history: GuessResult[];
  score: number;
  max: number;
  streakCount: number;
  nickname: string;
  challengeCode?: string | null;
  showDetails?: boolean;
  lang: Lang;
}

export function buildTextScoreCard(p: ScoreCardPayload): string {
  const s = t(p.lang);
  const showDetails = p.showDetails !== false;
  const pct = Math.round((p.score / Math.max(1, p.max)) * 100);
  const avg = p.history.reduce((a, r) => a + r.distanceKm, 0) / Math.max(1, p.history.length);
  const squares = p.history.map((r) => distanceEmoji(worldKm(r))).join('');
  const metaLine = p.lang === 'en' ? `${pct}% · ${rankLabel(pct, p.lang)}` : `%${pct} · ${rankLabel(pct, p.lang)}`;
  const link = p.challengeCode
    ? appUrl(`/play/challenge/${p.challengeCode}`)
    : appUrl();

  const lines = [
    `Pin Person · ${p.title}${p.streakCount > 0 ? ` · 🔥 ${p.streakCount}` : ''}`,
    `${pts(p.score, p.lang)} / ${pts(p.max, p.lang)} (${metaLine})`,
    `${squares}  ${s.avgError}: ${km(avg, p.lang)}`,
    '',
    ...p.history.map((r, idx) => {
      const em = r.timedOut ? '⏰' : distanceEmoji(worldKm(r));
      const d = r.timedOut ? s.timeExpired : km(r.distanceKm, p.lang);
      const sc = `+${pts(r.score, p.lang)}`;
      if (showDetails) {
        return `${idx + 1}. ${em} ${r.answer.name} (${answerText(r.answer, p.lang)}) — ${d} (${sc})`;
      }
      return `${idx + 1}. ${em} ${d} (${sc})`;
    }),
    '',
    p.challengeCode ? `${s.shareCardCta} ${s.codeLabel}: ${p.challengeCode}` : s.shareCardFallbackCta,
    link,
  ];
  return lines.join('\n');
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(out + '…').width > maxW) {
    out = out.slice(0, -1);
  }
  return out + '…';
}

export async function renderScoreCardBlob(p: ScoreCardPayload): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  await document.fonts?.ready;

  const showDetails = p.showDetails !== false;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const s = t(p.lang);
  const pct = Math.round((p.score / Math.max(1, p.max)) * 100);
  const avg = p.history.reduce((a, r) => a + r.distanceKm, 0) / Math.max(1, p.history.length);
  const best = Math.min(...p.history.map((r) => r.distanceKm));

  // Background navy + subtle bordo glow + cartographic grid
  ctx.fillStyle = '#14142b';
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.82, H * 0.14, 40, W * 0.82, H * 0.14, 580);
  glow.addColorStop(0, 'rgba(168, 28, 58, 0.42)');
  glow.addColorStop(1, 'rgba(20, 20, 43, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(W * 0.16, H * 0.84, 20, W * 0.16, H * 0.84, 460);
  glow2.addColorStop(0, 'rgba(108, 185, 40, 0.14)');
  glow2.addColorStop(1, 'rgba(20, 20, 43, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(168, 166, 224, 0.055)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < W; x += 60) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 60) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // Brand logo mark
  roundRect(ctx, 76, 76, 62, 62, 16);
  ctx.fillStyle = '#a81c3a';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(107, 102, 15, Math.PI, 0, false);
  ctx.lineTo(107, 127);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#a81c3a';
  ctx.beginPath();
  ctx.arc(107, 102, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px "Bricolage Grotesque", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('Face', 156, 108);
  const faceW = ctx.measureText('Face').width;
  ctx.fillStyle = '#e03a5b';
  ctx.fillText('Guessr', 156 + faceW, 108);

  // Title pill top-right
  const pillText = p.title;
  ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
  const pw = ctx.measureText(pillText).width + 48;
  roundRect(ctx, W - 76 - pw, 82, pw, 50, 25);
  ctx.fillStyle = '#1b1b3a';
  ctx.fill();
  ctx.strokeStyle = '#36366b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#e03a5b';
  ctx.textAlign = 'center';
  ctx.fillText(pillText, W - 76 - pw / 2, 108);
  ctx.textAlign = 'left';

  // Hero score card panel
  roundRect(ctx, 76, 178, W - 152, 326, 34);
  ctx.fillStyle = '#1b1b3a';
  ctx.fill();
  ctx.strokeStyle = '#36366b';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#a8a6e0';
  ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${p.nickname} · ${rankLabel(pct, p.lang)}`.toUpperCase(), 124, 232);

  ctx.fillStyle = '#e03a5b';
  ctx.font = '800 128px "Bricolage Grotesque", system-ui, sans-serif';
  ctx.fillText(pts(p.score, p.lang), 120, 336);
  const scoreW = ctx.measureText(pts(p.score, p.lang)).width;
  ctx.fillStyle = '#7776b4';
  ctx.font = '700 40px "Bricolage Grotesque", system-ui, sans-serif';
  ctx.fillText(`/ ${pts(p.max, p.lang)}`, 140 + scoreW, 354);

  // Progress bar inside card
  const barX = 124;
  const barY = 416;
  const barW = W - 248;
  roundRect(ctx, barX, barY, barW, 18, 9);
  ctx.fillStyle = '#262650';
  ctx.fill();
  const fillW = Math.max(18, (barW * Math.min(100, Math.max(0, pct))) / 100);
  roundRect(ctx, barX, barY, fillW, 18, 9);
  const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  grad.addColorStop(0, '#a81c3a');
  grad.addColorStop(1, '#e03a5b');
  ctx.fillStyle = grad;
  ctx.fill();

  // Mini stat row inside hero card
  ctx.fillStyle = '#a8a6e0';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const accStr = p.lang === 'en' ? `${pct}% ${s.accuracy}` : `%${pct} ${s.accuracy}`;
  ctx.fillText(`${accStr}   ·   ${s.avgError}: ${km(avg, p.lang)}   ·   ${s.bestRound}: ${km(best, p.lang)}`, 124, 468);

  // 5-round breakdown
  let ry = 548;
  ctx.fillStyle = '#7776b4';
  ctx.font = '800 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText((showDetails ? s.detailsCardHead : s.noSpoilersTag).toUpperCase(), 84, ry);
  ry += 34;

  for (let i = 0; i < p.history.length; i++) {
    const r = p.history[i];
    const ratio = Math.max(0.04, Math.min(1, r.baseScore / 5000));
    const col = tierColor(worldKm(r));

    roundRect(ctx, 76, ry, W - 152, 108, 22);
    ctx.fillStyle = '#1b1b3a';
    ctx.fill();
    ctx.strokeStyle = '#2d2d5c';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Round badge
    roundRect(ctx, 100, ry + 26, 56, 56, 15);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.fillStyle = '#14142b';
    ctx.font = '800 28px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${i + 1}`, 128, ry + 55);
    ctx.textAlign = 'left';

    const distLabel = r.timedOut ? s.timeExpired : km(r.distanceKm, p.lang);
    if (showDetails) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 28px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.fillText(fitText(ctx, r.answer.name, 590), 180, ry + 32);

      ctx.fillStyle = '#a8a6e0';
      ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(
        fitText(ctx, `${answerText(r.answer, p.lang)}  ·  ${distLabel}`, 590),
        180,
        ry + 62,
      );
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 30px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.fillText(distLabel, 180, ry + 42);
    }

    const trackX = 180;
    const trackY = showDetails ? ry + 84 : ry + 72;
    const trackW = 560;
    roundRect(ctx, trackX, trackY, trackW, 11, 6);
    ctx.fillStyle = '#262650';
    ctx.fill();
    roundRect(ctx, trackX, trackY, Math.max(12, trackW * ratio), 11, 6);
    ctx.fillStyle = col;
    ctx.fill();

    // Points right-aligned
    ctx.fillStyle = '#e03a5b';
    ctx.font = '800 34px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`+${pts(r.score, p.lang)}`, W - 108, ry + 54);
    ctx.textAlign = 'left';

    ry += 124;
  }

  // Footer CTA
  const footY = H - 96;
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 29px "Bricolage Grotesque", system-ui, sans-serif';
  ctx.fillText(p.challengeCode ? `${s.shareCardCta}  (${s.codeLabel}: ${p.challengeCode})` : s.shareCardFallbackCta, 76, footY);

  ctx.fillStyle = '#7776b4';
  ctx.font = '700 23px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(window.location.host + (p.dateKey ? ` · ${p.dateKey}` : ''), 76, footY + 40);

  if (p.streakCount > 0) {
    const st = `🔥 ${s.shareStreak(p.streakCount)}`;
    ctx.font = '800 23px "Plus Jakarta Sans", system-ui, sans-serif';
    const sw = ctx.measureText(st).width + 40;
    roundRect(ctx, W - 76 - sw, footY - 8, sw, 48, 24);
    ctx.fillStyle = '#a81c3a';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(st, W - 76 - sw / 2, footY + 17);
    ctx.textAlign = 'left';
  }

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
