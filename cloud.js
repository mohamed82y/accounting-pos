'use strict';
// Cloud account (Supabase Auth) + subscription check with an encrypted offline-grace cache in SQLite.
const crypto = require('crypto');
const os = require('os');
const { createClient } = require('@supabase/supabase-js');
const { db } = require('./lib');

db.exec('CREATE TABLE IF NOT EXISTS sync_config(key TEXT PRIMARY KEY, value TEXT)');
const rawCfg = k => db.prepare('SELECT value FROM sync_config WHERE key=?').get(k)?.value || '';
const getState = k => db.prepare('SELECT value FROM cloud_state WHERE key=?').get(k)?.value || null;
const setState = (k, v) => db.prepare('INSERT INTO cloud_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));

// ---- sealed cache: AES-256-GCM, key bound to this machine + a random per-database salt ----
function sealKey() {
  let salt = getState('seal_salt');
  if (!salt) { salt = crypto.randomBytes(16).toString('hex'); setState('seal_salt', salt); }
  return crypto.scryptSync('hisba-cloud-v1|' + os.hostname() + '|' + (process.env.HISBA_SEAL || ''), salt, 32);
}
function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', sealKey(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function open(s) {
  try {
    const [iv, tag, enc] = String(s || '').split('.').map(x => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', sealKey(), iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
  } catch { return null; }
}

// Encrypt password at rest inside sync_config while staying backward-compatible with plaintext values
const getCfg = k => {
  const v = rawCfg(k);
  if (k === 'password' && v.startsWith('enc:')) {
    const dec = open(v.slice(4));
    return dec && typeof dec.pw === 'string' ? dec.pw : '';
  }
  return v;
};
const setCfg = (k, v) => {
  let val = String(v ?? '');
  if (k === 'password' && val && !val.startsWith('enc:')) {
    val = 'enc:' + seal({ pw: val });
  }
  db.prepare('INSERT INTO sync_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, val);
};

// Built-in defaults (public project URL + publishable key; safe to ship) used when neither settings nor .env provide values
const DEFAULTS = { url: 'https://qfplzujpskqudeqmoxth.supabase.co', key: 'sb_publishable_MPTCKMD-2o5mA8QjqTq7xQ_2C0t-jWP' };
const conf = () => ({
  url: (getCfg('url') || process.env.SUPABASE_URL || DEFAULTS.url).replace(/\/+$/, ''),
  key: getCfg('key') || process.env.SUPABASE_ANON_KEY || DEFAULTS.key,
  email: getCfg('email').trim(),
  password: getCfg('password'),
});
const client = (c = conf()) => createClient(c.url, c.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

const parseTs = s => { s = String(s); return new Date(/(Z|[+-]\d\d(:?\d\d)?)$/.test(s) ? s : s + 'Z'); };
const DAY = 86400000;

// Local verdict from the last trusted values (works offline). null = needs an online check.
function checkLocal() {
  const c = open(getState('sub_cache'));
  if (!c || c.email !== conf().email.toLowerCase()) return null;
  const now = Date.now();
  if (now < c.seen - DAY) return null; // clock moved back more than a day
  const end = new Date(c.end);
  const base = { end: end.toISOString(), plan: c.plan, owner: !!c.owner, email: c.email, checked_at: c.last ? new Date(c.last).toISOString() : null };
  if (!c.active) return { reason: 'inactive', ...base };
  if (now >= c.end) return { reason: 'expired', ...base };
  if (now > c.seen) setState('sub_cache', seal({ ...c, seen: now }));
  return { reason: 'ok', ...base };
}

const friendly = m => /not confirmed/i.test(m)
  ? 'يجب تأكيد البريد الإلكتروني أولاً'
  : /invalid login|invalid_credentials|credentials/i.test(m)
    ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
    : (m || 'تعذر تسجيل الدخول');

const isNet = e => /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|timeout|network|abort/i.test(String(e && (e.message || e.cause?.message || e)));

// Online check: auth -> server time -> subscription row for this user_id.
async function checkOnline(email, password) {
  const c = conf();
  email = (email || c.email);
  password = password || c.password;
  if (!c.url || !c.key) return { reason: 'error', message: 'أدخل رابط Supabase والمفتاح في إعدادات السحابة' };
  if (!email || !password) return { reason: 'needLogin', message: '' };
  try {
    const sb = client(c);
    const { data: a, error: ae } = await sb.auth.signInWithPassword({ email, password });
    if (ae) {
      if (isNet(ae)) return { reason: 'offline' };
      return { reason: 'needLogin', message: friendly(ae.message) };
    }
    const uid = a.user.id;
    try { const { data: ow } = await sb.rpc('is_owner'); setState('cloud_owner', ow === true ? '1' : '0'); } catch { }
    const { data: t, error: te } = await sb.rpc('get_server_time');
    if (te) return { reason: isNet(te) ? 'offline' : 'error', message: 'تعذر قراءة وقت السيرفر: ' + te.message };
    const server = parseTs(String(t).replace(/^"|"$/g, '')).getTime();
    const { data: rows, error: se } = await sb.from('app_subscriptions').select('*').eq('user_id', uid).limit(1);
    if (se) return { reason: isNet(se) ? 'offline' : 'error', message: 'تعذر قراءة الاشتراك: ' + se.message };
    if (!rows.length) return { reason: 'none', message: 'لا يوجد اشتراك مرتبط بهذا الحساب', uid, email };
    const r = rows[0], active = r.is_active === true, end = parseTs(r.expires_at || r.subscription_end).getTime();
    const plan = String(r.plan_type || ''), owner = getState('cloud_owner') === '1';
    const seen = Math.max(server, Date.now());
    setState('sub_cache', seal({ email: email.toLowerCase(), uid, active, end, plan, owner, seen, last: Date.now() }));
    setState('cloud_uid', uid);
    const base = { end: new Date(end).toISOString(), plan, owner, uid, email: email.toLowerCase() };
    if (!active) return { reason: 'inactive', ...base };
    if (end <= server) return { reason: 'expired', ...base };
    return { reason: 'ok', ...base };
  } catch (e) { return isNet(e) ? { reason: 'offline' } : { reason: 'error', message: e.message }; }
}

// Cloud login used by the login screen. Only the account linked in cloud settings may enter.
async function login(email, password) {
  const c = conf();
  email = String(email || '').trim();
  const linked = c.email.toLowerCase();
  if (!linked) return { error: 'لم يُربط حساب سحابي بهذا البرنامج. سجّل الدخول محلياً واربط الحساب من الإعدادات أولاً.' };
  if (email.toLowerCase() !== linked) return { error: 'هذا الحساب غير مرتبط بهذا البرنامج' };
  const r = await checkOnline(email, password);
  if (r.reason === 'needLogin') return { error: r.message || 'بيانات الدخول غير صحيحة' };
  if (r.reason === 'error') return { error: r.message };
  if (r.reason === 'offline') {
    if (c.password && password === c.password && checkLocal()?.reason === 'ok') {
      return { ok: true, offline: true, sub: checkLocal() };
    }
    return { error: 'لا يوجد اتصال بالإنترنت أو انتهت صلاحية الجلسة المحلية' };
  }
  setCfg('password', password);
  return { ok: true, sub: r };
}

const enforce = () => getCfg('sub_enforce') === '1';

// Synchronous gate used by the API: true => block writes (subscription ended or clock tampered).
function readOnly() {
  if (!enforce()) return false;
  if (!conf().email) return true;
  const l = checkLocal();
  return !l || l.reason !== 'ok';
}

async function status(force) {
  const c = conf();
  const out = { owner: !!c.email && getState('cloud_owner') === '1', linked: !!c.email, email: c.email, enforce: enforce(), configured: !!(c.url && c.key) };
  let r = null;
  if (force && c.email && c.password) r = await checkOnline();
  if (!r || r.reason === 'offline' || r.reason === 'error') {
    const l = checkLocal();
    r = l ? { ...l, offline: r && r.reason === 'offline' } : (r || { reason: c.email ? 'unknown' : 'none' });
  }
  return { ...r, ...out, readonly: readOnly() };
}

// ---- owner panel: manage every subscriber's row directly in Supabase ----
async function ownerClient() {
  const c = conf();
  if (!c.url || !c.key || !c.email || !c.password) throw new Error('اربط الحساب السحابي أولاً');
  const sb = client(c);
  const { error } = await sb.auth.signInWithPassword({ email: c.email, password: c.password });
  if (error) throw new Error(isNet(error) ? 'لا يوجد اتصال بالإنترنت' : friendly(error.message));
  const { data, error: oe } = await sb.rpc('is_owner');
  if (oe) throw new Error('تعذر التحقق من صلاحية المالك: ' + oe.message);
  setState('cloud_owner', data === true ? '1' : '0');
  if (data !== true) throw new Error('هذا الحساب ليس حساب المالك');
  return sb;
}

async function listSubs() {
  const sb = await ownerClient();
  const { data, error } = await sb.from('app_subscriptions').select('*').limit(1000);
  if (error) throw new Error(error.message);
  return data.map(r => ({
    user_id: r.user_id,
    shop_name: r.shop_name || '',
    phone_number: r.phone_number || '',
    plan_type: r.plan_type || '',
    is_active: r.is_active === true,
    end: r.expires_at || r.subscription_end || null,
    device_id: r.device_id || null
  })).sort((a, b) => String(a.end).localeCompare(String(b.end)));
}

async function updateSub(uid, p) {
  const sb = await ownerClient();
  const { data: rows, error } = await sb.from('app_subscriptions').select('*').eq('user_id', uid).limit(1);
  if (error) throw new Error(error.message);
  if (!rows.length) throw new Error('المشترك غير موجود');
  const patch = {};
  if (p.end) {
    const d = new Date(p.end);
    if (isNaN(d)) throw new Error('تاريخ غير صالح');
    patch.subscription_end = d.toISOString();
  }
  if (typeof p.is_active === 'boolean') patch.is_active = p.is_active;
    if (p.plan_type) patch.plan_type = String(p.plan_type);
  if (!Object.keys(patch).length) throw new Error('لا يوجد تعديل');
  const { data, error: ue } = await sb.from('app_subscriptions').update(patch).eq('user_id', uid).select();
  if (ue) throw new Error(ue.message);
  if (!data || !data.length) throw new Error('لم يتم التعديل (تحقق من سياسات RLS)');
  return { user_id: uid, ...patch };
}

let timer = null;
function startAuto() {
  const tick = () => { const c = conf(); if (c.email && c.password && c.url) checkOnline().catch(() => {}); };
  timer = setInterval(tick, 10 * 60 * 1000);
  timer.unref?.();
  setTimeout(tick, 3000).unref?.();
}
module.exports = { DEFAULTS, listSubs, updateSub, conf, client, checkOnline, checkLocal, login, status, readOnly, enforce, setCfg, getCfg, getState, setState, startAuto, isNet };
