// In-memory sandbox media registry serving uploaded assets, posters, playable WAVs, and demo MP4 clips.
import crypto from 'node:crypto';
import { DEFAULT_SITE_FOOTER } from '@yusan/shared';
import { buildPlayableDemoWavBuffer } from '../lib/wav-util.js';
import { DEMO_MP4_BYTES } from './demo-mp4.js';

export interface SandboxMediaEntry {
  id: string;
  userId: string | null;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSvgPoster(
  title: string,
  subtitle: string,
  badge: string,
  accentFrom: string,
  accentTo: string,
): Buffer {
  const safeTitle = escapeXml(title.slice(0, 22));
  const safeSub = escapeXml(subtitle.slice(0, 32));
  const safeBadge = escapeXml(badge.slice(0, 16));
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960">',
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
    `<stop offset="0%" stop-color="${accentTo}"/><stop offset="55%" stop-color="#221723"/><stop offset="100%" stop-color="${accentFrom}"/>`,
    '</linearGradient></defs>',
    '<rect width="540" height="960" fill="url(#bg)"/>',
    '<circle cx="430" cy="180" r="140" fill="#ffffff" fill-opacity="0.07"/>',
    '<circle cx="110" cy="760" r="180" fill="#ffffff" fill-opacity="0.05"/>',
    `<rect x="44" y="56" rx="18" width="188" height="38" fill="${accentFrom}" fill-opacity="0.92"/>`,
    `<text x="138" y="81" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="16" font-weight="700">${safeBadge}</text>`,
    '<rect x="44" y="640" rx="22" width="452" height="240" fill="#0d0b14" fill-opacity="0.74"/>',
    `<text x="72" y="715" fill="#ffffff" font-family="sans-serif" font-size="30" font-weight="700">${safeTitle}</text>`,
    `<text x="72" y="768" fill="#e5dce8" font-family="sans-serif" font-size="18">${safeSub}</text>`,
    `<text x="72" y="838" fill="#ff9f6e" font-family="sans-serif" font-size="16" font-weight="600">${escapeXml(DEFAULT_SITE_FOOTER)}</text>`,
    '</svg>',
  ].join('');
  return Buffer.from(svg, 'utf8');
}

export class SandboxMediaStore {
  private readonly entries = new Map<string, SandboxMediaEntry>();
  public readonly publicBaseUrl: string;

  constructor(publicBaseUrl = '') {
    this.publicBaseUrl = publicBaseUrl.replace(/\/+$/, '');
  }

  urlFor(id: string): string {
    return this.publicBaseUrl
      ? `${this.publicBaseUrl}/api/v1/sandbox-media/${id}`
      : `/api/v1/sandbox-media/${id}`;
  }

  saveBuffer(userId: string | null, fileName: string, mimeType: string, buffer: Buffer): string {
    const id = crypto.randomUUID();
    this.entries.set(id, { id, userId, fileName, mimeType, buffer });
    return id;
  }

  savePoster(
    userId: string | null,
    title: string,
    subtitle: string,
    badge: string,
    accentFrom = '#e85d26',
    accentTo = '#18121e',
  ): string {
    const buffer = buildSvgPoster(title, subtitle, badge, accentFrom, accentTo);
    return this.saveBuffer(userId, `${title}.svg`, 'image/svg+xml', buffer);
  }

  saveDemoVideo(userId: string | null, label: string): string {
    return this.saveBuffer(userId, `${label}.mp4`, 'video/mp4', DEMO_MP4_BYTES);
  }

  saveDemoWav(userId: string | null, label: string): string {
    return this.saveBuffer(userId, `${label}.wav`, 'audio/wav', buildPlayableDemoWavBuffer(1));
  }

  get(id: string): SandboxMediaEntry | null {
    return this.entries.get(id) ?? null;
  }

  delete(id: string): boolean {
    return this.entries.delete(id);
  }

  deleteByUser(userId: string): number {
    let removed = 0;
    for (const [id, entry] of this.entries.entries()) {
      if (entry.userId === userId) {
        this.entries.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  clearAll(): number {
    const count = this.entries.size;
    this.entries.clear();
    return count;
  }
}
