// Real production runtime tests for security headers, v0.1.0 public projections, no-SVG uploads, and setup wizard.
import { APP_VERSION, DB_SCHEMA_VERSION, DEFAULT_SITE_NAME } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { setActiveRuntimePort } from '../src/plugins/csrf-guard.js';
import { createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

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

describe('Real app security headers, sanitized v0.1.0 public routes, and no-SVG/HTML uploads', () => {
  it('emits full security response headers, strips framework headers, and projects sanitized v0.1.0 DTOs', async () => {
    const rt = await createTestRuntime();
    try {
      const health = await rt.app.inject({ method: 'GET', url: '/api/health' });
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
      expect(health.json().data.mode).toBe('standalone');
      expect(health.json().data.services).toEqual({
        api: 'up',
        database: 'sqlite',
        redis: 'local',
        storage: 'local',
      });

      const bootstrap = await rt.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
      expect(bootstrap.statusCode).toBe(200);
      const bData = bootstrap.json().data as Record<string, unknown>;
      expect(Object.keys(bData).sort()).toEqual(['branding', 'initialized', 'version']);
      expect(bData.initialized).toBe(false);
      expect(bData.version).toBe(APP_VERSION);
      expect(Object.keys(bData.branding as Record<string, unknown>).sort()).toEqual([
        'defaultThemeMode',
        'defaultThemePalette',
        'footerText',
        'logoUrl',
        'siteName',
        'siteSubtitle',
      ]);
    } finally {
      await rt.close();
    }
  });

  it('rejects SVG/HTML uploads on logo and asset routes while accepting authentic Magic-Bytes PNGs', async () => {
    const rt = await createTestRuntime();
    try {
      const admin = await setupAdminSession(rt.app);

      const svgLogo = buildMultipart('file', 'brand.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>'));
      const svgLogoRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/branding/logo',
        headers: { ...admin.headers, 'content-type': svgLogo.contentType }, payload: svgLogo.payload,
      });
      expect(svgLogoRes.statusCode).toBe(400);

      const disguisedHtml = buildMultipart('file', 'trick.png', 'image/png', Buffer.from('<!doctype html><html><script>alert(1)</script></html>'));
      const htmlAssetRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/assets/upload',
        headers: { ...admin.headers, 'content-type': disguisedHtml.contentType }, payload: disguisedHtml.payload,
      });
      expect(htmlAssetRes.statusCode).toBe(400);

      const realPng = buildMultipart('file', 'brand.png', 'image/png', createMinimalValidPngBuffer());
      const pngLogoRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/branding/logo',
        headers: { ...admin.headers, 'content-type': realPng.contentType }, payload: realPng.payload,
      });
      expect(pngLogoRes.statusCode).toBe(200);
      expect(pngLogoRes.json().data.logoUrl).toMatch(/^\/api\/v1\/media\/files\/branding\/logo-/);
    } finally {
      await rt.close();
    }
  });

  it('supports one-time uninitialized setup wizard, sessionVersion revocation, and CSRF origin blocking', async () => {
    const rt = await createTestRuntime();
    try {
      const before = await rt.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
      expect(before.json().data.initialized).toBe(false);

      const initRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/setup/init',
        payload: { adminUsername: 'admin', adminPassword: 'StrongInit#2026!', adminDisplayName: '超管', siteName: DEFAULT_SITE_NAME },
      });
      expect(initRes.statusCode).toBe(201);
      const token1 = initRes.json().data.accessToken as string;

      const repeatInit = await rt.app.inject({
        method: 'POST', url: '/api/v1/setup/init',
        payload: { adminUsername: 'admin2', adminPassword: 'StrongInit#2026!', adminDisplayName: '超管2', siteName: DEFAULT_SITE_NAME },
      });
      expect(repeatInit.statusCode).toBe(409);

      const changeRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/change-password',
        headers: { authorization: `Bearer ${token1}` },
        payload: { currentPassword: 'StrongInit#2026!', newPassword: 'RotatedPass#2026!' },
      });
      expect(changeRes.statusCode).toBe(200);

      const staleMe = await rt.app.inject({
        method: 'GET', url: '/api/v1/auth/me',
        headers: { authorization: `Bearer ${token1}` },
      });
      expect(staleMe.statusCode).toBe(401);

      const evilPost = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'https://evil.example' },
        payload: { username: 'admin', password: 'RotatedPass#2026!' },
      });
      expect(evilPost.statusCode).toBe(403);
      expect(evilPost.json().error.code).toBe('CSRF_ORIGIN_FORBIDDEN');
      expect(evilPost.headers['access-control-allow-origin']).toBeUndefined();

      const localPost = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'http://localhost:3000' },
        payload: { username: 'admin', password: 'RotatedPass#2026!' },
      });
      expect(localPost.statusCode).toBe(200);
      expect(localPost.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    } finally {
      await rt.close();
    }
  });

  it('dynamically trusts locked WEB_PORT loopback origins for CORS/CSRF while blocking unrelated ports', async () => {
    const rt = await createTestRuntime({ envOverrides: { WEB_PORT: '3004', API_PORT: '3005' } });
    try {
      await setupAdminSession(rt.app);
      const okLocalhost = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'http://localhost:3004' },
        payload: { username: 'admin', password: 'StrongInit#2026!' },
      });
      expect(okLocalhost.statusCode).toBe(200);
      expect(okLocalhost.headers['access-control-allow-origin']).toBe('http://localhost:3004');

      const okIp = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'http://127.0.0.1:3004' },
        payload: { username: 'admin', password: 'StrongInit#2026!' },
      });
      expect(okIp.statusCode).toBe(200);
      expect(okIp.headers['access-control-allow-origin']).toBe('http://127.0.0.1:3004');

      const blockedOtherPort = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'http://localhost:9999' },
        payload: { username: 'admin', password: 'StrongInit#2026!' },
      });
      expect(blockedOtherPort.statusCode).toBe(403);
      expect(blockedOtherPort.json().error.code).toBe('CSRF_ORIGIN_FORBIDDEN');
      expect(blockedOtherPort.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await rt.close();
    }
  });

  it('drops stale default port 3000 from CORS/CSRF once single-port mode shifts to another runtime port', async () => {
    const rt = await createTestRuntime();
    try {
      await setupAdminSession(rt.app);
      setActiveRuntimePort(3002);
      const okShifted = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'http://localhost:3002' },
        payload: { username: 'admin', password: 'StrongInit#2026!' },
      });
      expect(okShifted.statusCode).toBe(200);
      expect(okShifted.headers['access-control-allow-origin']).toBe('http://localhost:3002');

      const blockedStale3000 = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        headers: { origin: 'http://localhost:3000' },
        payload: { username: 'admin', password: 'StrongInit#2026!' },
      });
      expect(blockedStale3000.statusCode).toBe(403);
      expect(blockedStale3000.json().error.code).toBe('CSRF_ORIGIN_FORBIDDEN');
      expect(blockedStale3000.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      setActiveRuntimePort(null);
      await rt.close();
    }
  });
});
