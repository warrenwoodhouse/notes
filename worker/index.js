const GITHUB_API = 'https://api.github.com';
const BACKUP_PATH = 'warren-notes-backup.json';
const SESSION_TTL_SECONDS = 86400;
const MAX_REQUEST_BYTES = 1000000;

class SetupError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');

    if (request.method === 'OPTIONS') {
      if (origin !== env.FRONTEND_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (url.pathname === '/auth/login' && request.method === 'GET') {
      return startInstallation(request, env);
    }
    if (url.pathname === '/auth/callback' && request.method === 'GET') {
      return completeInstallation(url, env);
    }

    if (origin !== env.FRONTEND_ORIGIN) {
      return jsonResponse({ error: 'origin_not_allowed' }, 403, null);
    }

    if (url.pathname === '/auth/exchange' && request.method === 'POST') {
      return exchangeTicket(request, env, origin);
    }
    if (url.pathname === '/api/me' && request.method === 'GET') {
      return getAccount(request, env, origin);
    }
    if (url.pathname === '/api/sync' && request.method === 'POST') {
      return syncBackup(request, env, origin);
    }
    if (url.pathname === '/api/logout' && request.method === 'POST') {
      return logout(request, env, origin);
    }
    return jsonResponse({ error: 'not_found' }, 404, origin);
  }
};

function corsHeaders(origin) {
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
    'Vary': 'Origin'
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function redirectToFrontend(env, fragment) {
  const destination = new URL(env.FRONTEND_URL);
  destination.hash = fragment;
  return Response.redirect(destination.toString(), 303);
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return base64Url(bytes);
}

function base64Url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64Bytes(value) {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function derLength(length) {
  if (length < 128) return Uint8Array.of(length);
  const bytes = [];
  for (let value = length; value > 0; value >>>= 8) bytes.unshift(value & 0xff);
  return Uint8Array.of(0x80 | bytes.length, ...bytes);
}

function der(tag, content) {
  return Uint8Array.of(tag, ...derLength(content.length), ...content);
}

function concatBytes(...items) {
  const output = new Uint8Array(items.reduce((size, item) => size + item.length, 0));
  let offset = 0;
  for (const item of items) {
    output.set(item, offset);
    offset += item.length;
  }
  return output;
}

function privateKeyDer(pem) {
  const isPkcs1 = pem.includes('BEGIN RSA PRIVATE KEY');
  const base64 = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s/g, '');
  const keyBytes = base64Bytes(base64);
  if (!isPkcs1) return keyBytes;

  const version = Uint8Array.of(0x02, 0x01, 0x00);
  const rsaAlgorithm = Uint8Array.of(
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00
  );
  return der(0x30, concatBytes(version, rsaAlgorithm, der(0x04, keyBytes)));
}

async function createAppJwt(env) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({
    iat: now - 60,
    exp: now + 540,
    iss: env.APP_ID
  }));
  const unsigned = `${header}.${payload}`;
  const pem = env.APP_PRIVATE_KEY.replace(/\\n/g, '\n');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    privateKeyDer(pem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned)
  );
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

async function githubRequest(path, token, method = 'GET', body) {
  return fetch(`${GITHUB_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

async function startInstallation(request, env) {
  const state = randomToken();
  await env.SESSIONS.put(`state:${state}`, '1', { expirationTtl: 600 });
  const destination = new URL(`https://github.com/apps/${encodeURIComponent(env.APP_SLUG)}/installations/new`);
  destination.searchParams.set('state', state);
  return Response.redirect(destination.toString(), 302);
}

async function completeInstallation(url, env) {
  const state = url.searchParams.get('state') || '';
  const installationId = url.searchParams.get('installation_id') || '';
  const setupAction = url.searchParams.get('setup_action');
  if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !/^\d+$/.test(installationId) ||
      !['install', 'update'].includes(setupAction)) {
    return redirectToFrontend(env, 'github_error=setup_failed');
  }

  const stateKey = `state:${state}`;
  if (!await env.SESSIONS.get(stateKey)) {
    return redirectToFrontend(env, 'github_error=setup_failed');
  }
  await env.SESSIONS.delete(stateKey);

  try {
    const appJwt = await createAppJwt(env);
    const installationResponse = await githubRequest(`/app/installations/${installationId}`, appJwt);
    if (!installationResponse.ok) throw new SetupError('setup_failed');
    const installation = await installationResponse.json();
    if (String(installation.app_id) !== String(env.APP_ID) || installation.target_type !== 'User') {
      throw new SetupError('setup_failed');
    }

    const tokenResponse = await githubRequest(
      `/app/installations/${installationId}/access_tokens`,
      appJwt,
      'POST',
      { repositories: ['warrennotes'], permissions: { contents: 'write' } }
    );
    if (!tokenResponse.ok) throw new SetupError('install_permission');
    const installationToken = await tokenResponse.json();
    if (installationToken.permissions?.contents !== 'write') {
      throw new SetupError('install_permission');
    }

    const owner = installation.account.login;
    const repositoryResponse = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/warrennotes`,
      installationToken.token
    );
    if (repositoryResponse.status === 404) throw new SetupError('repo_missing');
    if (!repositoryResponse.ok) throw new SetupError('install_permission');
    const repository = await repositoryResponse.json();
    if (!repository.private) throw new SetupError('repo_not_private');

    const ticket = randomToken();
    await env.SESSIONS.put(`ticket:${ticket}`, JSON.stringify({
      installationId,
      login: owner
    }), { expirationTtl: 120 });
    return redirectToFrontend(env, `github_ticket=${ticket}`);
  } catch (error) {
    const code = error instanceof SetupError ? error.code : 'setup_failed';
    console.error('GitHub App installation setup failed:', code);
    return redirectToFrontend(env, `github_error=${code}`);
  }
}

async function exchangeTicket(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'invalid_request' }, 400, origin);
  }
  if (typeof body.ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.ticket)) {
    return jsonResponse({ error: 'invalid_ticket' }, 400, origin);
  }

  const ticketKey = `ticket:${body.ticket}`;
  const ticket = await env.SESSIONS.get(ticketKey);
  if (!ticket) return jsonResponse({ error: 'ticket_expired' }, 401, origin);
  await env.SESSIONS.delete(ticketKey);

  const sessionToken = randomToken();
  await env.SESSIONS.put(`session:${sessionToken}`, ticket, {
    expirationTtl: SESSION_TTL_SECONDS
  });
  return jsonResponse({ sessionToken }, 200, origin);
}

async function readSession(request, env) {
  const authorization = request.headers.get('Authorization') || '';
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
  if (!match) return null;
  const value = await env.SESSIONS.get(`session:${match[1]}`);
  if (!value) return null;
  try {
    const session = JSON.parse(value);
    if (!/^\d+$/.test(session.installationId) || typeof session.login !== 'string') return null;
    return { token: match[1], ...session };
  } catch {
    return null;
  }
}

async function getInstallationToken(session, env) {
  const appJwt = await createAppJwt(env);
  const response = await githubRequest(
    `/app/installations/${session.installationId}/access_tokens`,
    appJwt,
    'POST',
    { repositories: ['warrennotes'], permissions: { contents: 'write' } }
  );
  if (!response.ok) throw new SetupError('install_permission');
  const result = await response.json();
  if (result.permissions?.contents !== 'write') throw new SetupError('install_permission');
  return result.token;
}

async function getPrivateRepository(session, env, installationToken) {
  const response = await githubRequest(
    `/repos/${encodeURIComponent(session.login)}/warrennotes`,
    installationToken
  );
  if (response.status === 404) throw new SetupError('repo_missing');
  if (!response.ok) throw new SetupError('install_permission');
  const repository = await response.json();
  if (!repository.private) throw new SetupError('repo_not_private');
  return repository;
}

async function getAccount(request, env, origin) {
  const session = await readSession(request, env);
  if (!session) return jsonResponse({ error: 'session_expired' }, 401, origin);
  try {
    const installationToken = await getInstallationToken(session, env);
    await getPrivateRepository(session, env, installationToken);
    return jsonResponse({
      login: session.login,
      repository: `${session.login}/warrennotes`
    }, 200, origin);
  } catch (error) {
    const code = error instanceof SetupError ? error.code : 'github_unavailable';
    return jsonResponse({ error: code }, code === 'repo_not_private' ? 409 : 502, origin);
  }
}

function validEncryptedVault(value) {
  return value && value.version === 1 && value.encryptedVault &&
    typeof value.encryptedVault.salt === 'string' &&
    /^[0-9a-f]{32}$/i.test(value.encryptedVault.salt) &&
    typeof value.encryptedVault.iv === 'string' &&
    /^[0-9a-f]{24}$/i.test(value.encryptedVault.iv) &&
    typeof value.encryptedVault.cipherText === 'string' &&
    /^[0-9a-f]+$/i.test(value.encryptedVault.cipherText) &&
    value.encryptedVault.cipherText.length >= 32;
}

async function syncBackup(request, env, origin) {
  const session = await readSession(request, env);
  if (!session) return jsonResponse({ error: 'session_expired' }, 401, origin);

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_REQUEST_BYTES) return jsonResponse({ error: 'backup_too_large' }, 413, origin);

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ error: 'invalid_request' }, 400, origin);
  }
  if (new TextEncoder().encode(rawBody).length > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: 'backup_too_large' }, 413, origin);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'invalid_request' }, 400, origin);
  }
  if (!validEncryptedVault(body)) {
    return jsonResponse({ error: 'invalid_encrypted_backup' }, 400, origin);
  }

  try {
    const installationToken = await getInstallationToken(session, env);
    await getPrivateRepository(session, env, installationToken);

    const filePath = `/repos/${encodeURIComponent(session.login)}/warrennotes/contents/${BACKUP_PATH}`;
    const existingResponse = await githubRequest(filePath, installationToken);
    let sha;
    if (existingResponse.ok) {
      const existing = await existingResponse.json();
      if (existing.type !== 'file' || typeof existing.sha !== 'string') {
        return jsonResponse({ error: 'backup_file_invalid' }, 502, origin);
      }
      let existingSnapshot;
      try {
        existingSnapshot = JSON.parse(atob(existing.content.replace(/\s/g, '')));
      } catch {
        return jsonResponse({ error: 'backup_file_conflict' }, 409, origin);
      }
      if (existingSnapshot.format !== 'warren-notes-encrypted-backup' ||
          existingSnapshot.version !== 1) {
        return jsonResponse({ error: 'backup_file_conflict' }, 409, origin);
      }
      sha = existing.sha;
    } else if (existingResponse.status !== 404) {
      return jsonResponse({ error: 'github_unavailable' }, 502, origin);
    }

    const snapshot = JSON.stringify({
      format: 'warren-notes-encrypted-backup',
      version: 1,
      encryptedVault: body.encryptedVault
    }, null, 2);
    const encodedContent = base64Standard(new TextEncoder().encode(snapshot));
    const updateResponse = await githubRequest(filePath, installationToken, 'PUT', {
      message: 'Update encrypted Warren Notes backup',
      content: encodedContent,
      ...(sha ? { sha } : {})
    });
    if (!updateResponse.ok) return jsonResponse({ error: 'github_upload_failed' }, 502, origin);
    return jsonResponse({ success: true }, 200, origin);
  } catch (error) {
    const code = error instanceof SetupError ? error.code : 'github_unavailable';
    return jsonResponse({ error: code }, code === 'repo_not_private' ? 409 : 502, origin);
  }
}

function base64UrlBytes(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64Standard(bytes) {
  const base64 = base64UrlBytes(bytes).replace(/-/g, '+').replace(/_/g, '/');
  return base64 + '='.repeat((4 - base64.length % 4) % 4);
}

async function logout(request, env, origin) {
  const session = await readSession(request, env);
  if (session) await env.SESSIONS.delete(`session:${session.token}`);
  return jsonResponse({ success: true }, 200, origin);
}
