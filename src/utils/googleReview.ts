import QRCode from 'qrcode';
import type { AccentTheme, GoogleReviewConfig } from '../types';

export const DEFAULT_GOOGLE_REVIEW_HEADLINE = 'Enjoyed your visit?';
export const DEFAULT_GOOGLE_REVIEW_SUBHEADLINE =
  'Scan the QR code to leave us a quick Google Review.';

export function createEmptyGoogleReviewConfig(venueName = ''): GoogleReviewConfig {
  return {
    connected: false,
    sourceMode: 'manual',
    businessName: venueName,
    placeId: '',
    formattedAddress: '',
    reviewUrl: '',
    connectedGoogleEmail: '',
    headline: DEFAULT_GOOGLE_REVIEW_HEADLINE,
    subheadline: DEFAULT_GOOGLE_REVIEW_SUBHEADLINE,
    posterMediaUrl: '',
    posterMediaAssetId: '',
    linkedPromotionId: '',
    updatedAt: '',
  };
}

export function buildWriteReviewUrl(placeId: string): string {
  const clean = placeId.trim();
  if (!clean) return '';
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(clean)}`;
}

export interface ParsedGoogleReviewInput {
  ok: boolean;
  reviewUrl: string;
  placeId: string;
  error?: string;
}

/**
 * Accepts a direct Google review URL (g.page/r/.../review, writereview?placeid=...),
 * a Google Maps share URL containing a placeId, or a raw Google Place ID (ChIJ...).
 */
export function parseGoogleReviewInput(rawInput: string): ParsedGoogleReviewInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      reviewUrl: '',
      placeId: '',
      error: 'Enter a Google review link or Google Place ID.',
    };
  }

  // Raw Place ID (no whitespace, slashes, dots, or colons)
  if (!/[./:\s?]/.test(trimmed) && /^[a-zA-Z0-9_-]{12,160}$/.test(trimmed)) {
    return {
      ok: true,
      reviewUrl: buildWriteReviewUrl(trimmed),
      placeId: trimmed,
    };
  }

  const candidateUrl =
    /^https?:\/\//i.test(trimmed)
      ? trimmed
      : /^(www\.)?(g\.page|search\.google\.com|maps\.google\.com|google\.com\/maps|maps\.app\.goo\.gl)/i.test(
            trimmed
          )
        ? `https://${trimmed}`
        : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return {
      ok: false,
      reviewUrl: '',
      placeId: '',
      error:
        'Please enter a valid https:// Google review link (such as g.page/r/.../review) or a Google Place ID.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      reviewUrl: '',
      placeId: '',
      error: 'Review links must use https:// or http://.',
    };
  }

  const queryPlaceId =
    parsed.searchParams.get('placeid') ||
    parsed.searchParams.get('place_id') ||
    parsed.searchParams.get('query_place_id') ||
    '';

  const bangPlaceMatch = candidateUrl.match(/!1s(ChIJ[a-zA-Z0-9_-]+)/);
  const extractedPlaceId = (queryPlaceId || bangPlaceMatch?.[1] || '').trim().slice(0, 160);

  if (
    extractedPlaceId &&
    !parsed.pathname.includes('/local/writereview') &&
    !parsed.hostname.includes('g.page')
  ) {
    return {
      ok: true,
      reviewUrl: buildWriteReviewUrl(extractedPlaceId),
      placeId: extractedPlaceId,
    };
  }

  return {
    ok: true,
    reviewUrl: parsed.toString().slice(0, 500),
    placeId: extractedPlaceId,
  };
}

export async function generateQrDataUrl(url: string, size = 320): Promise<string> {
  if (!url.trim()) return '';
  return QRCode.toDataURL(url.trim(), {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

const POSTER_THEME_COLORS: Record<
  AccentTheme,
  { glow: string; accent: string; accentSoft: string; badgeText: string }
> = {
  amber: {
    glow: 'rgba(245, 158, 11, 0.24)',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.18)',
    badgeText: '#fbbf24',
  },
  emerald: {
    glow: 'rgba(16, 185, 129, 0.22)',
    accent: '#10b981',
    accentSoft: 'rgba(16, 185, 129, 0.18)',
    badgeText: '#34d399',
  },
  crimson: {
    glow: 'rgba(244, 63, 94, 0.24)',
    accent: '#f43f5e',
    accentSoft: 'rgba(244, 63, 94, 0.18)',
    badgeText: '#fb7185',
  },
  slate: {
    glow: 'rgba(226, 232, 240, 0.18)',
    accent: '#e2e8f0',
    accentSoft: 'rgba(226, 232, 240, 0.14)',
    badgeText: '#f8fafc',
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number
): void {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / 5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerRadius);
  for (let i = 0; i < 5; i += 1) {
    ctx.lineTo(cx + Math.cos(rot) * outerRadius, cy + Math.sin(rot) * outerRadius);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerRadius, cy + Math.sin(rot) * innerRadius);
    rot += step;
  }
  ctx.lineTo(cx, cy - outerRadius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        break;
      }
    }
  }

  if (lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

/**
 * Generates a crisp 1080x1920 (9:16) hospitality promotional poster PNG Blob
 * containing the venue title, 5-star badge, headline, CTA, and scannable QR code.
 */
export async function renderGoogleReviewPosterBlob(params: {
  businessName: string;
  reviewUrl: string;
  headline: string;
  subheadline: string;
  accentTheme: AccentTheme;
}): Promise<Blob> {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  const palette = POSTER_THEME_COLORS[params.accentTheme] ?? POSTER_THEME_COLORS.amber;

  // Base dark hospitality surface
  ctx.fillStyle = '#141210';
  ctx.fillRect(0, 0, width, height);

  // Warm upper spotlight glow
  const topGlow = ctx.createRadialGradient(width / 2, 340, 40, width / 2, 420, 780);
  topGlow.addColorStop(0, palette.glow);
  topGlow.addColorStop(1, 'rgba(20, 18, 16, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric frame
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 48, 48, width - 96, height - 96, 48);
  ctx.stroke();

  // Top Google Review Kicker
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.badgeText;
  ctx.font = '600 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('GOOGLE REVIEW', width / 2, 164);

  // Venue / Business Title
  const cleanVenue = (params.businessName || 'Our Venue').trim();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 58px "Plus Jakarta Sans", system-ui, sans-serif';
  const venueLines = wrapTextLines(ctx, cleanVenue, 860, 2);
  let cursorY = 250;
  for (const line of venueLines) {
    ctx.fillText(line, width / 2, cursorY);
    cursorY += 72;
  }

  // Five-Star Row
  const starY = cursorY + 26;
  const starSpacing = 74;
  const startStarX = width / 2 - starSpacing * 2;
  ctx.fillStyle = '#fbbf24';
  for (let i = 0; i < 5; i += 1) {
    drawStar(ctx, startStarX + i * starSpacing, starY, 26, 11);
    ctx.fill();
  }

  // Main Headline
  const cleanHeadline = (params.headline || DEFAULT_GOOGLE_REVIEW_HEADLINE).trim();
  ctx.fillStyle = '#fafaf9';
  ctx.font = '700 76px "Plus Jakarta Sans", system-ui, sans-serif';
  const headlineLines = wrapTextLines(ctx, cleanHeadline, 860, 2);
  let headlineY = starY + 118;
  for (const line of headlineLines) {
    ctx.fillText(line, width / 2, headlineY);
    headlineY += 90;
  }

  // Centered High-Contrast White QR Card
  const cardSize = 660;
  const cardX = (width - cardSize) / 2;
  const cardY = Math.max(headlineY + 34, 680);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, cardX, cardY, cardSize, cardSize, 44);
  ctx.fill();
  ctx.restore();

  // Accent ring inside QR card
  ctx.strokeStyle = palette.accentSoft;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, cardX + 14, cardY + 14, cardSize - 28, cardSize - 28, 34);
  ctx.stroke();

  // Render QR directly onto offscreen canvas and draw crisp pixels inside white quiet zone
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, params.reviewUrl.trim(), {
    width: 540,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
  ctx.drawImage(qrCanvas, cardX + (cardSize - 540) / 2, cardY + (cardSize - 540) / 2, 540, 540);

  // Subheadline / Call to Action
  const cleanSub = (params.subheadline || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE).trim();
  ctx.fillStyle = '#e7e5e4';
  ctx.font = '500 40px "DM Sans", system-ui, sans-serif';
  const subLines = wrapTextLines(ctx, cleanSub, 820, 3);
  let subY = cardY + cardSize + 100;
  for (const line of subLines) {
    ctx.fillText(line, width / 2, subY);
    subY += 56;
  }

  // Bottom Scan Instruction Footer
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.font = '500 28px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Open your phone camera and point at the code', width / 2, height - 135);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode Google Review poster image.'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1
    );
  });
}
