/* =====================================================
   JaeTheTech Auth Worker v2 (Cloudflare Email Routing)
   
   Two-tier auth:
   ├─ Website: 6-digit numeric codes via email (disposable)
   └─ Apps:    JTT-prefixed alphanumeric codes (more secure)
   
   Roles: admin, staff, user
   No passwords. A new code every login, used once, and never the same
   code for two people at once (see code-book.js for the rules).
   ===================================================== */

import { EmailMessage } from "cloudflare:email";
import { LoginCodes } from "./login-codes.js";
import { MailLink, mailCode, openMailLink } from "./mail-link.js";

export { LoginCodes, MailLink };

/* ── Constants ───────────────────────────────────────── */
const SESSION_TTL   = 14400;   // 4 hours
const RATE_LIMIT    = 10;      // contact messages per sender
const RATE_WINDOW   = 900;     // 15 minutes
const MSG_TTL       = 31536000; // contact messages kept 1 year
const MSG_ID_RE     = /^\d{13}:[0-9a-f-]{36}$/;

const ADMIN_EMAIL = 'imjaethetech@gmail.com';

const ALLOWED_ORIGINS = [
  'https://jaethetech.com',
  'https://www.jaethetech.com',
  'https://jaethetech-site.pages.dev',
  'http://127.0.0.1:8080',
  'http://localhost:8080',
  'http://localhost:3000',
  'tauri://localhost'
];

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const corsOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];

    const corsHeaders = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Reject oversized bodies (64KB max)
    const contentLength = parseInt(request.headers.get('Content-Length') || '0');
    if (contentLength > 65536) {
      return json({ error: 'Request too large' }, 413, corsHeaders);
    }

    const url = new URL(request.url);

    try {
      /* ── Auth routes (POST) ─────────────────────────── */
      if (request.method === 'POST') {
        switch (url.pathname) {
          case '/api/auth/send-code':
            return await handleSendCode(request, env, corsHeaders);
          case '/api/auth/verify-code':
            return await handleVerifyCode(request, env, corsHeaders);
          case '/api/auth/signup':
            return await handleSignup(request, env, corsHeaders);
          case '/api/auth/app-code':
            return await handleAppCode(request, env, corsHeaders);
          case '/api/auth/verify-app-code':
            return await handleVerifyAppCode(request, env, corsHeaders);

          /* ── GitHub OAuth routes ─────────────────────── */
          case '/api/auth/github':
            return await handleGitHubAuth(request, env, corsHeaders);

          /* ── Staff management (admin only) ──────────── */
          case '/api/staff/add':
            return await handleStaffAdd(request, env, corsHeaders);
          case '/api/staff/remove':
            return await handleStaffRemove(request, env, corsHeaders);
          case '/api/staff/list':
            return await handleStaffList(request, env, corsHeaders);

          /* ── User management ────────────────────────── */
          case '/api/user/role':
            return await handleGetRole(request, env, corsHeaders);

          /* ── Contact form (public) + inbox (admin) ──── */
          case '/api/contact':
            return await handleContact(request, env, corsHeaders);
          case '/api/messages/list':
            return await handleMessagesList(request, env, corsHeaders);
          case '/api/messages/read':
            return await handleMessageRead(request, env, corsHeaders);
          case '/api/messages/delete':
            return await handleMessageDelete(request, env, corsHeaders);
        }
      }

      /* ── GET routes ─────────────────────────────────── */
      if (request.method === 'GET') {
        if (url.pathname === "/api/mail-link") return await openMailLink(request, env);
        switch (url.pathname) {
          case '/api/auth/session':
            return await handleSessionCheck(request, env, corsHeaders);
          case '/api/auth/github/callback':
            return await handleGitHubCallback(request, env, corsHeaders);
        }
      }

      return json({ error: 'Not found' }, 404, corsHeaders);
    } catch (err) {
      console.error('Worker error:', err);
      return json({ error: 'Internal server error' }, 500, corsHeaders);
    }
  }
};

/* ═════════════════════════════════════════════════════════
   AUTH: Website Login (email codes)
   ═════════════════════════════════════════════════════════ */

async function handleSendCode(request, env, cors) {
  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  const email = clean(body.email);

  if (email.length > 254) {
    return json({ error: 'Invalid email address' }, 400, cors);
  }

  if (!validEmail(email)) {
    return json({ error: 'Invalid email address' }, 400, cors);
  }

  // Check user exists (admin always allowed)
  const role = await getRole(env, email);
  if (!role) {
    return json({ error: 'No account found. Sign up first.' }, 403, cors);
  }

  // New code; any earlier one for this person stops working now
  const issued = await codes(env).issue(email, 'login');
  if (!issued.code) return tooMany(issued, cors);

  // Send via Cloudflare Email
  const sent = await sendCodeEmail(env, email, issued.code);
  if (!sent.ok) {
    await codes(env).cancel(email, 'web');
    return notSent(sent, cors);
  }

  return json({ ok: true, message: 'Code sent' }, 200, cors);
}

async function handleVerifyCode(request, env, cors) {
  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  const email = clean(body.email);
  const entered = String(body.code || '').trim();

  if (!email || !entered) {
    return json({ error: 'Email and code required' }, 400, cors);
  }

  // Checks and uses up the code in one step
  const used = await codes(env).redeem(email, 'web', entered);
  if (!used.ok) {
    if (used.reason === 'expired') return json({ error: 'Code expired or not found. Request a new one.' }, 401, cors);
    if (!used.left) return json({ error: 'Too many attempts. Request a new code.' }, 401, cors);
    return json({ error: `Wrong code. ${used.left} attempt${used.left !== 1 ? 's' : ''} left.`, attemptsLeft: used.left }, 401, cors);
  }

  // If this was a signup verification, create the user record now
  if (used.kind === 'signup') {
    await env.AUTH_KV.put(`user:${email}`, JSON.stringify({
      role: 'user', created: Date.now()
    }));
  }

  const role = used.kind === 'signup' ? 'user' : await getRole(env, email);
  if (!role) return json({ error: 'No account found. Sign up first.' }, 403, cors);
  const token = await createSession(env, email, role);

  return json({ ok: true, token, email, role }, 200, cors);
}

/* ═════════════════════════════════════════════════════════
   AUTH: Signup (no passwords, just register email)
   ═════════════════════════════════════════════════════════ */

async function handleSignup(request, env, cors) {
  if (await tooManySignups(request, env)) return json({ error: 'Too many sign-ups from your connection. Try again in a minute.', retryAfter: 60 }, 429, cors);
  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  const email = clean(body.email);

  if (!validEmail(email)) {
    return json({ error: 'Invalid email address' }, 400, cors);
  }

  // Cap email length to prevent abuse
  if (email.length > 254) {
    return json({ error: 'Invalid email address' }, 400, cors);
  }

  // Already exists?
  const existing = await getRole(env, email);
  if (existing) {
    return json({ error: 'Account already exists. Go to login.' }, 409, cors);
  }

  // The user record is only created once this code has been used
  const issued = await codes(env).issue(email, 'signup');
  if (!issued.code) return tooMany(issued, cors);

  // Send via Cloudflare Email
  const sent = await sendCodeEmail(env, email, issued.code, true);
  if (!sent.ok) {
    await codes(env).cancel(email, 'web');
    return notSent(sent, cors);
  }

  return json({ ok: true, message: 'Verification code sent' }, 200, cors);
}

/* ═════════════════════════════════════════════════════════
   AUTH: GitHub OAuth
   ═════════════════════════════════════════════════════════ */

async function handleGitHubAuth(request, env, cors) {
  // Redirect to GitHub OAuth
  const clientId = env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return json({ error: 'GitHub OAuth not configured' }, 500, cors);
  }

  const state = crypto.randomUUID();
  const baseUrl = getBaseUrl(request);
  const redirectUri = `${baseUrl}/api/auth/github/callback`;

  const githubUrl = `https://github.com/login/oauth/authorize?` + new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'user:email',
    state: state
  });

  // Store state for CSRF protection
  await env.AUTH_KV.put(`github_state:${state}`, 'pending', { expirationTtl: 600 }); // 10 minutes

  return new Response(null, {
    status: 302,
    headers: {
      'Location': githubUrl,
      'Cache-Control': 'no-cache'
    }
  });
}

async function handleGitHubCallback(request, env, cors) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  if (error) {
    return redirectToLogin('OAuth error: ' + error);
  }

  if (!code || !state) {
    return redirectToLogin('Missing OAuth parameters');
  }

  // Verify state for CSRF protection
  const stateKey = `github_state:${state}`;
  const stateValid = await env.AUTH_KV.get(stateKey);
  if (!stateValid) {
    return redirectToLogin('Invalid OAuth state');
  }
  await env.AUTH_KV.delete(stateKey);

  try {
    // Exchange code for access token
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'JaeTheTech-Auth'
      },
      body: new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code: code,
        redirect_uri: `${getBaseUrl(request)}/api/auth/github/callback`
      })
    });

    const tokenData = await tokenResponse.json();
    if (tokenData.error) {
      console.error('GitHub token error:', tokenData);
      return redirectToLogin('Failed to get access token');
    }

    const accessToken = tokenData.access_token;

    // Get user info from GitHub
    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'JaeTheTech-Auth'
      }
    });

    if (!userResponse.ok) {
      console.error('GitHub user API error:', userResponse.status);
      return redirectToLogin('Failed to get user info from GitHub');
    }

    const userData = await userResponse.json();
    const githubId = userData.id;
    const githubLogin = userData.login;

    // Get user email (may be private)
    let email = userData.email;
    if (!email) {
      const emailsResponse = await fetch('https://api.github.com/user/emails', {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'JaeTheTech-Auth'
        }
      });
      if (emailsResponse.ok) {
        const emails = await emailsResponse.json();
        const primaryEmail = emails.find(e => e.primary && e.verified);
        email = primaryEmail ? primaryEmail.email : emails.find(e => e.verified)?.email;
      }
    }

    if (!email) {
      return redirectToLogin('Could not get verified email from GitHub');
    }

    // Check if user exists, create if not
    let role = await getRole(env, email);
    if (!role) {
      // Auto-create account for GitHub users
      await env.AUTH_KV.put(`user:${email}`, JSON.stringify({
        role: 'user',
        created: Date.now(),
        githubId: githubId,
        githubLogin: githubLogin,
        source: 'github'
      }));
      role = 'user';
    } else {
      // Update existing user with GitHub info
      const existing = await env.AUTH_KV.get(`user:${email}`);
      if (existing) {
        const data = JSON.parse(existing);
        data.githubId = githubId;
        data.githubLogin = githubLogin;
        data.lastGithubLogin = Date.now();
        await env.AUTH_KV.put(`user:${email}`, JSON.stringify(data));
      }
    }

    // Create session
    const sessionToken = await createSession(env, email, role, 'github');

    // Redirect to dashboard with token
    const baseUrl = getBaseUrl(request);
    const frontendUrl = baseUrl.replace(/^https?:\/\/[^.]+\./, 'https://'); // Remove subdomain
    const redirectUrl = `${frontendUrl}/dashboard.html?token=${sessionToken}`;

    return new Response(null, {
      status: 302,
      headers: {
        'Location': redirectUrl,
        'Cache-Control': 'no-cache'
      }
    });

  } catch (err) {
    console.error('GitHub OAuth error:', err);
    return redirectToLogin('Authentication failed');
  }
}

function redirectToLogin(error) {
  const loginUrl = `login.html?error=${encodeURIComponent(error)}`;
  return new Response(null, {
    status: 302,
    headers: {
      'Location': loginUrl
    }
  });
}

function getBaseUrl(request) {
  const url = new URL(request.url);
  // For production, always use https and main domain
  if (url.hostname.includes('jaethetech.com')) {
    return 'https://jaethetech.com';
  }
  // For development
  return `${url.protocol}//${url.host}`;
}

/* ═════════════════════════════════════════════════════════
   AUTH: App Codes (JTT-prefixed, more secure)
   - Alphanumeric, starts with JTT
   - 2 min TTL, single-use, self-destructs
   ═════════════════════════════════════════════════════════ */

async function handleAppCode(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session) return json({ error: 'Not authenticated' }, 401, cors);

  const email = session.email;

  const issued = await codes(env).issue(email, 'app');
  if (!issued.code) return tooMany(issued, cors);

  const sent = await sendAppCodeEmail(env, email, issued.code);
  if (!sent.ok) {
    await codes(env).cancel(email, 'app');
    return notSent(sent, cors);
  }

  return json({ ok: true, message: 'App code generated', expiresIn: issued.expiresIn }, 200, cors);
}

async function handleVerifyAppCode(request, env, cors) {
  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  const email = clean(body.email);
  const entered = String(body.code || '').trim().toUpperCase();

  if (!email || !entered) {
    return json({ error: 'Email and code required' }, 400, cors);
  }

  if (!entered.startsWith('JTT') || entered.length !== 15) {
    return json({ error: 'Invalid app code format' }, 400, cors);
  }

  // One try only, and it is used up in the same step
  const used = await codes(env).redeem(email, 'app', entered);
  if (!used.ok) {
    return json({ error: used.reason === 'expired' ? 'App code expired or not found. Request a new one.' : 'Invalid code. Request a new one.' }, 401, cors);
  }

  const role = await getRole(env, email);
  if (!role) return json({ error: 'No account found. Sign up first.' }, 403, cors);
  const token = await createSession(env, email, role, 'app');

  return json({ ok: true, token, email, role, source: 'app' }, 200, cors);
}

/* ═════════════════════════════════════════════════════════
   STAFF MANAGEMENT (admin only)
   ═════════════════════════════════════════════════════════ */

async function handleStaffAdd(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session || session.role !== 'admin') {
    return json({ error: 'Admin access required' }, 403, cors);
  }

  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  const email = clean(body.email);
  if (!validEmail(email)) return json({ error: 'Invalid email' }, 400, cors);

  // Don't let admin accidentally overwrite their own role
  if (email === ADMIN_EMAIL) {
    return json({ error: 'Cannot modify admin' }, 400, cors);
  }

  await env.AUTH_KV.put(`user:${email}`, JSON.stringify({
    role: 'staff',
    created: Date.now(),
    addedBy: session.email
  }));

  return json({ ok: true, message: `${email} is now staff` }, 200, cors);
}

async function handleStaffRemove(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session || session.role !== 'admin') {
    return json({ error: 'Admin access required' }, 403, cors);
  }

  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  const email = clean(body.email);
  if (!validEmail(email)) return json({ error: 'Invalid email' }, 400, cors);

  if (email === ADMIN_EMAIL) {
    return json({ error: 'Cannot remove admin' }, 400, cors);
  }

  // Downgrade to user instead of deleting
  const existing = await env.AUTH_KV.get(`user:${email}`);
  if (existing) {
    const data = JSON.parse(existing);
    data.role = 'user';
    await env.AUTH_KV.put(`user:${email}`, JSON.stringify(data));
  }

  return json({ ok: true, message: `${email} removed from staff` }, 200, cors);
}

async function handleStaffList(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session || session.role !== 'admin') {
    return json({ error: 'Admin access required' }, 403, cors);
  }

  // KV list with prefix
  const list = await env.AUTH_KV.list({ prefix: 'user:' });
  const staff = [];

  for (const key of list.keys) {
    const raw = await env.AUTH_KV.get(key.name);
    if (raw) {
      const data = JSON.parse(raw);
      if (data.role === 'staff' || data.role === 'admin') {
        staff.push({
          email: key.name.replace('user:', ''),
          role: data.role,
          created: data.created
        });
      }
    }
  }

  return json({ ok: true, staff }, 200, cors);
}

/* ═════════════════════════════════════════════════════════
   CONTACT FORM (public) + MESSAGES INBOX (admin only)
   Messages live in KV under msg:<id>. The id sorts newest first.
   ═════════════════════════════════════════════════════════ */

async function handleContact(request, env, cors) {
  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);

  // Honeypot: real visitors never fill this in. Pretend success, store nothing.
  if (body.website) return json({ ok: true }, 200, cors);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rl = await rateCheck(env, 'contact:' + ip);
  if (!rl.ok) return json({ error: rl.msg }, 429, cors);

  const name = (typeof body.name === 'string' ? body.name : '').replace(/[\r\n]/g, '').trim();
  const email = clean(typeof body.email === 'string' ? body.email : '');
  const subject = (typeof body.subject === 'string' ? body.subject : '').replace(/[\r\n]/g, '').trim();
  const message = (typeof body.message === 'string' ? body.message : '').replace(/\r\n?/g, '\n').trim();

  if (name.length < 1 || name.length > 100) {
    return json({ error: 'Please enter your name (100 characters or fewer).' }, 400, cors);
  }
  if (!email || email.length > 254 || !validEmail(email)) {
    return json({ error: 'Please enter a valid email address.' }, 400, cors);
  }
  if (subject.length < 1 || subject.length > 150) {
    return json({ error: 'Please enter a subject (150 characters or fewer).' }, 400, cors);
  }
  if (message.length < 10 || message.length > 5000) {
    return json({ error: 'Message must be between 10 and 5000 characters.' }, 400, cors);
  }

  await bumpRate(env, 'contact:' + ip);

  const id = String(9999999999999 - Date.now()).padStart(13, '0') + ':' + crypto.randomUUID();
  const record = { id, name, email, subject, message, created: Date.now(), read: false };
  await env.AUTH_KV.put('msg:' + id, JSON.stringify(record), { expirationTtl: MSG_TTL });

  // Notify the admin. The message is already stored, so a failed email still succeeds.
  const sent = await sendRawEmail(
    env,
    'codes@jaethetech.com',
    ADMIN_EMAIL,
    ('New message: ' + subject).slice(0, 150),
    buildContactEmailHtml(record),
    email
  );
  if (!sent) console.error('Contact notification email failed for message', id);

  return json({ ok: true }, 200, cors);
}

function buildContactEmailHtml(m) {
  const row = (label, value) =>
    '<p style="color:#999;margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:1px;">' + label + '</p>' +
    '<p style="color:#e8e8e8;margin:0 0 16px;font-size:15px;">' + value + '</p>';

  return [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:40px 24px;color:#e8e8e8;background:#1a1a1a;border-radius:10px;">',
    '<h2 style="color:#f0f0f0;margin:0 0 24px;">New contact message</h2>',
    row('From', escapeHtml(m.name)),
    row('Email', escapeHtml(m.email)),
    row('Subject', escapeHtml(m.subject)),
    row('Date', escapeHtml(new Date(m.created).toUTCString())),
    '<div style="background:#0e0e0e;border:1px solid #2a2a2a;border-radius:10px;padding:20px;color:#e8e8e8;font-size:14px;line-height:1.6;">',
    escapeHtml(m.message).replace(/\n/g, '<br>'),
    '</div>',
    '</div>'
  ].join('');
}

async function handleMessagesList(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session || session.role !== 'admin') {
    return json({ error: 'Admin access required' }, 403, cors);
  }

  // Page through all msg: keys, capped at 500
  const keys = [];
  let cursor = undefined;
  do {
    const opts = { prefix: 'msg:' };
    if (cursor) opts.cursor = cursor;
    const page = await env.AUTH_KV.list(opts);
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && keys.length < 500);

  const values = await Promise.all(keys.slice(0, 500).map(k => env.AUTH_KV.get(k.name)));
  const messages = [];
  for (const raw of values) {
    if (!raw) continue;
    try { messages.push(JSON.parse(raw)); } catch { /* skip corrupt entry */ }
  }

  // Newest first: the id prefix already sorts that way, but sort on created to be sure
  messages.sort((a, b) => (b.created || 0) - (a.created || 0));
  const unread = messages.filter(m => !m.read).length;

  return json({ ok: true, messages, unread }, 200, cors);
}

async function handleMessageRead(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session || session.role !== 'admin') {
    return json({ error: 'Admin access required' }, 403, cors);
  }

  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  if (typeof body.id !== 'string' || !MSG_ID_RE.test(body.id)) {
    return json({ error: 'Invalid message id' }, 400, cors);
  }
  if (typeof body.read !== 'boolean') {
    return json({ error: 'read must be true or false' }, 400, cors);
  }

  const key = 'msg:' + body.id;
  const raw = await env.AUTH_KV.get(key);
  if (!raw) return json({ error: 'Message not found' }, 404, cors);

  const data = JSON.parse(raw);
  data.read = body.read;
  await env.AUTH_KV.put(key, JSON.stringify(data), { expirationTtl: MSG_TTL });

  return json({ ok: true }, 200, cors);
}

async function handleMessageDelete(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session || session.role !== 'admin') {
    return json({ error: 'Admin access required' }, 403, cors);
  }

  const body = await safeJson(request);
  if (!body) return json({ error: 'Invalid request' }, 400, cors);
  if (typeof body.id !== 'string' || !MSG_ID_RE.test(body.id)) {
    return json({ error: 'Invalid message id' }, 400, cors);
  }

  await env.AUTH_KV.delete('msg:' + body.id);

  return json({ ok: true }, 200, cors);
}

/* ═════════════════════════════════════════════════════════
   USER ROLE CHECK + SESSION CHECK
   ═════════════════════════════════════════════════════════ */

async function handleGetRole(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session) return json({ error: 'Not authenticated' }, 401, cors);

  return json({ ok: true, email: session.email, role: session.role }, 200, cors);
}

async function handleSessionCheck(request, env, cors) {
  const session = await authRequired(request, env);
  if (!session) return json({ valid: false }, 200, cors);
  return json({ valid: true, email: session.email, role: session.role }, 200, cors);
}

/* ═════════════════════════════════════════════════════════
   HELPERS
   ═════════════════════════════════════════════════════════ */

function clean(str) {
  return (str || '').trim().toLowerCase();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function getRole(env, email) {
  if (email === ADMIN_EMAIL) return 'admin';
  const raw = await env.AUTH_KV.get(`user:${email}`);
  if (!raw) return null;
  return JSON.parse(raw).role || 'user';
}

// Every code goes through one place, so it can promise no duplicates
function codes(env) {
  return env.LOGIN_CODES.get(env.LOGIN_CODES.idFromName('codes'));
}

function notSent(sent, cors) {
  if (sent.reason === 'busy') return json({ error: 'A lot of people are logging in right now. Try again in a minute.', retryAfter: 60 }, 429, cors);
  if (sent.reason === 'refused') return json({ error: "That address didn't accept our email. Check it for typos." }, 422, cors);
  return json({ error: "We couldn't send your code. Try again in a few minutes." }, 503, cors);
}

// Stops one visitor using up everyone's sign-up emails. Cloudflare counts it for a minute and we never store it.
async function tooManySignups(request, env) {
  return env.SIGNUP_LIMIT && !(await env.SIGNUP_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' })).success;
}

function tooMany(issued, cors) {
  const s = issued.seconds;
  const msg = issued.reason === 'wait' ? `A code was just sent. You can ask for another in ${s} seconds.`
    : issued.reason === 'limit' ? `Too many codes requested. Try again in ${Math.ceil(s / 60)} minute${s > 60 ? 's' : ''}.`
    : 'We are busy right now. Try again later.';
  return json({ error: msg, retryAfter: s }, 429, cors);
}

async function rateCheck(env, key) {
  const count = parseInt(await env.AUTH_KV.get(`rate:${key}`) || '0');
  if (count >= RATE_LIMIT) {
    return { ok: false, msg: 'Too many requests. Try again in 15 minutes.' };
  }
  return { ok: true };
}

async function bumpRate(env, key) {
  const rlKey = `rate:${key}`;
  const count = parseInt(await env.AUTH_KV.get(rlKey) || '0');
  await env.AUTH_KV.put(rlKey, String(count + 1), { expirationTtl: RATE_WINDOW });
}

async function createSession(env, email, role, source) {
  const tokenArr = new Uint8Array(32);
  crypto.getRandomValues(tokenArr);
  const token = Array.from(tokenArr).map(b => b.toString(16).padStart(2, '0')).join('');

  await env.AUTH_KV.put(`session:${token}`, JSON.stringify({
    email, role: role || 'user', source: source || 'web', created: Date.now()
  }), { expirationTtl: SESSION_TTL });

  return token;
}

async function authRequired(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;

  const token = authHeader.slice(7).trim();
  if (!token || token.length !== 64) return null;

  const raw = await env.AUTH_KV.get(`session:${token}`);
  if (!raw) return null;

  return JSON.parse(raw);
}

/* ═════════════════════════════════════════════════════════
   EMAIL: Website Login Code
   ═════════════════════════════════════════════════════════ */

async function sendCodeEmail(env, toEmail, code, isSignup) {
  const vps = await mailCode(env, isSignup ? "signup" : "login", toEmail, code);
  if (vps.ok) return vps;
  const fromAddr = 'codes@jaethetech.com';
  const subject = isSignup
    ? 'Welcome to JaeTheTech — verify your email'
    : 'Your JaeTheTech login code';

  const heading = isSignup ? 'Welcome to JaeTheTech' : 'Login Verification';
  const subtext = isSignup
    ? 'Verify your email to complete signup'
    : 'Login verification code';

  const html = [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:40px 24px;color:#e8e8e8;background:#1a1a1a;border-radius:10px;">',
    '<h2 style="color:#f0f0f0;margin:0 0 8px;">' + heading + '</h2>',
    '<p style="color:#999;margin:0 0 24px;font-size:14px;">' + subtext + '</p>',
    '<div style="background:#0e0e0e;border:1px solid #2a2a2a;border-radius:10px;padding:24px;text-align:center;margin-bottom:24px;">',
    '<span style="font-size:36px;font-weight:800;letter-spacing:8px;color:#f0f0f0;font-family:SF Mono,Cascadia Code,Consolas,monospace;">' + code + '</span>',
    '</div>',
    '<p style="color:#666;font-size:13px;margin:0;">This code expires in <strong style="color:#b0b0b0;">5 minutes</strong> and self-destructs after use.</p>',
    '<p style="color:#666;font-size:13px;margin:8px 0 0;">If you did not request this, ignore this email.</p>',
    '<hr style="border:none;border-top:1px solid #2a2a2a;margin:24px 0;">',
    '<p style="color:#444;font-size:11px;margin:0;">We never store passwords or codes. Everything is disposable.</p>',
    '</div>'
  ].join('');

  // Backup: Cloudflare can still reach addresses verified in the account, so the owner is never locked out
  return (await sendRawEmail(env, fromAddr, toEmail, subject, html)) ? { ok: true } : vps;
}

/* ═════════════════════════════════════════════════════════
   EMAIL: App Code (JTT-prefixed)
   ═════════════════════════════════════════════════════════ */

async function sendAppCodeEmail(env, toEmail, code) {
  const vps = await mailCode(env, "app", toEmail, code);
  if (vps.ok) return vps;
  const fromAddr = 'codes@jaethetech.com';
  const subject = 'Your JaeTheTech app code';

  const html = [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:40px 24px;color:#e8e8e8;background:#1a1a1a;border-radius:10px;">',
    '<h2 style="color:#f0f0f0;margin:0 0 8px;">App Authentication</h2>',
    '<p style="color:#999;margin:0 0 6px;font-size:14px;">Secure app code — single use only</p>',
    '<p style="color:#d9534f;margin:0 0 24px;font-size:12px;font-weight:600;">⚠ This code expires in 2 minutes</p>',
    '<div style="background:#0e0e0e;border:1px solid #2a2a2a;border-radius:10px;padding:24px;text-align:center;margin-bottom:24px;">',
    '<span style="font-size:24px;font-weight:800;letter-spacing:4px;color:#f0f0f0;font-family:SF Mono,Cascadia Code,Consolas,monospace;">' + code + '</span>',
    '</div>',
    '<p style="color:#666;font-size:13px;margin:0;">This code <strong style="color:#b0b0b0;">self-destructs</strong> immediately after use. No retries.</p>',
    '<p style="color:#666;font-size:13px;margin:8px 0 0;">If you didn\'t request this, someone has your session. Log out immediately.</p>',
    '</div>'
  ].join('');

  // Backup: Cloudflare can still reach addresses verified in the account, so the owner is never locked out
  return (await sendRawEmail(env, fromAddr, toEmail, subject, html)) ? { ok: true } : vps;
}

/* ═════════════════════════════════════════════════════════
   EMAIL: Raw send via Cloudflare Email Routing
   ═════════════════════════════════════════════════════════ */

// Email headers only allow plain ASCII, so anything else is encoded
function headerText(text) {
  const line = String(text).replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(line)) return line;
  return '=?UTF-8?B?' + btoa(String.fromCharCode(...new TextEncoder().encode(line))) + '?=';
}

async function sendRawEmail(env, from, to, subject, html, replyTo) {
  const msgId = crypto.randomUUID();
  const headers = [
    'From: JaeTheTech <' + from + '>',
    'To: ' + to
  ];
  if (replyTo && validEmail(replyTo)) headers.push('Reply-To: ' + replyTo);
  const raw = headers.concat([
    'Subject: ' + headerText(subject),
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + msgId + '@jaethetech.com>',
    '',
    html
  ]).join('\r\n');

  try {
    const msg = new EmailMessage(from, to, raw);
    await env.SEND_EMAIL.send(msg);
    return true;
  } catch (err) {
    console.error('Email send error:', err);
    return false;
  }
}

/* ── Safe JSON Parser ──────────────────────────────────── */
async function safeJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/* ── JSON Response Helper ──────────────────────────────── */
function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}