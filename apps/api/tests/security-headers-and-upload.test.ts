// Integration tests for security headers, v0.1.0 public projections, no-SVG uploads, and setup wizard.
import { APP_VERSION, DB_SCHEMA_VERSION, DEFAULT_SITE_NAME } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { buildSandboxApp } from '../src/sandbox/server.js';

function buildMultipart(fieldName: string, fileName: string, mime: string, body: Buffer) {
  const boundary = '----YusanSecBoundary987654321';
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8',
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat([header, body, footer]),
  };
}

describe('Security headers, sanitized v0.1.0 public routes, and no-SVG/HTML uploads', () => {
  it('emits full security response headers, strips framework headers, and projects sanitized v0.1.0 DTOs', async () => {
    const app = await buildSandboxApp();
    try {
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(health.headers['x-powered-by']).toBeUndefined();
      expect(health.headers.server).toBeUndefined();
      expect(health.headers['x-content-type-options']).toBe('nosniff');
      expect(health.headers['x-frame-options']).toBe('DENY');
      expect(health.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(health.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
      expect(health.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive');
      expect(health.headers['cross-origin-opener-policy']).toBe('same-origin');
      expect(String(health.headers['content-security-policy'])).toContain("frame-ancestors 'none'");
      expect(health.json().data.version).toBe(APP_VERSION);
      expect(health.json().data.dbSchemaVersion).toBe(DB_SCHEMA_VERSION);
      expect(health.json().data.dbSchemaVersion).toBe(2);

      const bootstrap = await app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
      expect(bootstrap.statusCode).toBe(200);
      const bData = bootstrap.json().data as Record<string, unknown>;
      expect(Object.keys(bData).sort()).toEqual(['branding', 'initialized', 'version']);
      expect(bData.version).toBe('0.1.0');
      expect(Object.keys(bData.branding as Record<string, unknown>).sort()).toEqual([
        'defaultThemeMode',
        'defaultThemePalette',
        'footerText',
        'logoUrl',
        'siteName',
        'siteSubtitle',
      ]);
    } finally {
      await app.close();
    }
  });

  it('rejects SVG/HTML uploads on logo and asset routes while accepting authentic Magic-Bytes PNGs', async () => {
    const app = await buildSandboxApp();
    try {
      const login = await app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        payload: { username: 'admin', password: 'Admin123456!' },
      });
      const auth = { authorization: `Bearer ${login.json().data.accessToken as string}` };

      const svgLogo = buildMultipart('file', 'brand.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>'));
      const svgLogoRes = await app.inject({
        method: 'POST', url: '/api/v1/admin/branding/logo',
        headers: { ...auth, 'content-type': svgLogo.contentType }, payload: svgLogo.payload,
      });
      expect(svgLogoRes.statusCode).toBe(400);

      const disguisedHtml = buildMultipart('file', 'trick.png', 'image/png', Buffer.from('<!doctype html><html><script>alert(1)</script></html>'));
      const htmlAssetRes = await app.inject({
        method: 'POST', url: '/api/v1/assets/upload',
        headers: { ...auth, 'content-type': disguisedHtml.contentType }, payload: disguisedHtml.payload,
      });
      expect(htmlAssetRes.statusCode).toBe(400);

      const realPng = buildMultipart('file', 'brand.png', 'image/png', createMinimalValidPngBuffer());
      const pngLogoRes = await app.inject({
        method: 'POST', url: '/api/v1/admin/branding/logo',
        headers: { ...auth, 'content-type': realPng.contentType }, payload: realPng.payload,
      });
      expect(pngLogoRes.statusCode).toBe(200);
      expect(pngLogoRes.json().data.logoUrl).toMatch(/^\/api\/v1\/sandbox-media\//);
    } finally {
      await app.close();
    }
  });

  it('supports one-time uninitialized setup wizard and immediate sessionVersion revocation on password change', async () => {
    const app = await buildSandboxApp('', { uninitialized: true });
    try {
      const before = await app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
      expect(before.json().data.initialized).toBe(false);

      const initRes = await app.inject({
        method: 'POST', url: '/api/v1/setup/init',
        payload: { adminUsername: 'admin', adminPassword: 'StrongInit#2026!', adminDisplayName: '超管', siteName: DEFAULT_SITE_NAME },
      });
      expect(initRes.statusCode).toBe(201);
      const token1 = initRes.json().data.accessToken as string;

      const repeatInit = await app.inject({
        method: 'POST', url: '/api/v1/setup/init',
        payload: { adminUsername: 'admin2', adminPassword: 'StrongInit#2026!', adminDisplayName: '超管2', siteName: DEFAULT_SITE_NAME },
      });
      expect(repeatInit.statusCode).toBe(409);

      const changeRes = await app.inject({
        method: 'POST', url: '/api/v1/auth/change-password',
        headers: { authorization: `Bearer ${token1}` },
        payload: { currentPassword: 'StrongInit#2026!', newPassword: 'RotatedPass#2026!' },
      });
      expect(changeRes.statusCode).toBe(200);

      const staleMe = await app.inject({
        method: 'GET', url: '/api/v1/auth/me',
        headers: { authorization: `Bearer ${token1}` },
      });
      expect(staleMe.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('blocks cross-origin mutating requests with 403 CSRF_ORIGIN_FORBIDDEN and allows same-origin/dev loopback', async () => {
    const app = await buildSandboxApp();
    try {
      const evilPost = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin: 'https://evil.example' },
        payload: { username: 'admin', password: 'Admin123456!' },
      });
      expect(evilPost.statusCode).toBe(403);
      expect(evilPost.json().error.code).toBe('CSRF_ORIGIN_FORBIDDEN');
      expect(evilPost.headers['access-control-allow-origin']).toBeUndefined();

      const evilGet = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { origin: 'https://evil.example' },
      });
      expect(evilGet.statusCode).toBe(200);
      expect(evilGet.headers['access-control-allow-origin']).toBeUndefined();

      const localPost = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin: 'http://127.0.0.1:13100' },
        payload: { username: 'admin', password: 'Admin123456!' },
      });
      expect(localPost.statusCode).toBe(200);
      expect(localPost.headers['access-control-allow-origin']).toBe('http://127.0.0.1:13100');
    } finally {
      await app.close();
    }
  });
});
