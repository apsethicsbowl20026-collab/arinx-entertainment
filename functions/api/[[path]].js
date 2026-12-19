import catalog from '../../web/catalog.json';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers}});
const fail = (message, status = 400) => json({error: message}, status);
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const hash = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
// Cloudflare Workers caps PBKDF2 at 100,000 iterations.
const passwordHash = async (password, salt) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', salt:new TextEncoder().encode(salt), iterations:100000}, key, 256));
};
const cookie = (token, age) => `arinx_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const OWNER_EMAIL = 'sujeetraut217@gmail.com';
const effectiveRole = u => String(u?.email || '').toLowerCase() === OWNER_EMAIL ? 'owner' : (u?.role || 'user');
const publicUser = u => u ? {id: u.id, name: u.name, email: u.email || '', role: effectiveRole(u), panel: effectiveRole(u) === 'owner' ? 'owner' : effectiveRole(u) === 'admin' ? 'admin' : null} : null;
const isAdmin = u => !!u && (u.role === 'admin' || u.role === 'owner');
const isOwner = u => !!u && u.role === 'owner';
const CATEGORIES = ['Entertainment','Animation','Movies','Science','Gaming','Music','Sports','Education','Technology','Coding'];
const R2_UPLOAD_LIMIT = 50 * 1024 * 1024;
const D1_UPLOAD_LIMIT = 16 * 1024 * 1024;
const CHUNK_SIZE = 512 * 1024;
const MEDIA_KEYS = {
  video: id => `videos/${id}`,
  thumb: id => `thumbs/${id}`,
  image: id => `images/${id}`
};
const r2Ready = env => !!env.MEDIA;
async function putObject(env, key, body, contentType) {
  await env.MEDIA.put(key, body, {httpMetadata: {contentType, cacheControl: 'public, max-age=31536000, immutable'}});
}
async function dropObject(env, key) {
  if (!env.MEDIA || !key) return;
  try { await env.MEDIA.delete(key); }
  catch (error) { console.error('R2 delete failed for', key, error); }
}
const AI_MODEL = 'kilo-auto/free';
const KILO_ENDPOINT = 'https://api.kilo.ai/api/gateway/chat/completions';
const KILO_MODELS_ENDPOINT = 'https://api.kilo.ai/api/gateway/models';
const AI_PROVIDERS = {
  kilo: {label: 'Kilo keyless', endpoint: KILO_ENDPOINT, key: false, format: 'openai'},
  openai: {label: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', key: true, format: 'openai'},
  openrouter: {label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', key: true, format: 'openai'},
  groq: {label: 'Groq', endpoint: 'https://api.groq.com/openai/v1/chat/completions', key: true, format: 'openai'},
  mistral: {label: 'Mistral', endpoint: 'https://api.mistral.ai/v1/chat/completions', key: true, format: 'openai'},
  gemini: {label: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: true, format: 'openai'},
  anthropic: {label: 'Anthropic', endpoint: 'https://api.anthropic.com/v1/messages', key: true, format: 'anthropic'},
  custom: {label: 'Custom endpoint', endpoint: '', key: true, format: 'openai'}
};
const DEFAULT_MODELS = [
  {id: 'kilo-auto/free', name: 'Kilo Auto Free'},
  {id: 'nvidia/nemotron-3.5-super-vl:free', name: 'Nemotron 3.5 Super VL (free)'},
  {id: 'z-ai/glm-5:free', name: 'GLM 5 (free)'},
  {id: 'minimax/minimax-m2.1:free', name: 'MiniMax M2.1 (free)'}
];
function providerConfig(body = {}) {
  const id = String(body.provider || 'kilo').slice(0, 30);
  const base = AI_PROVIDERS[id] || AI_PROVIDERS.kilo;
  const custom = String(body.baseUrl || body.endpoint || '').trim();
  let endpoint = base.endpoint;
  if (id === 'custom' && /^https:\/\/[^\s]{6,500}$/.test(custom)) endpoint = custom;
  const key = String(body.apiKey || '').trim().slice(0, 400);
  if (base.key && !key) return {error: `${base.label} needs an API key. Choose Kilo keyless or paste your key.`};
  if (id === 'custom' && !endpoint) return {error: 'Enter a valid https:// endpoint for your custom provider.'};
  const model = String(body.model || AI_MODEL).trim().slice(0, 120);
  if (!model) return {error: 'Choose a model for this provider.'};
  const headers = {'Content-Type': 'application/json'};
  if (key) {
    if (base.format === 'anthropic') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01'; }
    else headers.Authorization = `Bearer ${key}`;
  }
  return {id, label: base.label, endpoint, format: base.format, key, model, headers, keyless: !base.key};
}
const AI_SYSTEM = `You are Arinx AI. Reply ONLY with one finished HTML file (no markdown, no JSON, no explanation). 16:9 cinematic deep-blue scene: layered gradients, glow, particles/depth, smooth CSS motion for 20s+, elegant caption. No scripts or external assets. End with </html>.`;
function extractHtmlDocument(text) {
  const cleaned = String(text || '').replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = cleaned.search(/<!doctype html|<html[\s>]/i);
  if (start >= 0) return cleaned.slice(start);
  const lower = cleaned.toLowerCase();
  const bodyAt = lower.indexOf('<body');
  if (bodyAt >= 0 || cleaned.includes('<')) {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#040914;color:#eaf3ff;font-family:system-ui;overflow:hidden}.stage{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}</style></head><body><div class="stage">${cleaned}</div></body></html>`;
  }
  return '';
}
function htmlTitle(html, fallback) {
  const match = String(html || '').match(/<title[^>]*>([^<]+)<\/title>/i) || String(html || '').match(/<h1[^>]*>([^<]+)<\/h1>/i);
  return CLEAN(match?.[1]).slice(0, 120) || fallback || 'Arinx AI creation';
}
function sanitizeArtifactHtml(input) {
  return String(input || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/href\s*=\s*(?:"javascript:[^"]*"|'javascript:[^']*')/gi, 'href="#"')
    .slice(0, 120000);
}
function kiloInstruction(code, prompt) {
  return `Create a polished animated video scene from this idea.\n\nPrompt: ${prompt || 'Turn this code into a short cinematic video.'}\n\nCode/subject:\n${code || '(none)'}`;
}
async function fetchText(config, code, prompt, stream) {
  const messages = [{role: 'system', content: AI_SYSTEM}, {role: 'user', content: kiloInstruction(code, prompt)}];
  const body = config.format === 'anthropic'
    ? {model: config.model, system: AI_SYSTEM, messages: [{role: 'user', content: kiloInstruction(code, prompt)}], max_tokens: 6000, stream: !!stream}
    : {model: config.model, messages, max_tokens: 6000, temperature: 0.7, stream: !!stream};
  const response = await fetch(config.endpoint, {
    method: 'POST',
    headers: {...config.headers, ...(stream ? {Accept: 'text/event-stream'} : {})},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(stream ? 240000 : 150000)
  });
  if (!response.ok) {
    let message = '';
    try { const data = await response.json(); message = String(data?.error?.message || data?.error || '').slice(0, 160); } catch { /* ignore */ }
    throw new Error(`Arinx AI could not reach ${config.label} (${response.status})${message ? ' · ' + message : ''}.`);
  }
  return response;
}
function textFromCompletion(data, format) {
  if (format === 'anthropic') return String((data?.content || []).map(part => part.text || '').join('')).trim();
  const message = data?.choices?.[0]?.message || {};
  return String(message.content || message.reasoning || '').trim();
}
function deltaFromEvent(parsed, format) {
  if (format === 'anthropic') return String(parsed?.delta?.text || '');
  return String(parsed?.choices?.[0]?.delta?.content || parsed?.choices?.[0]?.message?.content || '');
}
function isCompleteHtml(html) {
  return /<\/html>/i.test(String(html || '')) && String(html || '').length >= 150;
}
function repairHtml(html) {
  let out = String(html || '');
  if (!out.includes('<')) return out;
  out = out.replace(/<[^>]*$/, '');
  if (/<svg[\s>]/i.test(out) && !/<\/svg>/i.test(out)) out += '</svg>';
  if (!/<\/body>/i.test(out)) out += '</body>';
  if (!/<\/html>/i.test(out)) out += '</html>';
  return out;
}
async function generateArtifact(code, prompt, titleHint = '', config = providerConfig({})) {
  let best = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetchText(config, code, prompt, false);
    const data = await response.json();
    let text = textFromCompletion(data, config.format);
    if (!extractHtmlDocument(text) && config.format === 'openai') text = String(data?.choices?.[0]?.message?.reasoning || '');
    const candidate = sanitizeArtifactHtml(extractHtmlDocument(text));
    const routed = String(data.model || config.model).slice(0, 120);
    if (candidate.includes('<') && (!best || candidate.length > best.html.length)) {
      best = {
        title: htmlTitle(candidate, titleHint),
        description: CLEAN(prompt || code.slice(0, 160)).slice(0, 5000) || 'Made with ARINX AI from code.',
        html: candidate,
        model: routed,
        raw: text
      };
    }
    if (isCompleteHtml(candidate)) return best;
  }
  if (!best) throw new Error('Kilo did not return a video scene. Try again with a shorter prompt.');
  best.html = repairHtml(best.html);
  return best;
}
async function createAiVideo(db, user, body, generated) {
  const category = CATEGORIES.includes(body.category) ? body.category : 'Technology';
  const duration = Math.min(Math.max(Number(body.durationSec) || 30, 10), 180);
  const creator = user?.id || await aiSystemUser(db);
  const id = crypto.randomUUID();
  const rawCode = CLEAN(body.code).slice(0, 16000), rawPrompt = CLEAN(body.prompt).slice(0, 2000);
  await db.prepare('INSERT INTO videos (id,user_id,title,description,category,object_key,content_type,created_at,source_url,embed_type,provider,duration_sec,thumb_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, creator, generated.title, generated.description, category, '', 'text/html', Date.now(), '', 'artifact', 'arinx-ai', duration, '').run();
  await db.prepare('INSERT INTO ai_artifacts (video_id,html,prompt,model,created_at) VALUES (?,?,?,?,?)')
    .bind(id, generated.html, `${rawPrompt}\n${rawCode}`.slice(0, 4000), generated.model, Date.now()).run();
  return {
    id,
    title: generated.title,
    description: generated.description,
    author: user?.name || 'ARINX AI',
    authorRole: user?.role || 'user',
    provider: 'arinx-ai',
    embed: {type: 'artifact', url: `/api/artifact/${id}`},
    durationSec: duration,
    model: generated.model
  };
}
const SUSPENSION_PRESETS = {'1h': 60, '24h': 1440, '1d': 1440, '7d': 10080, '1w': 10080, '30d': 43200, '1mo': 43200, '90d': 129600, '365d': 525600, '1y': 525600, '5y': 2628000};
function parseDurationMinutes(body, actor, kind = 'suspension') {
  const raw = String(body.duration || body.preset || '').toLowerCase();
  if (raw === 'forever' || raw === 'indefinite' || body.until === 'restore') {
    if (!isOwner(actor)) return {error: kind === 'suspension' ? 'Admins can only suspend accounts temporarily.' : 'Admins can only take videos down temporarily.'};
    return {minutes: 0, forever: true};
  }
  let minutes = SUSPENSION_PRESETS[raw] || Number(body.minutes) || 1440;
  if (!Number.isFinite(minutes) || minutes <= 0) minutes = 1440;
  const adminCap = 43200;
  const ownerCap = 5256000;
  const cap = isOwner(actor) ? ownerCap : adminCap;
  if (!isOwner(actor) && minutes > cap) return {error: kind === 'suspension' ? 'Admins can only suspend accounts for up to 30 days.' : 'Admins can only take videos down for up to 30 days.'};
  return {minutes: Math.min(Math.max(Math.round(minutes), 5), cap), forever: false};
}
function activeTakedown(video, now = Date.now()) {
  return !!video?.taken_down && (!video.taken_down_until || video.taken_down_until > now);
}
async function aiSystemUser(db) {
  const id = 'arinx-ai-system';
  if (!await db.prepare('SELECT id FROM users WHERE id=?').bind(id).first()) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await db.prepare('INSERT OR IGNORE INTO users (id,email,name,password,salt,created_at) VALUES (?,?,?,?,?,?)')
      .bind(id, 'ai@arinx.internal', 'ARINX AI', hex(crypto.getRandomValues(new Uint8Array(32))), salt, Date.now()).run();
  }
  return id;
}
function suspensionOf(user) {
  if (!user || !user.suspended) return null;
  if (user.suspended_until && user.suspended_until <= Date.now()) return null;
  return user.suspended_until ? `until ${new Date(user.suspended_until).toLocaleString()}` : 'until restored by an admin';
}
function canManageTarget(actor, target) {
  if (!target || target.role === 'owner') return 'The owner account cannot be managed.';
  if (target.id === actor.id) return 'You cannot manage your own account.';
  if (actor.role !== 'owner' && target.role !== 'user') return 'Admins can only manage regular member accounts.';
  return null;
}
const POSTER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const POST_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const POST_IMAGE_LIMIT = 6 * 1024 * 1024;
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']);
const CLEAN = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();

async function currentUser(req, db) {
  const token = req.headers.get('Cookie')?.match(/(?:^|;\s*)arinx_session=([a-f0-9]+)/)?.[1];
  if (!token) return null;
  const account = await db.prepare('SELECT u.id, u.name, u.email, u.role, u.suspended, u.suspended_until FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').bind(await hash(token), Date.now()).first();
  if (!account) return null;
  account.role = effectiveRole(account);
  if (account.role === 'owner' && account.email && String(account.email).toLowerCase() === OWNER_EMAIL) {
    try { await db.prepare("UPDATE users SET role='owner' WHERE email=? AND role<>'owner'").bind(account.email).run(); } catch { /* session still works */ }
  }
  if (account.suspended && account.suspended_until && account.suspended_until <= Date.now()) {
    await db.prepare('UPDATE users SET suspended=0,suspended_until=0 WHERE id=?').bind(account.id).run();
    account.suspended = 0;
  }
  if (suspensionOf(account)) {
    await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(account.id).run();
    return null;
  }
  return {id: account.id, name: account.name, email: account.email, role: account.role};
}
async function session(db, user) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await hash(token), user.id, Date.now()+30*86400000).run();
  return token;
}
async function videoExists(db, id) {
  if (catalog.some(v => v.id === id)) return true;
  return !!await db.prepare('SELECT id FROM videos WHERE id=?').bind(id).first();
}

function safeUrl(value) {
  if (!value) return '';
  try {
    const u = new URL(String(value));
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : '';
  } catch { return ''; }
}
function normalizeUrl(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 2048) return null;
  try {
    const u = new URL(text);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    u.hash = '';
    return u;
  } catch { return null; }
}
function youtubeId(value) {
  return String(value || '').match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1] || '';
}
function vimeoId(value) {
  return String(value || '').match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1] || '';
}
function archiveId(value) {
  return String(value || '').match(/archive\.org\/(?:details|embed)\/([^/?#]+)/)?.[1] || '';
}
function embedInfo(v) {
  if (v.embed_type === 'artifact') return {type: 'artifact', id: v.id, url: `/api/artifact/${v.id}`};
  if (!['youtube', 'vimeo', 'archive'].includes(v.embed_type)) return null;
  const id = v.embed_type === 'youtube' ? youtubeId(v.source_url) : v.embed_type === 'vimeo' ? vimeoId(v.source_url) : archiveId(v.source_url);
  if (!id) return null;
  const url = v.embed_type === 'youtube'
    ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`
    : v.embed_type === 'vimeo'
      ? `https://player.vimeo.com/video/${id}?autoplay=1`
      : `https://archive.org/embed/${id}`;
  return {type: v.embed_type, id, url};
}
function mapManagedVideo(v) {
  const embed = embedInfo(v);
  const hasThumb = !!(v.hasThumb ?? v.has_thumb);
  const provider = v.provider || (v.object_key ? 'r2' : 'd1');
  return {
    id: v.id,
    title: v.title,
    description: v.description,
    category: v.category,
    createdAt: v.createdAt,
    creatorId: v.creatorId,
    author: v.author,
    authorEmail: v.authorEmail || '',
    authorRole: effectiveRole({email: v.authorEmail, role: v.authorRole}),
    url: embed ? '' : `/api/media/${v.id}`,
    embed,
    thumb: v.thumb_url || (hasThumb ? `/api/thumb/${v.id}` : ''),
    durationSec: v.duration_sec || 0,
    short: !!v.is_short,
    live: !!v.is_live,
    sourceUrl: v.source_url || '',
    provider,
    license: provider === 'external' ? 'Published from an external source' : provider === 'arinx-ai' ? 'Made with ARINX AI · keyless Kilo model' : 'Uploaded by creator'
  };
}
async function resolveImageUrl(db, raw) {
  const text = String(raw || '').trim();
  const local = text.match(/^\/api\/post-image\/([a-zA-Z0-9_-]+)$/);
  if (local) {
    const row = await db.prepare('SELECT 1 FROM post_images WHERE id=?').bind(local[1]).first();
    return row ? text : '';
  }
  return normalizeUrl(text)?.toString() || '';
}
function mapNotification(n) {
  return {id: n.id, type: n.type, title: n.title, body: n.body, read: !!n.read, createdAt: n.created_at};
}
async function notifyUser(db, userId, type, title, message) {
  await db.prepare('INSERT INTO notifications (id,user_id,type,title,body,read,created_at) VALUES (?,?,?,?,?,0,?)')
    .bind(crypto.randomUUID(), userId, type, title.slice(0, 120), message.slice(0, 1000), Date.now()).run();
}
function mapPost(p) {
  return {
    id: p.id, body: p.body, userId: p.user_id || p.userId,
    author: p.name, authorEmail: p.authorEmail || '',
    authorRole: effectiveRole({email: p.authorEmail, role: p.authorRole}),
    imageUrl: p.image_url || '', linkUrl: p.link_url || '', createdAt: p.created_at || p.createdAt
  };
}
const visibleEpisode = 'NOT (v.taken_down=1 AND (v.taken_down_until=0 OR v.taken_down_until>?))';
const episodeSelect = `v.id,v.title,v.description,v.category,v.created_at AS createdAt,v.object_key,v.source_url,v.embed_type,v.provider,v.duration_sec,v.thumb_url,v.is_short,v.is_live,u.id AS creatorId,u.name AS author,u.email AS authorEmail,u.role AS authorRole,EXISTS(SELECT 1 FROM video_thumbs t WHERE t.video_id=v.id) AS hasThumb`;

async function oembed(url) {
  try {
    const response = await fetch(url, {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(4000)});
    if (!response.ok) return null;
    return await response.json();
  } catch { return null; }
}
function fileTitle(url) {
  const name = decodeURIComponent(url.pathname.split('/').pop() || 'Video');
  return CLEAN(name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')).slice(0, 120) || 'Untitled video';
}
async function parseVideoLink(url) {
  const raw = url.toString();
  let id = youtubeId(raw);
  if (id) {
    const canonical = `https://www.youtube.com/watch?v=${id}`;
    const meta = await oembed(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`);
    return {
      embedType: 'youtube',
      sourceUrl: canonical,
      thumbUrl: safeUrl(meta?.thumbnail_url) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      title: CLEAN(meta?.title).slice(0, 120),
      author: CLEAN(meta?.author_name).slice(0, 80)
    };
  }
  id = vimeoId(raw);
  if (id) {
    const canonical = `https://vimeo.com/${id}`;
    const meta = await oembed(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(canonical)}`);
    return {
      embedType: 'vimeo',
      sourceUrl: canonical,
      thumbUrl: safeUrl(meta?.thumbnail_url),
      title: CLEAN(meta?.title).slice(0, 120),
      author: CLEAN(meta?.author_name).slice(0, 80)
    };
  }
  id = archiveId(raw);
  if (id) {
    return {
      embedType: 'archive',
      sourceUrl: `https://archive.org/details/${id}`,
      thumbUrl: `https://archive.org/services/img/${id}`,
      title: `Internet Archive · ${CLEAN(id).slice(0, 80)}`,
      author: 'Internet Archive'
    };
  }
  if (/\.(mp4|webm|mov|m4v|ogv)$/i.test(url.pathname)) {
    return {embedType: 'direct', sourceUrl: url.toString(), thumbUrl: '', title: fileTitle(url), author: ''};
  }
  return null;
}
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || ''));
  if (!match || (!match[1] && !match[2])) return null;
  let start, end;
  if (!match[1]) {
    const suffix = Math.min(Number(match[2]) || 0, size);
    start = size - suffix;
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return {invalid: true};
  return {start, end};
}

async function storeChunks(db, id, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (let offset = 0, index = 0; offset < bytes.length; offset += CHUNK_SIZE, index++) {
    const slice = bytes.subarray(offset, Math.min(offset + CHUNK_SIZE, bytes.length));
    await db.prepare('INSERT INTO media_chunks (video_id,idx,bytes) VALUES (?,?,?)').bind(id, index, slice).run();
  }
  return bytes.length;
}

async function deleteVideoCascade(db, env, id) {
  const video = await db.prepare('SELECT id,object_key FROM videos WHERE id=?').bind(id).first();
  if (!video) return false;
  await dropObject(env, video.object_key);
  await dropObject(env, MEDIA_KEYS.thumb(id));
  await db.prepare('DELETE FROM media_chunks WHERE video_id=?').bind(id).run();
  await db.prepare('DELETE FROM video_thumbs WHERE video_id=?').bind(id).run();
  await db.prepare('DELETE FROM ai_artifacts WHERE video_id=?').bind(id).run();
  await db.prepare('DELETE FROM likes WHERE video_id=?').bind(id).run();
  await db.prepare('DELETE FROM comments WHERE video_id=?').bind(id).run();
  await db.prepare('DELETE FROM series_episodes WHERE video_id=?').bind(id).run();
  await db.prepare('DELETE FROM videos WHERE id=?').bind(id).run();
  return true;
}

export async function onRequest({request:req, env}) {
  const url = new URL(req.url), path = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, ''), method = req.method;
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = req.headers.get('Origin');
    if (!origin || origin !== url.origin) return fail('Invalid request origin', 403);
  }
  const db = env.DB;
  if (path === 'health' && (method === 'GET' || method === 'HEAD')) {
    const r2 = r2Ready(env);
    const health = {
      ok: true,
      bindings: {db: !!db, media: r2},
      database: db ? 'ok' : 'not-configured',
      storage: r2 ? 'r2' : 'd1',
      r2,
      storageNote: r2
        ? 'Videos and images are stored in R2; D1 holds text and metadata only.'
        : 'R2 is not enabled on this Cloudflare account yet, so uploads temporarily fall back to D1. Enable R2, bind it as MEDIA, and redeploy to finish the split.',
      uploadLimitMB: Math.floor((r2 ? R2_UPLOAD_LIMIT : D1_UPLOAD_LIMIT) / 1048576),
      ai: {provider: 'kilo', model: AI_MODEL, keyless: true}
    };
    if (db) {
      try { await db.prepare('SELECT 1 AS ok').first(); }
      catch (error) { console.error('Health check query failed', error); health.ok = false; health.database = 'error'; }
    } else {
      health.ok = false;
    }
    return json(health, health.ok ? 200 : 503);
  }
  if (!db) return fail('The platform database is not configured. In the Cloudflare dashboard, add a D1 database binding named "DB" (Workers & Pages → your project → Settings → Bindings), then redeploy the project so the binding takes effect. See /api/health.', 503);
  try {
    const user = await currentUser(req, db);

    if (path === 'auth' && method === 'GET') return json({user: publicUser(user)});
    if (path === 'auth' && method === 'POST') {
      const body = await req.json();
      if (body.action === 'logout') {
        const token = req.headers.get('Cookie')?.match(/(?:^|;\s*)arinx_session=([a-f0-9]+)/)?.[1];
        if (token) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hash(token)).run();
        return json({ok: true}, 200, {'Set-Cookie': cookie('', 0)});
      }
      const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
      if (body.action === 'register') {
        const name = String(body.name || '').trim();
        if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254 || name.length < 2 || name.length > 60 || password.length < 8 || password.length > 200) return fail('Enter a valid name, email, and password of at least 8 characters.');
        if (await db.prepare('SELECT id FROM users WHERE email=?').bind(email).first()) return fail('An account already exists for this email.', 409);
        const id = crypto.randomUUID(), salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        await db.prepare('INSERT INTO users (id,email,name,password,salt,created_at) VALUES (?,?,?,?,?,?)').bind(id, email, name, await passwordHash(password, salt), salt, Date.now()).run();
        const account = {id, name, email, role: effectiveRole({email, role: 'user'})};
        return json({user: account}, 201, {'Set-Cookie': cookie(await session(db, account), 2592000)});
      }
      if (body.action === 'login') {
        const account = await db.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
        if (!account || (await passwordHash(password, account.salt)) !== account.password) return fail('Incorrect email or password.', 401);
        if (account.suspended && account.suspended_until && account.suspended_until <= Date.now()) {
          await db.prepare('UPDATE users SET suspended=0,suspended_until=0 WHERE id=?').bind(account.id).run();
          account.suspended = 0;
          account.suspended_until = 0;
        }
        const suspended = suspensionOf(account);
        if (suspended) return fail(`This account is suspended ${suspended}.`, 403);
        return json({user: publicUser(account)}, 200, {'Set-Cookie': cookie(await session(db, account), 2592000)});
      }
      return fail('Unknown action');
    }

    if (path === 'videos' && method === 'GET') {
      const now = Date.now();
      const rows = await db.prepare(`SELECT v.id,v.title,v.description,v.category,v.created_at AS createdAt,v.object_key,v.source_url,v.embed_type,v.provider,v.duration_sec,v.thumb_url,v.is_short,v.is_live,u.id AS creatorId,u.name AS author,u.email AS authorEmail,u.role AS authorRole,
        EXISTS(SELECT 1 FROM video_thumbs t WHERE t.video_id=v.id) AS hasThumb
        FROM videos v JOIN users u ON u.id=v.user_id
        WHERE NOT (v.taken_down=1 AND (v.taken_down_until=0 OR v.taken_down_until>?))
        ORDER BY v.created_at DESC LIMIT 200`).bind(now).all();
      return json({videos: rows.results.map(mapManagedVideo)});
    }

    if (path === 'videos' && method === 'POST') {
      if (!user) return fail('Sign in to publish a video.', 401);
      const body = await req.json();
      const target = normalizeUrl(body.url);
      if (!target) return fail('Enter a valid http(s) video link.');
      const parsed = await parseVideoLink(target);
      if (!parsed) return fail('Unsupported link. Use YouTube, Vimeo, Internet Archive, or a direct MP4, WebM or MOV URL.');
      if (await db.prepare('SELECT id FROM videos WHERE source_url=?').bind(parsed.sourceUrl).first()) return fail('That video has already been added.', 409);
      const title = (CLEAN(body.title) || parsed.title || 'Untitled video').slice(0, 120);
      const description = CLEAN(body.description).slice(0, 5000);
      const category = CATEGORIES.includes(body.category) ? body.category : 'Entertainment';
      const id = crypto.randomUUID();
      const isShort = ['1', 'true', 'yes'].includes(String(body.isShort || '').toLowerCase()) ? 1 : 0;
      const isLive = ['1', 'true', 'yes'].includes(String(body.isLive || '').toLowerCase()) ? 1 : 0;
      await db.prepare('INSERT INTO videos (id,user_id,title,description,category,object_key,content_type,created_at,source_url,embed_type,provider,duration_sec,thumb_url,is_short,is_live) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, user.id, title, description, category, '', 'video/' + parsed.embedType, Date.now(), parsed.sourceUrl, parsed.embedType, 'external', 0, parsed.thumbUrl || '', isShort, isLive)
        .run();
      return json({id, provider: parsed.embedType, author: parsed.author}, 201);
    }

    if (path.startsWith('thumb/') && method === 'GET') {
      const id = path.slice(6);
      const taken = await db.prepare('SELECT taken_down,taken_down_until FROM videos WHERE id=?').bind(id).first();
      if (taken && activeTakedown(taken)) return fail('This video has been taken down.', 403);
      const row = await db.prepare('SELECT content_type,bytes,object_key FROM video_thumbs WHERE video_id=?').bind(id).first();
      if (!row) return fail('Thumbnail not found.', 404);
      const cached = {'Cache-Control': 'public, max-age=31536000, immutable'};
      if (row.object_key && r2Ready(env)) {
        const object = await env.MEDIA.get(row.object_key);
        if (object) return new Response(object.body, {headers: {...cached, 'Content-Type': row.content_type || 'image/jpeg', 'Content-Length': String(object.size)}});
      }
      if (!row.bytes) return fail('Thumbnail not found.', 404);
      const bytes = new Uint8Array(row.bytes);
      return new Response(bytes, {headers: {...cached, 'Content-Type': row.content_type, 'Content-Length': String(bytes.byteLength)}});
    }

    if (path.startsWith('media/') && method === 'GET') {
      const id = path.slice(6);
      const v = await db.prepare('SELECT id,object_key,content_type,source_url,embed_type,provider,taken_down,taken_down_until FROM videos WHERE id=?').bind(id).first();
      if (!v) return fail('Video not found.', 404);
      if (activeTakedown(v)) return fail('This video has been taken down by a moderator.', 403);
      if (v.provider === 'external' || (!v.object_key && v.source_url)) {
        if (v.embed_type === 'direct') return Response.redirect(safeUrl(v.source_url) || v.source_url, 302);
        return fail('This video plays from its original host.', 400);
      }
      if (r2Ready(env) && v.object_key) {
        const object = await env.MEDIA.get(v.object_key, {range: req.headers});
        if (!object) return fail('Media not found.', 404);
        const headers = new Headers({'Content-Type': v.content_type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=3600'});
        if (object.range) {
          const start = object.range.offset ?? 0, length = object.range.length ?? (object.size - start);
          headers.set('Content-Range', `bytes ${start}-${start + length - 1}/${object.size}`);
          headers.set('Content-Length', String(length));
          return new Response(object.body, {status: 206, headers});
        }
        headers.set('Content-Length', String(object.size));
        return new Response(object.body, {headers});
      }
      const parts = (await db.prepare('SELECT idx,length(bytes) AS len FROM media_chunks WHERE video_id=? ORDER BY idx').bind(id).all()).results;
      if (!parts.length) {
        return fail(env.MEDIA
          ? 'Media not found. The R2 object for this video is missing.'
          : 'Media not found. This video has no stored file.', 404);
      }
      const total = parts.reduce((sum, part) => sum + (part.len || 0), 0);
      let start = 0, end = total - 1, status = 200;
      const range = parseRange(req.headers.get('Range'), total);
      if (range?.invalid) return new Response(null, {status: 416, headers: {'Content-Range': `bytes */${total}`}});
      if (range) { start = range.start; end = range.end; status = 206; }
      const headers = new Headers({
        'Content-Type': v.content_type || 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'public, max-age=3600'
      });
      if (status === 206) headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
      const first = Math.floor(start / CHUNK_SIZE), last = Math.floor(end / CHUNK_SIZE);
      let index = first;
      const body = new ReadableStream({
        async pull(controller) {
          if (index > last) { controller.close(); return; }
          try {
            const row = await db.prepare('SELECT bytes FROM media_chunks WHERE video_id=? AND idx=?').bind(id, index).first();
            if (!row) { controller.error(new Error('Missing media chunk')); return; }
            const chunk = new Uint8Array(row.bytes);
            const from = index === first ? start - first * CHUNK_SIZE : 0;
            const to = index === last ? end - last * CHUNK_SIZE + 1 : chunk.length;
            controller.enqueue(chunk.subarray(from, to));
            index++;
          } catch (error) { controller.error(error); }
        }
      });
      return new Response(body, {status, headers});
    }

    if (path === 'upload' && method === 'POST') {
      if (!user) return fail('Sign in to upload.', 401);
      const r2 = r2Ready(env);
      const limit = r2 ? R2_UPLOAD_LIMIT : D1_UPLOAD_LIMIT;
      const limitMb = Math.floor(limit / 1048576);
      const declared = Number(req.headers.get('Content-Length') || 0);
      if (declared > limit + 2 * 1024 * 1024) return fail(`Videos must be ${limitMb} MB or smaller.`, 413);
      let form;
      try { form = await req.formData(); }
      catch { return fail(`Could not read the upload. Videos must be ${limitMb} MB or smaller.`, 413); }
      const file = form.get('file');
      const title = CLEAN(form.get('title')).slice(0, 120);
      const description = CLEAN(form.get('description')).slice(0, 5000);
      const category = String(form.get('category') || 'Entertainment');
      if (!(file instanceof File) || !VIDEO_TYPES.has(file.type) || file.size === 0 || file.size > limit || !title || !CATEGORIES.includes(category)) {
        return fail(`Provide a title and an MP4, WebM or MOV video up to ${limitMb} MB.`, 400);
      }
      const id = crypto.randomUUID();
      const provider = r2 ? 'r2' : 'd1';
      const key = r2 ? MEDIA_KEYS.video(id) : '';
      const duration = Math.min(Math.max(Number(form.get('duration')) || 0, 0), 86400);
      const isShort = ['1', 'true', 'yes'].includes(String(form.get('isShort') || '').toLowerCase()) ? 1 : 0;
      const isLive = ['1', 'true', 'yes'].includes(String(form.get('isLive') || '').toLowerCase()) ? 1 : 0;
      await db.prepare('INSERT INTO videos (id,user_id,title,description,category,object_key,content_type,created_at,source_url,embed_type,provider,duration_sec,thumb_url,is_short,is_live) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, user.id, title, description, category, key, file.type, Date.now(), '', '', provider, duration, '', isShort, isLive)
        .run();
      try {
        if (r2) await putObject(env, key, await file.arrayBuffer(), file.type);
        else await storeChunks(db, id, file);
        const poster = form.get('poster');
        if (poster instanceof File && poster.size > 0 && poster.size <= 1_500_000 && POSTER_TYPES.has(poster.type)) {
          try {
            if (r2) {
              await putObject(env, MEDIA_KEYS.thumb(id), await poster.arrayBuffer(), poster.type);
              await db.prepare('INSERT OR REPLACE INTO video_thumbs (video_id,content_type,bytes,object_key) VALUES (?,?,NULL,?)')
                .bind(id, poster.type, MEDIA_KEYS.thumb(id)).run();
            } else {
              await db.prepare('INSERT OR REPLACE INTO video_thumbs (video_id,content_type,bytes) VALUES (?,?,?)')
                .bind(id, poster.type, new Uint8Array(await poster.arrayBuffer())).run();
            }
          } catch (error) { console.error('Poster store failed', error); }
        }
      } catch (error) {
        await deleteVideoCascade(db, env, id);
        throw error;
      }
      return json({id, storage: provider}, 201);
    }

    const match = path.match(/^videos\/([^/]+)\/(comments|likes)$/);
    if (match) {
      const [, id, kind] = match;
      if (!(await videoExists(db, id))) return fail('Video not found.', 404);
      if (kind === 'comments' && method === 'GET') {
        const rows = (await db.prepare('SELECT c.id,c.body,c.created_at AS createdAt,u.name,u.email,u.role AS authorRole FROM comments c JOIN users u ON u.id=c.user_id WHERE c.video_id=? ORDER BY c.created_at DESC LIMIT 100').bind(id).all()).results.map(c => ({...c, authorRole: effectiveRole(c)}));
        return json({comments: rows});
      }
      if (kind === 'likes' && method === 'GET') {
        const count = await db.prepare('SELECT COUNT(*) AS count FROM likes WHERE video_id=?').bind(id).first();
        const liked = user && await db.prepare('SELECT 1 AS yes FROM likes WHERE video_id=? AND user_id=?').bind(id, user.id).first();
        return json({count: count.count, liked: !!liked});
      }
      if (method === 'POST') {
        if (!user) return fail('Sign in to continue.', 401);
        if (kind === 'comments') {
          const body = String((await req.json()).body || '').trim();
          if (!body || body.length > 2000) return fail('Comment must be between 1 and 2,000 characters.');
          await db.prepare('INSERT INTO comments (id,video_id,user_id,body,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), id, user.id, body, Date.now()).run();
        } else {
          const exists = await db.prepare('SELECT 1 AS yes FROM likes WHERE video_id=? AND user_id=?').bind(id, user.id).first();
          if (exists) await db.prepare('DELETE FROM likes WHERE video_id=? AND user_id=?').bind(id, user.id).run();
          else await db.prepare('INSERT OR IGNORE INTO likes (video_id,user_id) VALUES (?,?)').bind(id, user.id).run();
        }
        return json({ok: true});
      }
    }

    if (path.startsWith('subscriptions/') && ['GET', 'POST'].includes(method)) {
      const creator = path.slice('subscriptions/'.length);
      if (!await db.prepare('SELECT id FROM users WHERE id=?').bind(creator).first()) return fail('Creator not found.', 404);
      const subscribed = user && await db.prepare('SELECT 1 AS yes FROM subscriptions WHERE creator_id=? AND user_id=?').bind(creator, user.id).first();
      if (method === 'POST') {
        if (!user) return fail('Sign in to subscribe.', 401);
        if (user.id === creator) return fail('You cannot subscribe to yourself.');
        if (subscribed) await db.prepare('DELETE FROM subscriptions WHERE creator_id=? AND user_id=?').bind(creator, user.id).run();
        else await db.prepare('INSERT OR IGNORE INTO subscriptions (creator_id,user_id) VALUES (?,?)').bind(creator, user.id).run();
        return json({subscribed: !subscribed});
      }
      return json({subscribed: !!subscribed});
    }
    if (path === 'subscriptions' && method === 'GET') {
      if (!user) return fail('Sign in to see subscriptions.', 401);
      const rows = await db.prepare('SELECT creator_id FROM subscriptions WHERE user_id=?').bind(user.id).all();
      return json({creators: rows.results.map(r => r.creator_id)});
    }

    if (path === 'arinx-ai/models' && method === 'GET') {
      const providers = Object.entries(AI_PROVIDERS).map(([id, provider]) => ({id, label: provider.label, needsKey: provider.key, format: provider.format}));
      try {
        const response = await fetch(KILO_MODELS_ENDPOINT, {signal: AbortSignal.timeout(9000)});
        if (!response.ok) throw new Error('models unavailable');
        const data = await response.json();
        const models = (data.data || [])
          .filter(item => /:free|kilo-auto\/free/i.test(String(item.id || '')))
          .map(item => ({id: String(item.id).slice(0, 120), name: String(item.name || item.id).slice(0, 120)}))
          .slice(0, 80);
        return json({models: models.length ? models : DEFAULT_MODELS, providers});
      } catch {
        return json({models: DEFAULT_MODELS, providers});
      }
    }

    if (path === 'arinx-ai' && method === 'POST') {
      const body = await req.json();
      const code = CLEAN(body.code).slice(0, 16000);
      const prompt = CLEAN(body.prompt).slice(0, 2000);
      const titleHint = CLEAN(body.title).slice(0, 120);
      if (!code && !prompt) return fail('Describe an idea or paste some code first.');
      const config = providerConfig({...body, model: body.model || String(env.KILO_MODEL || AI_MODEL)});
      if (config.error) return fail(config.error, 400);
      const generated = await generateArtifact(code, prompt, titleHint, config);
      const video = await createAiVideo(db, user, {...body, code, prompt}, generated);
      return json(video, 201);
    }

    if (path === 'arinx-ai/stream' && method === 'POST') {
      const body = await req.json();
      const code = CLEAN(body.code).slice(0, 16000);
      const prompt = CLEAN(body.prompt).slice(0, 2000);
      const titleHint = CLEAN(body.title).slice(0, 120);
      if (!code && !prompt) return fail('Describe an idea or paste some code first.');
      const config = providerConfig({...body, model: body.model || String(env.KILO_MODEL || AI_MODEL)});
      if (config.error) return fail(config.error, 400);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = payload => controller.enqueue(encoder.encode(JSON.stringify(payload) + '\n'));
          let accumulated = '';
          let routedModel = config.model;
          try {
            send({type: 'status', message: `Live from ${config.label} · ${config.model}`});
            const response = await fetchText(config, code, prompt, true);
            const contentType = response.headers.get('content-type') || '';
            if (response.body && (contentType.includes('text/event-stream') || contentType.includes('event-stream'))) {
              const reader = response.body.getReader();
              const decoder = new TextDecoder();
              let buffer = '';
              for (;;) {
                const {done, value} = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, {stream: true});
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() || '';
                for (const line of lines) {
                  const data = line.trim().replace(/^data:\s*/, '');
                  if (!data || data === '[DONE]') continue;
                  try {
                    const parsed = JSON.parse(data);
                    routedModel = String(parsed.model || routedModel).slice(0, 120);
                    const delta = deltaFromEvent(parsed, config.format);
                    if (delta) { accumulated += delta; send({type: 'delta', text: delta}); }
                  } catch { /* ignore partial lines */ }
                }
              }
            } else {
              const data = await response.json();
              routedModel = String(data.model || routedModel).slice(0, 120);
              accumulated = textFromCompletion(data, config.format);
              if (accumulated) send({type: 'delta', text: accumulated});
            }
            let generated = null;
            const streamedHtml = sanitizeArtifactHtml(extractHtmlDocument(accumulated));
            if (isCompleteHtml(streamedHtml)) {
              generated = {
                title: htmlTitle(streamedHtml, titleHint),
                description: CLEAN(prompt || code.slice(0, 160)).slice(0, 5000) || 'Made with ARINX AI from code.',
                html: streamedHtml,
                model: routedModel
              };
            } else {
              send({type: 'status', message: 'Kilo stream was incomplete — generating the full scene…'});
              const fallback = await generateArtifact(code, prompt, titleHint, config);
              accumulated = fallback.raw || fallback.html;
              routedModel = fallback.model;
              send({type: 'delta', text: accumulated});
              generated = {
                title: fallback.title,
                description: fallback.description,
                html: repairHtml(fallback.html),
                model: routedModel
              };
            }
            if (!generated.html.includes('<')) throw new Error('Kilo did not return a video scene. Try again with a shorter prompt.');
            const video = await createAiVideo(db, user, {...body, code, prompt}, generated);
            send({type: 'done', video});
            controller.close();
          } catch (error) {
            try { send({type: 'error', message: error?.message || 'Arinx AI failed. Please try again.'}); } catch { /* closed */ }
            try { controller.close(); } catch { /* closed */ }
          }
        }
      });
      return new Response(stream, {headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }});
    }

    if (path.startsWith('artifact/') && method === 'GET') {
      const id = path.slice('artifact/'.length);
      const taken = await db.prepare('SELECT taken_down,taken_down_until FROM videos WHERE id=?').bind(id).first();
      if (taken && activeTakedown(taken)) return fail('This video has been taken down by a moderator.', 403);
      const row = await db.prepare('SELECT html FROM ai_artifacts WHERE video_id=?').bind(id).first();
      if (!row) return fail('AI video not found.', 404);
      return new Response(row.html, {headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'ALLOWALL',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; media-src data:; font-src data:; script-src 'none'; connect-src 'none'; frame-ancestors 'self'"
      }});
    }

    if (path === 'posts/image' && method === 'POST') {
      if (!user) return fail('Sign in to attach an image.', 401);
      let form;
      try { form = await req.formData(); }
      catch { return fail('Could not read that image.', 400); }
      const file = form.get('file');
      if (!(file instanceof File) || !POST_IMAGE_TYPES.has(file.type) || file.size === 0 || file.size > POST_IMAGE_LIMIT) {
        return fail('Choose a JPG, PNG, WEBP or GIF image under 6 MB.');
      }
      const id = crypto.randomUUID();
      if (r2Ready(env)) {
        await putObject(env, MEDIA_KEYS.image(id), await file.arrayBuffer(), file.type);
        await db.prepare('INSERT INTO post_images (id,content_type,bytes,created_at,object_key) VALUES (?,?,NULL,?,?)')
          .bind(id, file.type, Date.now(), MEDIA_KEYS.image(id)).run();
      } else {
        await db.prepare('INSERT INTO post_images (id,content_type,bytes,created_at) VALUES (?,?,?,?)')
          .bind(id, file.type, new Uint8Array(await file.arrayBuffer()), Date.now()).run();
      }
      return json({id, url: `/api/post-image/${id}`}, 201);
    }
    if (path.startsWith('post-image/') && method === 'GET') {
      const id = path.slice('post-image/'.length);
      const row = await db.prepare('SELECT content_type,bytes,object_key FROM post_images WHERE id=?').bind(id).first();
      if (!row) return fail('Image not found.', 404);
      const cached = {'Cache-Control': 'public, max-age=31536000, immutable'};
      if (row.object_key && r2Ready(env)) {
        const object = await env.MEDIA.get(row.object_key);
        if (object) return new Response(object.body, {headers: {...cached, 'Content-Type': row.content_type || 'image/jpeg', 'Content-Length': String(object.size)}});
      }
      if (!row.bytes) return fail('Image not found.', 404);
      const bytes = new Uint8Array(row.bytes);
      return new Response(bytes, {headers: {...cached, 'Content-Type': row.content_type, 'Content-Length': String(bytes.byteLength)}});
    }

    if (path === 'posts' && method === 'GET') {
      const rows = (await db.prepare('SELECT p.id,p.body,p.image_url,p.link_url,p.created_at AS createdAt,p.user_id,u.name,u.email AS authorEmail,u.role AS authorRole FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 100').all()).results;
      return json({posts: rows.map(mapPost)});
    }
    if (path === 'posts' && method === 'POST') {
      if (!user) return fail('Sign in to share a post.', 401);
      const body = await req.json();
      const text = CLEAN(body.body).slice(0, 2000);
      const linkUrl = normalizeUrl(body.linkUrl)?.toString() || '';
      const imageUrl = await resolveImageUrl(db, body.imageUrl);
      if (body.imageUrl && !imageUrl) return fail('That image is no longer available.');
      if (!text && !imageUrl) return fail('Write something or attach an image.');
      const id = crypto.randomUUID();
      const createdAt = Date.now();
      await db.prepare('INSERT INTO posts (id,user_id,body,image_url,link_url,created_at) VALUES (?,?,?,?,?,?)')
        .bind(id, user.id, text, imageUrl, linkUrl, createdAt).run();
      return json({id, body: text, author: user.name, authorEmail: user.email, authorRole: user.role, userId: user.id, imageUrl, linkUrl, createdAt}, 201);
    }
    const postMatch = path.match(/^posts\/([^/]+)$/);
    if (postMatch && method === 'DELETE') {
      if (!user) return fail('Sign in to continue.', 401);
      const row = await db.prepare('SELECT p.id,p.user_id,p.image_url,u.email,u.role FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?').bind(postMatch[1]).first();
      if (!row) return fail('Post not found.', 404);
      if (row.user_id !== user.id && !isAdmin(user)) return fail('You can only delete your own posts.', 403);
      await db.prepare('DELETE FROM posts WHERE id=?').bind(postMatch[1]).run();
      const localImage = String(row.image_url || '').match(/^\/api\/post-image\/([a-zA-Z0-9_-]+)$/);
      if (localImage) {
        const usedBySeries = await db.prepare('SELECT 1 FROM series WHERE art_url=?').bind(`/api/post-image/${localImage[1]}`).first();
        if (!usedBySeries) {
          const image = await db.prepare('SELECT object_key FROM post_images WHERE id=?').bind(localImage[1]).first();
          await dropObject(env, image?.object_key);
          await db.prepare('DELETE FROM post_images WHERE id=?').bind(localImage[1]).run();
        }
      }
      return json({ok: true});
    }

    if (path === 'series' && method === 'GET') {
      const now = Date.now();
      const rows = (await db.prepare(`SELECT s.*,u.name AS author,u.email AS authorEmail,u.role AS authorRole,
        (SELECT COUNT(*) FROM series_episodes se JOIN videos v ON v.id=se.video_id WHERE se.series_id=s.id AND ${visibleEpisode}) AS episodeCount
        FROM series s JOIN users u ON u.id=s.user_id ORDER BY s.updated_at DESC LIMIT 100`).bind(now).all()).results;
      const list = [];
      for (const s of rows) {
        const first = await db.prepare(`SELECT ${episodeSelect} FROM series_episodes se JOIN videos v ON v.id=se.video_id JOIN users u ON u.id=v.user_id WHERE se.series_id=? AND ${visibleEpisode} ORDER BY se.position LIMIT 1`).bind(s.id, now).first();
        list.push({
          id: s.id, title: s.title, description: s.description, category: s.category,
          artUrl: s.art_url || '', author: s.author, authorEmail: s.authorEmail || '',
          authorRole: effectiveRole({email: s.authorEmail, role: s.authorRole}), userId: s.user_id, episodeCount: s.episodeCount,
          thumb: first ? (first.thumb_url || (first.hasThumb ? `/api/thumb/${first.id}` : '')) : '',
          firstEpisodeId: first?.id || '', createdAt: s.created_at, updatedAt: s.updated_at
        });
      }
      return json({series: list});
    }
    if (path === 'series' && method === 'POST') {
      if (!user) return fail('Sign in to create a series.', 401);
      const body = await req.json();
      const title = CLEAN(body.title).slice(0, 120);
      if (!title) return fail('Give your series a title.');
      const description = CLEAN(body.description).slice(0, 2000);
      const category = CATEGORIES.includes(body.category) ? body.category : 'Entertainment';
      const artUrl = await resolveImageUrl(db, body.artUrl);
      const id = crypto.randomUUID(), now = Date.now();
      await db.prepare('INSERT INTO series (id,user_id,title,description,category,art_url,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, user.id, title, description, category, artUrl, now, now).run();
      return json({id, title, description, category, artUrl, userId: user.id, author: user.name, authorRole: user.role, episodeCount: 0, createdAt: now, updatedAt: now}, 201);
    }
    const seriesMatch = path.match(/^series\/([^/]+)$/);
    if (seriesMatch && method === 'GET') {
      const s = await db.prepare('SELECT s.*,u.name AS author,u.email AS authorEmail,u.role AS authorRole FROM series s JOIN users u ON u.id=s.user_id WHERE s.id=?').bind(seriesMatch[1]).first();
      if (!s) return fail('Series not found.', 404);
      const rows = (await db.prepare(`SELECT se.position,se.title AS episodeTitle,${episodeSelect} FROM series_episodes se JOIN videos v ON v.id=se.video_id JOIN users u ON u.id=v.user_id WHERE se.series_id=? AND ${visibleEpisode} ORDER BY se.position`).bind(seriesMatch[1], Date.now()).all()).results;
      return json({
        series: {id: s.id, title: s.title, description: s.description, category: s.category, artUrl: s.art_url || '', author: s.author, authorEmail: s.authorEmail || '', authorRole: effectiveRole({email: s.authorEmail, role: s.authorRole}), userId: s.user_id, createdAt: s.created_at, updatedAt: s.updated_at},
        episodes: rows.map(r => ({...mapManagedVideo(r), position: r.position, episodeTitle: r.episodeTitle || r.title}))
      });
    }
    const addEpisode = path.match(/^series\/([^/]+)\/episodes$/);
    if (addEpisode && method === 'POST') {
      if (!user) return fail('Sign in to manage a series.', 401);
      const s = await db.prepare('SELECT id,user_id FROM series WHERE id=?').bind(addEpisode[1]).first();
      if (!s) return fail('Series not found.', 404);
      if (s.user_id !== user.id && !isAdmin(user)) return fail('Only the series creator or an admin can add episodes.', 403);
      const body = await req.json();
      const video = await db.prepare('SELECT id,title,taken_down,taken_down_until FROM videos WHERE id=?').bind(String(body.videoId || '').slice(0, 80)).first();
      if (!video || activeTakedown(video)) return fail('That video is not available.');
      if (await db.prepare('SELECT 1 FROM series_episodes WHERE series_id=? AND video_id=?').bind(s.id, video.id).first()) return fail('That video is already in this series.', 409);
      const last = await db.prepare('SELECT COALESCE(MAX(position),0) AS position FROM series_episodes WHERE series_id=?').bind(s.id).first();
      const position = (last?.position || 0) + 1;
      await db.prepare('INSERT INTO series_episodes (series_id,video_id,position,title,created_at) VALUES (?,?,?,?,?)')
        .bind(s.id, video.id, position, CLEAN(body.title).slice(0, 120) || video.title, Date.now()).run();
      await db.prepare('UPDATE series SET updated_at=? WHERE id=?').bind(Date.now(), s.id).run();
      return json({ok: true, seriesId: s.id, videoId: video.id, position}, 201);
    }
    const removeEpisode = path.match(/^series\/([^/]+)\/episodes\/([^/]+)$/);
    if (removeEpisode && method === 'DELETE') {
      if (!user) return fail('Sign in to manage a series.', 401);
      const s = await db.prepare('SELECT id,user_id FROM series WHERE id=?').bind(removeEpisode[1]).first();
      if (!s) return fail('Series not found.', 404);
      if (s.user_id !== user.id && !isAdmin(user)) return fail('Only the series creator or an admin can remove episodes.', 403);
      await db.prepare('DELETE FROM series_episodes WHERE series_id=? AND video_id=?').bind(s.id, removeEpisode[2]).run();
      await db.prepare('UPDATE series SET updated_at=? WHERE id=?').bind(Date.now(), s.id).run();
      return json({ok: true});
    }
    if (seriesMatch && method === 'DELETE') {
      if (!user) return fail('Sign in to manage a series.', 401);
      const s = await db.prepare('SELECT id,user_id FROM series WHERE id=?').bind(seriesMatch[1]).first();
      if (!s) return fail('Series not found.', 404);
      if (s.user_id !== user.id && !isAdmin(user)) return fail('Only the series creator or an admin can delete this series.', 403);
      await db.prepare('DELETE FROM series_episodes WHERE series_id=?').bind(s.id).run();
      await db.prepare('DELETE FROM series WHERE id=?').bind(s.id).run();
      return json({ok: true});
    }
    const coverMatch = path.match(/^series\/([^/]+)\/cover$/);
    if (coverMatch && method === 'POST') {
      if (!user) return fail('Sign in to manage a series.', 401);
      const s = await db.prepare('SELECT id,user_id FROM series WHERE id=?').bind(coverMatch[1]).first();
      if (!s) return fail('Series not found.', 404);
      if (s.user_id !== user.id && !isAdmin(user)) return fail('Only the series creator or an admin can change the cover.', 403);
      const body = await req.json();
      const artUrl = await resolveImageUrl(db, body.imageUrl);
      if (body.imageUrl && !artUrl) return fail('That image is no longer available.');
      await db.prepare('UPDATE series SET art_url=?,updated_at=? WHERE id=?').bind(artUrl, Date.now(), s.id).run();
      return json({ok: true, artUrl});
    }

    if (path === 'notifications' && method === 'GET') {
      if (!user) return json({notifications: []});
      const rows = (await db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(user.id).all()).results;
      return json({notifications: rows.map(mapNotification)});
    }
    if (path === 'notifications/read-all' && method === 'POST') {
      if (!user) return fail('Sign in to continue.', 401);
      await db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').bind(user.id).run();
      return json({ok: true});
    }
    const notificationMatch = path.match(/^notifications\/([^/]+)\/read$/);
    if (notificationMatch && method === 'POST') {
      if (!user) return fail('Sign in to continue.', 401);
      const row = await db.prepare('SELECT id FROM notifications WHERE id=? AND user_id=?').bind(notificationMatch[1], user.id).first();
      if (!row) return fail('Notification not found.', 404);
      await db.prepare('UPDATE notifications SET read=1 WHERE id=?').bind(row.id).run();
      return json({ok: true});
    }

    if (path.startsWith('admin')) {
      if (!isAdmin(user)) return fail('Admin access required.', 403);
      const count = async sql => (await db.prepare(sql).first()).count;
      if (path === 'admin/overview' && method === 'GET') {
        const counts = {
          users: await count('SELECT COUNT(*) AS count FROM users'),
          videos: await count('SELECT COUNT(*) AS count FROM videos'),
          comments: await count('SELECT COUNT(*) AS count FROM comments'),
          likes: await count('SELECT COUNT(*) AS count FROM likes'),
          subscriptions: await count('SELECT COUNT(*) AS count FROM subscriptions'),
          posts: await count('SELECT COUNT(*) AS count FROM posts'),
          series: await count('SELECT COUNT(*) AS count FROM series'),
          warnings: await count("SELECT COUNT(*) AS count FROM notifications WHERE type='warning'"),
          suspended: (await db.prepare('SELECT COUNT(*) AS count FROM users WHERE suspended=1 AND (suspended_until=0 OR suspended_until>?)').bind(Date.now()).first()).count,
          aiVideos: await count("SELECT COUNT(*) AS count FROM videos WHERE provider='arinx-ai'"),
          takenDown: (await db.prepare('SELECT COUNT(*) AS count FROM videos WHERE taken_down=1 AND (taken_down_until=0 OR taken_down_until>?)').bind(Date.now()).first()).count
        };
        const storage = await db.prepare('SELECT COUNT(*) AS chunks, COALESCE(SUM(length(bytes)),0) AS bytes FROM media_chunks').first();
        const images = await db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(length(bytes)),0) AS bytes FROM post_images WHERE object_key IS NULL').first();
        const thumbs = await db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(length(bytes)),0) AS bytes FROM video_thumbs WHERE object_key IS NULL').first();
        const recentUsers = (await db.prepare('SELECT id,name,email,role,suspended,suspended_until AS suspendedUntil,created_at AS createdAt FROM users ORDER BY created_at DESC LIMIT 5').all()).results;
        const recentVideos = (await db.prepare('SELECT v.id,v.title,v.created_at AS createdAt,u.name FROM videos v JOIN users u ON u.id=v.user_id ORDER BY v.created_at DESC LIMIT 5').all()).results;
        return json({
          counts, storage, recentUsers, recentVideos,
          media: {
            mode: r2Ready(env) ? 'r2' : 'd1',
            r2: r2Ready(env),
            bucket: r2Ready(env) ? 'MEDIA binding active' : 'not bound',
            d1Bytes: (storage.bytes || 0) + (images.bytes || 0) + (thumbs.bytes || 0),
            d1Rows: (storage.chunks || 0) + (images.count || 0) + (thumbs.count || 0)
          }
        });
      }
      if (path === 'admin/users' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const esc = s => s.replace(/[\\%_]/g, c => '\\' + c);
        const columns = 'id,name,email,role,suspended,suspended_until AS suspendedUntil,created_at AS createdAt';
        const rows = q
          ? await db.prepare(`SELECT ${columns} FROM users WHERE lower(name) LIKE ? ESCAPE '\\' OR lower(email) LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 100`).bind(`%${esc(q)}%`, `%${esc(q)}%`).all()
          : await db.prepare(`SELECT ${columns} FROM users ORDER BY created_at DESC LIMIT 100`).all();
        return json({users: rows.results.map(u => ({...u, role: effectiveRole(u)}))});
      }
      const warnMatch = path.match(/^admin\/users\/([^/]+)\/warn$/);
      if (warnMatch && method === 'POST') {
        const target = await db.prepare('SELECT id,name,email,role FROM users WHERE id=?').bind(warnMatch[1]).first();
        if (!target) return fail('User not found.', 404);
        target.role = effectiveRole(target);
        const blocked = canManageTarget(user, target);
        if (blocked) return fail(blocked, 403);
        const body = await req.json();
        const message = CLEAN(body.message).slice(0, 1000);
        if (!message) return fail('Write a warning message first.');
        await notifyUser(db, target.id, 'warning', 'Moderation warning', message);
        return json({ok: true, userId: target.id});
      }
      let m = path.match(/^admin\/users\/([^/]+)\/suspend$/);
      if (m && method === 'POST') {
        const id = m[1], body = await req.json();
        const target = await db.prepare('SELECT id,name,email,role FROM users WHERE id=?').bind(id).first();
        if (!target) return fail('User not found.', 404);
        target.role = effectiveRole(target);
        const blocked = canManageTarget(user, target);
        if (blocked) return fail(blocked, 403);
        const parsed = parseDurationMinutes(body, user, 'suspension');
        if (parsed.error) return fail(parsed.error, 403);
        const until = parsed.forever ? 0 : Date.now() + parsed.minutes * 60000;
        const message = CLEAN(body.message).slice(0, 1000);
        if (message) await notifyUser(db, id, 'suspension', 'Account suspended', message);
        await db.prepare('UPDATE users SET suspended=1,suspended_until=? WHERE id=?').bind(until, id).run();
        await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();
        return json({ok: true, id, suspendedUntil: until, forever: !!parsed.forever});
      }
      m = path.match(/^admin\/users\/([^/]+)\/restore$/);
      if (m && method === 'POST') {
        const id = m[1];
        const target = await db.prepare('SELECT id,name,email,role FROM users WHERE id=?').bind(id).first();
        if (!target) return fail('User not found.', 404);
        target.role = effectiveRole(target);
        const blocked = canManageTarget(user, target);
        if (blocked) return fail(blocked, 403);
        await db.prepare('UPDATE users SET suspended=0,suspended_until=0 WHERE id=?').bind(id).run();
        return json({ok: true, id});
      }
      m = path.match(/^admin\/users\/([^/]+)\/role$/);
      if (m && method === 'POST') {
        if (user.role !== 'owner') return fail('Only the owner can hire or change admins.', 403);
        const id = m[1], body = await req.json();
        const role = String(body.role || '');
        if (!['user', 'admin'].includes(role)) return fail('Role must be "user" or "admin".');
        const target = await db.prepare('SELECT id,email,role FROM users WHERE id=?').bind(id).first();
        if (!target) return fail('User not found.', 404);
        target.role = effectiveRole(target);
        const blocked = canManageTarget(user, target);
        if (blocked) return fail(blocked, 403);
        await db.prepare('UPDATE users SET role=? WHERE id=?').bind(role, id).run();
        return json({ok: true, id, role});
      }
      m = path.match(/^admin\/users\/([^/]+)$/);
      if (m && method === 'DELETE') {
        if (user.role !== 'owner') return fail('Only the owner can permanently delete accounts.', 403);
        const id = m[1];
        const target = await db.prepare('SELECT id,name,email,role FROM users WHERE id=?').bind(id).first();
        if (!target) return fail('User not found.', 404);
        target.role = effectiveRole(target);
        const blocked = canManageTarget(user, target);
        if (blocked) return fail(blocked, 403);
        const videos = (await db.prepare('SELECT id FROM videos WHERE user_id=?').bind(id).all()).results;
        for (const video of videos) await deleteVideoCascade(db, env, video.id);
        await db.prepare('DELETE FROM likes WHERE user_id=?').bind(id).run();
        await db.prepare('DELETE FROM comments WHERE user_id=?').bind(id).run();
        const ownedPosts = (await db.prepare('SELECT id,image_url FROM posts WHERE user_id=?').bind(id).all()).results;
        for (const p of ownedPosts) {
          const localImage = String(p.image_url || '').match(/^\/api\/post-image\/([a-zA-Z0-9_-]+)$/);
          if (localImage) {
            const image = await db.prepare('SELECT object_key FROM post_images WHERE id=?').bind(localImage[1]).first();
            await dropObject(env, image?.object_key);
            await db.prepare('DELETE FROM post_images WHERE id=?').bind(localImage[1]).run();
          }
        }
        await db.prepare('DELETE FROM posts WHERE user_id=?').bind(id).run();
        const ownedSeries = (await db.prepare('SELECT id FROM series WHERE user_id=?').bind(id).all()).results;
        for (const s of ownedSeries) {
          await db.prepare('DELETE FROM series_episodes WHERE series_id=?').bind(s.id).run();
          await db.prepare('DELETE FROM series WHERE id=?').bind(s.id).run();
        }
        await db.prepare('DELETE FROM subscriptions WHERE user_id=? OR creator_id=?').bind(id, id).run();
        await db.prepare('DELETE FROM notifications WHERE user_id=?').bind(id).run();
        await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();
        await db.prepare('DELETE FROM users WHERE id=?').bind(id).run();
        return json({ok: true});
      }
      if (path === 'admin/comments' && method === 'GET') {
        const rows = (await db.prepare('SELECT c.id,c.body,c.created_at AS createdAt,c.video_id AS videoId,u.name,u.email,u.role AS role FROM comments c JOIN users u ON u.id=c.user_id ORDER BY c.created_at DESC LIMIT 100').all()).results;
        return json({comments: rows.map(c => ({...c, role: effectiveRole(c)}))});
      }
      m = path.match(/^admin\/comments\/([^/]+)$/);
      if (m && method === 'DELETE') {
        if (user.role !== 'owner') return fail('Only the owner can delete comments.', 403);
        const result = await db.prepare('DELETE FROM comments WHERE id=?').bind(m[1]).run();
        if (result.meta && result.meta.changes === 0) return fail('Comment not found.', 404);
        return json({ok: true});
      }
      if (path === 'admin/series' && method === 'GET') {
        const rows = (await db.prepare(`SELECT s.id,s.title,s.description,s.category,s.art_url,s.user_id,s.created_at AS createdAt,u.name,u.email,u.role AS authorRole,
          (SELECT COUNT(*) FROM series_episodes se WHERE se.series_id=s.id) AS episodeCount
          FROM series s JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 100`).all()).results;
        return json({series: rows.map(s => ({id: s.id, title: s.title, description: s.description, category: s.category, artUrl: s.art_url || '', userId: s.user_id, author: s.name, authorEmail: s.email, authorRole: effectiveRole(s), episodeCount: s.episodeCount, createdAt: s.createdAt}))});
      }
      const adminSeries = path.match(/^admin\/series\/([^/]+)$/);
      if (adminSeries && method === 'DELETE') {
        if (user.role !== 'owner') return fail('Only the owner can delete series.', 403);
        const s = await db.prepare('SELECT id FROM series WHERE id=?').bind(adminSeries[1]).first();
        if (!s) return fail('Series not found.', 404);
        await db.prepare('DELETE FROM series_episodes WHERE series_id=?').bind(s.id).run();
        await db.prepare('DELETE FROM series WHERE id=?').bind(s.id).run();
        return json({ok: true});
      }
      if (path === 'admin/videos' && method === 'GET') {
        const rows = (await db.prepare('SELECT v.id,v.title,v.category,v.created_at AS createdAt,v.provider,v.source_url AS sourceUrl,v.taken_down AS takenDown,v.taken_down_until AS takenDownUntil,u.name,u.email,u.role AS role FROM videos v JOIN users u ON u.id=v.user_id ORDER BY v.created_at DESC LIMIT 100').all()).results;
        return json({videos: rows.map(v => ({...v, role: effectiveRole(v)}))});
      }
      m = path.match(/^admin\/videos\/([^/]+)\/takedown$/);
      if (m && method === 'POST') {
        const id = m[1], body = await req.json();
        const video = await db.prepare('SELECT id,taken_down,taken_down_until FROM videos WHERE id=?').bind(id).first();
        if (!video) return fail('Video not found.', 404);
        const parsed = parseDurationMinutes(body, user, 'takedown');
        if (parsed.error) return fail(parsed.error, 403);
        const until = parsed.forever ? 0 : Date.now() + parsed.minutes * 60000;
        await db.prepare('UPDATE videos SET taken_down=1,taken_down_until=?,taken_down_by=? WHERE id=?').bind(until, user.id, id).run();
        return json({ok: true, id, takenDownUntil: until, forever: !!parsed.forever});
      }
      m = path.match(/^admin\/videos\/([^/]+)\/restore$/);
      if (m && method === 'POST') {
        const id = m[1];
        const video = await db.prepare('SELECT id,taken_down,taken_down_until FROM videos WHERE id=?').bind(id).first();
        if (!video) return fail('Video not found.', 404);
        if (!isOwner(user) && activeTakedown(video) && !video.taken_down_until) return fail('Only the owner can restore a video taken down indefinitely.', 403);
        await db.prepare('UPDATE videos SET taken_down=0,taken_down_until=0,taken_down_by=? WHERE id=?').bind('', id).run();
        return json({ok: true, id});
      }
      m = path.match(/^admin\/videos\/([^/]+)$/);
      if (m && method === 'DELETE') {
        if (user.role !== 'owner') return fail('Only the owner can delete videos.', 403);
        const deleted = await deleteVideoCascade(db, env, m[1]);
        if (!deleted) return fail('Video not found.', 404);
        return json({ok: true});
      }
      return fail('Not found.', 404);
    }
    return fail('Not found.', 404);
  } catch (error) {
    console.error('API error', error);
    return fail('Something went wrong. Please try again.', 500);
  }
}
