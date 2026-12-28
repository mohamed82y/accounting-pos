'use strict';
const { wrap, bad, db } = require('../lib');
const cloud = require('../cloud');
const sync = require('../sync');

module.exports = (app, auth) => {
  const adminOnly = (req, res, next) => (req.user && require('../lib').can(req.user, '*') ? next() : res.status(403).json({ error: 'للمدير فقط' }));
  const view = async force => ({ ...(await cloud.status(force)), ...sync.cloudInfo() });

  // public: cloud-account login (email + password via Supabase Auth). Only the account linked in settings may enter.
  app.post('/api/cloud/login', async (req, res) => {
    const r = await cloud.login(req.body?.email, req.body?.password);
    if (r.error) return res.status(401).json({ error: r.error });
    const u = db.prepare("SELECT * FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1").get();
    if (!u) return res.status(401).json({ error: 'لا يوجد مدير فعال' });
    res.json({ ...app.locals.makeSession(u, 'تسجيل دخول (حساب سحابي)'), cloud: { offline: !!r.offline, reason: r.sub?.reason } });
  });
  // light status for the header pill (any logged-in user)
  app.get('/api/cloud/status', auth, wrap(async (req, res) => {
    const s = await view(false);
    res.json({ linked: s.linked, enforce: s.enforce, reason: s.reason, end: s.end, plan: s.plan, owner: !!s.owner, readonly: s.readonly, pending: s.pending, last_sync: s.last_sync, last_error: s.last_error });
  }));
  app.post('/api/cloud/check', auth, adminOnly, async (req, res) => { try { res.json(await view(true)); } catch (e) { res.status(400).json({ error: e.message }); } });
  app.post('/api/cloud/sync', auth, adminOnly, async (req, res) => { try { const r = await sync.cloudSync(); res.json({ ...r, ...(await view(false)) }); } catch (e) { res.status(400).json({ error: e.message }); } });
  app.get('/api/cloud/subs', auth, adminOnly, async (req, res) => { try { res.json(await cloud.listSubs()); } catch (e) { res.status(400).json({ error: e.message }); } });
  app.patch('/api/cloud/subs/:uid', auth, adminOnly, async (req, res) => { try { res.json(await cloud.updateSub(req.params.uid, req.body || {})); } catch (e) { res.status(400).json({ error: e.message }); } });
  app.put('/api/cloud/enforce', auth, adminOnly, async (req, res) => {
    if (req.body?.on) {
      const s = await cloud.status(true);
      if (s.reason !== 'ok') return res.status(400).json({ error: 'لا يمكن التفعيل قبل التحقق من اشتراك فعّال للحساب المرتبط (الحالة: ' + (s.reason || 'غير معروفة') + ')' });
    }
    cloud.setCfg('sub_enforce', req.body?.on ? '1' : '0'); res.json(await view(false));
  });
};
