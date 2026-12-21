// Integration test of the API. It needs the dev database container (docker compose up -d) and a
// built API (cd api && cargo build). Everything else it starts itself and removes afterwards:
// a separate database, a fake Telegram, a mail catcher, a stand-in for the site's cache hook.
// With MAIL=graph, e-mail goes through a fake Microsoft 365 (Graph) instead of the mail server.
//
//   node tests/api.mjs
//   MAIL=graph node tests/api.mjs
//
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(root, 'api/target/debug/gtc-api');
const PG = process.env.TEST_PG ?? 'postgres://gtc:gtc@127.0.0.1:55440';
const DB = `gtc_test_${process.pid}`;
const PORT = 18000 + (process.pid % 1000);
const API = `http://127.0.0.1:${PORT}/api/v1`;
const ORIGIN = 'http://site.test';
const SECRET = randomBytes(12).toString('hex');
const GRAPH = process.env.MAIL === 'graph';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`timed out waiting for: ${what}`);
};

// ---- stand-ins for the outside world ----
const tg = { sent: [], updates: [], nextId: 1 };
const hooks = [];
const fake = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const json = body && req.headers['content-type']?.includes('json') ? JSON.parse(body) : {};
  const reply = (v) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  // Microsoft 365: the sign-in, then sendMail from the mailbox
  if (req.url === '/tenant-1/oauth2/v2.0/token') return graphLogins.push(Object.fromEntries(new URLSearchParams(body))), reply({ token_type: 'Bearer', expires_in: 3599, access_token: 'graph-token' });
  const graphSend = req.url.match(/^\/v1\.0\/users\/([^/]+)\/sendMail$/);
  if (graphSend) {
    mails.push({ via: 'graph', from: decodeURIComponent(graphSend[1]), auth: req.headers.authorization, to: json.message.toRecipients.map((r) => r.emailAddress.address), subject: json.message.subject, body: json.message.body.content });
    return res.writeHead(202).end();
  }
  if (req.url.endsWith('/getMe')) return reply({ ok: true, result: { username: 'gtc_test_bot' } });
  if (req.url.endsWith('/sendMessage')) return tg.sent.push(json), reply({ ok: true, result: {} });
  if (req.url.endsWith('/getUpdates')) {
    const due = tg.updates.filter((u) => u.update_id >= json.offset);
    if (!due.length) await sleep(150);
    return reply({ ok: true, result: due });
  }
  if (req.url === '/hooks/revalidate') return hooks.push({ secret: req.headers['x-revalidate-secret'], tags: json.tags }), reply({ ok: true });
  res.writeHead(404).end();
});
const mails = [], graphLogins = [];
const smtp = net.createServer((sock) => {
  let data = '', inData = false, mail = { via: 'smtp', to: [] };
  sock.write('220 test ESMTP\r\n');
  sock.on('data', (chunk) => {
    data += chunk.toString('utf8');
    for (;;) {
      if (inData) {
        const end = data.indexOf('\r\n.\r\n');
        if (end < 0) return;
        mail.body = data.slice(0, end); data = data.slice(end + 5); inData = false;
        mails.push(mail); mail = { via: 'smtp', to: [] };
        sock.write('250 OK\r\n');
        continue;
      }
      const nl = data.indexOf('\r\n');
      if (nl < 0) return;
      const line = data.slice(0, nl); data = data.slice(nl + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250 test\r\n');
      else if (cmd === 'MAIL') sock.write('250 OK\r\n');
      else if (cmd === 'RCPT') { mail.to.push(line.slice(8).replace(/[<>]/g, '')); sock.write('250 OK\r\n'); }
      else if (cmd === 'DATA') { inData = true; sock.write('354 go\r\n'); }
      else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 OK\r\n');
    }
  });
  sock.on('error', () => {});
});
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

// ---- a small PNG, built by hand so the test needs no packages ----
function png(width, height, rgba = [30, 160, 80, 255]) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(td)); return Buffer.concat([len, td, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 4, Buffer.from(rgba))]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- a signed-in browser ----
class Client {
  cookie = '';
  async call(method, url, body, extra = {}) {
    const headers = { origin: ORIGIN, ...extra };
    if (this.cookie) headers.cookie = this.cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(API + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, json, text, headers: res.headers, setCookie: set };
  }
  get = (u) => this.call('GET', u);
  post = (u, b) => this.call('POST', u, b ?? {});
  put = (u, b) => this.call('PUT', u, b);
  patch = (u, b) => this.call('PATCH', u, b);
  del = (u) => this.call('DELETE', u);
  async login(email, password) { return this.post('/admin/login', { email, password }); }
}
const ok = async (promise, status = 200) => {
  const r = await promise;
  assert.equal(r.status, status, `expected ${status}, got ${r.status}: ${r.text.slice(0, 300)}`);
  return r.json;
};

// ---- test list ----
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const ctx = {};

test('sign-in: required, checked, and the cookie is safe', async () => {
  const anon = new Client();
  await ok(anon.get('/admin/me'), 401);
  await ok(anon.get('/admin/leads'), 401);
  await ok(anon.get('/admin/r/courses'), 401);
  const bad = await anon.login(ctx.ownerEmail, 'wrong password');
  assert.equal(bad.status, 422); assert.equal(bad.json.reason, 'credentials');
  assert.equal((await anon.login('nobody@gtc.test', 'whatever it is')).status, 422);
  const owner = (ctx.owner = new Client());
  const res = await owner.login(ctx.ownerEmail.toUpperCase(), ctx.ownerPassword);
  assert.equal(res.status, 200);
  assert.match(res.setCookie, /HttpOnly/); assert.match(res.setCookie, /SameSite=Lax/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const me = await ok(owner.get('/admin/me'));
  assert.equal(me.user.role, 'owner'); assert.equal(me.user.email, ctx.ownerEmail);
  assert.ok(!JSON.stringify(me).includes('password'));
});

test('changes from another site are refused', async () => {
  const r = await ctx.owner.call('PUT', '/admin/settings/catalog', { filters: {} }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('accounts and roles', async () => {
  const { owner } = ctx;
  const mk = async (role) => {
    const email = `${role}@gtc.test`;
    const made = await ok(owner.post('/admin/users', { email, name: role, role }));
    assert.equal(made.password.length, 14);
    const c = new Client();
    assert.equal((await c.login(email, made.password)).status, 200);
    return { c, id: made.user.id, email, password: made.password };
  };
  const manager = (ctx.manager = await mk('manager'));
  const editor = (ctx.editor = await mk('editor'));
  await ok(owner.post('/admin/users', { email: 'MANAGER@gtc.test', role: 'manager' }), 409);
  await ok(owner.post('/admin/users', { email: 'not-an-email', role: 'manager' }), 422);
  await ok(owner.post('/admin/users', { email: 'x@gtc.test', role: 'king' }), 422);

  // manager: applications and schedule, nothing else
  await ok(manager.c.get('/admin/leads'));
  await ok(manager.c.get('/admin/users'), 403);
  await ok(manager.c.put('/admin/settings/design', { accent: 'teal' }), 403);
  await ok(manager.c.post('/admin/r/news', { slug: 'x', title: { ru: 'x' }, kind: 'event', date: '2026-01-01' }), 403);
  await ok(manager.c.post('/admin/media/video', { url: 'https://example.com/v' }), 403);
  // editor: content and schedule, no applications, no notification settings
  await ok(editor.c.get('/admin/leads'), 403);
  await ok(editor.c.get('/admin/leads.csv'), 403);
  await ok(editor.c.put('/admin/settings/notify', { email: [] }), 403);
  await ok(editor.c.post('/admin/notify/test'), 403);
  const visible = await ok(editor.c.get('/admin/settings'));
  assert.ok(visible.design && visible.texts && !('notify' in visible));
  assert.ok('notify' in (await ok(owner.get('/admin/settings'))));

  // the last owner stays an owner
  const meId = (await ok(owner.get('/admin/me'))).user.id;
  assert.equal((await ok(owner.patch(`/admin/users/${meId}`, { role: 'editor' }), 409)).reason, 'last_owner');
  assert.equal((await ok(owner.patch(`/admin/users/${meId}`, { active: false }), 409)).reason, 'last_owner');
  assert.equal((await ok(owner.del(`/admin/users/${meId}`), 409)).reason, 'self');

  // a new password ends the old sessions
  const reset = await ok(owner.patch(`/admin/users/${manager.id}`, { reset_password: true }));
  await ok(manager.c.get('/admin/me'), 401);
  assert.equal((await manager.c.login(manager.email, manager.password)).status, 422);
  assert.equal((await manager.c.login(manager.email, reset.password)).status, 200);
  manager.password = reset.password;
});

test('own password: change it, other devices are signed out', async () => {
  const { manager } = ctx;
  const second = new Client();
  await second.login(manager.email, manager.password);
  assert.equal((await manager.c.post('/admin/me/password', { current: manager.password, new: 'short' })).status, 422);
  assert.equal((await manager.c.post('/admin/me/password', { current: 'not it', new: 'long enough password' })).status, 422);
  await ok(manager.c.post('/admin/me/password', { current: manager.password, new: 'long enough password' }));
  await ok(manager.c.get('/admin/me'));
  await ok(second.get('/admin/me'), 401);
  manager.password = 'long enough password';
});

test('courses: create, validate, publish to the site, delete', async () => {
  const { editor } = ctx;
  const list = await ok(editor.c.get('/admin/r/courses'));
  const seeded = JSON.parse(readFileSync(path.join(root, 'api/seed/courses.json'), 'utf8'));
  assert.equal(list.length, seeded.length);
  assert.ok(list.some((c) => c.title.ru && c.title.en), 'the admin panel gets both languages');
  assert.ok(list.every((c) => Array.isArray(c.goals.ru) && Array.isArray(c.outcomes.ru)), 'both lists of a course are there');
  await ok(editor.c.get('/admin/r/nothing'), 404);
  await ok(editor.c.post('/admin/r/courses', { slug: 'Bad Slug', title: { ru: 'x' }, vendor_id: 'cisco' }), 422);
  await ok(editor.c.post('/admin/r/courses', { slug: 'test-course', title: { ru: ' ' }, vendor_id: 'cisco' }), 422);
  await ok(editor.c.post('/admin/r/courses', { slug: 'test-course', title: { ru: 'Курс' }, vendor_id: 'no-such-vendor' }), 409);
  await ok(editor.c.post('/admin/r/courses', { slug: 'test-course', title: { ru: 'Курс' }, vendor_id: 'cisco', level: 'guru' }), 422);
  const course = await ok(editor.c.post('/admin/r/courses', {
    slug: 'test-course', code: 'TST', title: { ru: 'Тестовый курс', en: 'Test course' }, vendor_id: 'cisco', days: 3, hours: 24, price: 450,
    program: [{ title: { ru: 'Модуль 1', en: 'Module 1' }, topics: { ru: ['Тема'], en: ['Topic'] } }],
    subtitle: { ru: 'Русское название' }, goals: { ru: ['Понять сеть'], en: ['Understand the network'] }, outcomes: { ru: ['Настраивать VLAN'] },
    id: '00000000-0000-0000-0000-000000000001', created_at: '2001-01-01T00:00:00Z',
  }));
  assert.notEqual(course.id, '00000000-0000-0000-0000-000000000001', 'the id is not the client\'s to choose');
  assert.notEqual(course.created_at.slice(0, 4), '2001');
  ctx.course = course;
  await ok(editor.c.post('/admin/r/courses', { slug: 'test-course', title: { ru: 'Дубль' }, vendor_id: 'cisco' }), 409);

  const pub = await (await fetch(`${API}/courses/test-course?lang=en`)).json();
  assert.equal(pub.title, 'Test course'); assert.equal(pub.program[0].topics[0], 'Topic');
  assert.deepEqual(pub.goals, ['Understand the network']);
  assert.deepEqual(pub.outcomes, ['Настраивать VLAN'], 'a list without a translation is shown in Russian');
  assert.equal(pub.subtitle, '', 'the Russian name of a course is not shown on the English site');
  assert.equal((await (await fetch(`${API}/courses/test-course?lang=ru`)).json()).subtitle, 'Русское название');
  const upd = await ok(editor.c.put(`/admin/r/courses/${course.id}`, { title: { ru: 'Новое имя', en: 'New name' }, published: false }));
  assert.equal(upd.title.ru, 'Новое имя'); assert.equal(upd.code, 'TST', 'fields that were not sent are kept');
  assert.equal((await fetch(`${API}/courses/test-course`)).status, 404, 'an unpublished course is not on the site');
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { published: true }));
  await ok(editor.c.put('/admin/r/courses/00000000-0000-0000-0000-00000000dead', { days: 2 }), 404);
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { nothing_known: 1 }), 422);
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { days: 0 }), 422);
});

test('schedule: dates, seat warnings', async () => {
  const { manager, owner, course } = ctx;
  const s = await ok(manager.c.post('/admin/r/sessions', { course_id: course.id, starts_on: '2031-03-10', office_id: 'almaty', seats: 10, booked: 2 }));
  ctx.session = s;
  assert.equal(s.taken, 2, 'the panel gets the number of taken seats with every date');
  const board = await (await fetch(`${API}/sessions?lang=ru&scope=schedule`)).json();
  assert.ok(JSON.stringify(board).includes(s.id), 'the new date is in the public schedule');
  await ok(manager.c.put(`/admin/r/sessions/${s.id}`, { booked: 7 }));
  await ok(manager.c.put(`/admin/r/sessions/${s.id}`, { booked: 10 }));
  await ok(manager.c.put(`/admin/r/sessions/${s.id}`, { seats: 0 }), 422);
  const feed = await ok(owner.get('/admin/feed'));
  assert.ok(feed.items.some((i) => i.kind === 'seats' && i.body.includes('TST')), 'few seats left is announced');
  assert.ok(feed.items.some((i) => i.kind === 'full' && i.body.includes('TST')), 'a full group is announced');
  assert.ok(feed.items.some((i) => i.kind === 'site' && i.body.includes('Добавлено: дата курса TST, 10.03.2031')));
  await ok(manager.c.put(`/admin/r/sessions/${s.id}`, { booked: 0, auto_seats: true }));
});

test('hiding: vendors, categories, subject areas, offices and dates leave the site and come back', async () => {
  const { editor, manager, owner, course, session } = ctx;
  const get = async (u) => (await fetch(API + u)).json();
  const site = () => get('/site?lang=ru');
  const inCatalog = async () => (await get('/courses?lang=ru')).some((c) => c.slug === 'test-course');
  const onBoard = async () => JSON.stringify(await get('/sessions?lang=ru&scope=schedule')).includes(session.id);
  assert.ok(await inCatalog()); assert.ok(await onBoard());

  // a date
  assert.equal((await ok(manager.c.put(`/admin/r/sessions/${session.id}`, { hidden: true }))).hidden, true);
  assert.equal(await onBoard(), false, 'a hidden date is off the board');
  assert.ok(!JSON.stringify(await get('/courses/test-course?lang=ru')).includes(session.id), 'and off the course page');
  await ok(manager.c.put(`/admin/r/sessions/${session.id}`, { hidden: 'yes' }), 422);
  await ok(manager.c.put(`/admin/r/sessions/${session.id}`, { hidden: false }));
  assert.ok(await onBoard());

  // an office takes its dates with it
  await ok(editor.c.put('/admin/r/offices/almaty', { hidden: true }));
  assert.ok(!(await site()).offices.some((o) => o.id === 'almaty'));
  assert.equal(await onBoard(), false, 'dates in a hidden office are hidden too');
  await ok(editor.c.put('/admin/r/offices/almaty', { hidden: false }));
  assert.ok(await onBoard());

  // a subject area: the filter goes, its courses stay without it
  const dir = (await site()).directions[0].id;
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { direction_id: dir }));
  await ok(editor.c.put(`/admin/r/directions/${dir}`, { hidden: true }));
  assert.ok(!(await site()).directions.some((d) => d.id === dir));
  assert.equal((await get('/courses?lang=ru')).find((c) => c.slug === 'test-course').direction_id, null, 'a course in a hidden subject area shows without it');
  assert.equal((await get('/courses/test-course?lang=ru')).direction, null);
  await ok(editor.c.put(`/admin/r/directions/${dir}`, { hidden: false }));
  assert.equal((await get('/courses/test-course?lang=ru')).direction.id, dir);

  // a category takes its courses with it
  const cat = (await ok(editor.c.get('/admin/r/categories'))).find((c) => c.vendor_id === 'cisco');
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { category_id: cat.id }));
  await ok(editor.c.put(`/admin/r/categories/${cat.id}`, { hidden: true }));
  assert.equal(await inCatalog(), false);
  assert.equal((await fetch(`${API}/courses/test-course`)).status, 404);
  assert.ok(!(await site()).vendors.find((v) => v.id === 'cisco').categories.some((c) => c.id === cat.id));
  await ok(editor.c.put(`/admin/r/categories/${cat.id}`, { hidden: false }));
  assert.ok(await inCatalog());

  // a vendor takes its tab, its courses and their dates
  await ok(editor.c.put('/admin/r/vendors/cisco', { hidden: true }));
  assert.ok(!(await site()).vendors.some((v) => v.id === 'cisco'));
  assert.equal(await inCatalog(), false);
  assert.equal((await fetch(`${API}/courses/test-course`)).status, 404);
  assert.equal(await onBoard(), false);
  assert.ok(!JSON.stringify(await get('/sitemap')).includes('"test-course"'));
  assert.ok((await ok(editor.c.get('/admin/r/courses'))).some((c) => c.id === course.id), 'nothing is deleted: the panel still has it');
  const feed = await ok(owner.get('/admin/feed'));
  assert.ok(feed.items.some((i) => i.kind === 'site' && i.body.startsWith('Скрыто с сайта: вендор')), 'the feed names the switch');
  await ok(editor.c.put('/admin/r/vendors/cisco', { hidden: false }));
  assert.ok(await inCatalog()); assert.ok(await onBoard());
  assert.ok((await ok(owner.get('/admin/feed'))).items.some((i) => i.body.startsWith('Показано на сайте: вендор')));
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { category_id: null, direction_id: null }));
});

test('news and pages: drafts stay private, addresses are checked', async () => {
  const { editor } = ctx;
  const news = await ok(editor.c.post('/admin/r/news', {
    slug: 'test-news', kind: 'event', date: '2031-01-15', title: { ru: 'Событие', en: 'Event' }, registration: true,
    blocks: [{ type: 'heading', text: { ru: 'Заголовок', en: 'Heading' } }, { type: 'video', url: 'https://youtu.be/abcdefghijk' }],
  }));
  assert.equal(news.status, 'draft');
  assert.equal((await fetch(`${API}/news/test-news`)).status, 404);
  await ok(editor.c.put(`/admin/r/news/${news.id}`, { status: 'published' }));
  const pub = await (await fetch(`${API}/news/test-news?lang=en`)).json();
  assert.equal(pub.title, 'Event');
  ctx.news = news;
  await ok(editor.c.put(`/admin/r/news/${news.id}`, { blocks: [{ type: 'image', src: 'https://elsewhere.example/x.png' }] }), 422);
  await ok(editor.c.put(`/admin/r/news/${news.id}`, { blocks: [{ type: 'video', url: 'javascript:alert(1)' }] }), 422);
  await ok(editor.c.put(`/admin/r/news/${news.id}`, { status: 'archived' }), 422);

  await ok(editor.c.post('/admin/r/pages', { slug: 'courses', title: { ru: 'Занято' } }), 422);
  const page = await ok(editor.c.post('/admin/r/pages', { slug: 'test-page', title: { ru: 'Страница', en: 'Page' }, blocks: [{ type: 'text', text: { ru: 'Текст', en: 'Text' } }] }));
  assert.equal((await fetch(`${API}/pages/test-page`)).status, 404);
  await ok(editor.c.put(`/admin/r/pages/${page.id}`, { status: 'published', in_menu: true }));
  assert.equal((await (await fetch(`${API}/pages/test-page?lang=en`)).json()).title, 'Page');
  const site = await (await fetch(`${API}/site?lang=ru`)).json();
  assert.ok(JSON.stringify(site).includes('test-page'), 'a page marked for the menu reaches the site data');
  await ok(editor.c.del(`/admin/r/pages/${page.id}`));
  assert.equal((await fetch(`${API}/pages/test-page`)).status, 404);
});

test('catalog structure, offices, reviews, redirects', async () => {
  const { editor } = ctx;
  await ok(editor.c.post('/admin/r/vendors', { name: { ru: 'Без id' } }), 422);
  const vendor = await ok(editor.c.post('/admin/r/vendors', { id: 'juniper', name: { ru: 'Juniper' }, kind: 'technology', position: 9 }));
  assert.equal(vendor.id, 'juniper');
  await ok(editor.c.post('/admin/r/categories', { id: 'juniper-routing', vendor_id: 'juniper', name: { ru: 'Маршрутизация', en: 'Routing' } }));
  // an empty vendor stays off the public site; its first course in the catalog brings it there
  const pubVendor = async () => (await (await fetch(`${API}/site?lang=en`)).json()).vendors.find((v) => v.id === 'juniper');
  assert.equal(await pubVendor(), undefined);
  const first = await ok(editor.c.post('/admin/r/courses', { slug: 'junos-intro', title: { ru: 'Введение в Junos' }, vendor_id: 'juniper', category_id: 'juniper-routing' }));
  assert.ok(JSON.stringify(await pubVendor()).includes('Routing'));
  await ok(editor.c.put(`/admin/r/courses/${first.id}`, { show_catalog: false }));
  assert.equal(await pubVendor(), undefined, 'a course hidden from the catalog does not count');
  // a vendor with courses cannot be removed by accident
  assert.equal((await ok(editor.c.del('/admin/r/vendors/cisco'), 409)).reason, 'in_use');
  assert.equal((await ok(editor.c.del('/admin/r/vendors/juniper'), 409)).reason, 'in_use');
  await ok(editor.c.del(`/admin/r/courses/${first.id}`));
  await ok(editor.c.del('/admin/r/vendors/juniper'));
  assert.equal((await ok(editor.c.get('/admin/r/categories'))).some((c) => c.id === 'juniper-routing'), false, 'its categories go with it');

  await ok(editor.c.put('/admin/r/offices/almaty', { telegram: 'javascript:alert(1)' }), 422);
  await ok(editor.c.put('/admin/r/offices/almaty', { phone_cc: '+7' }), 422);
  await ok(editor.c.put('/admin/r/offices/almaty', { tz: 'Nowhere' }), 422);
  const office = await ok(editor.c.put('/admin/r/offices/almaty', { phone: '+7 727 000 00 00', phone2: '+7 701 000 00 00', note: { ru: 'Совместно с партнёром', en: 'With a partner' } }));
  assert.equal(office.phone, '+7 727 000 00 00'); assert.equal(office.phone2, '+7 701 000 00 00');
  const pubOffice = (await (await fetch(`${API}/site?lang=en`)).json()).offices.find((o) => o.id === 'almaty');
  assert.equal(pubOffice.note, 'With a partner'); assert.equal(pubOffice.phone2, '+7 701 000 00 00');
  await ok(editor.c.put('/admin/r/offices/almaty', { phone2: '', note: { ru: '' } }));

  await ok(editor.c.post('/admin/r/reviews', { name: 'Алишер', body: { ru: 'Отлично' }, photo: 'http://x/y.jpg' }), 422);
  const review = await ok(editor.c.post('/admin/r/reviews', { name: 'Алишер', body: { ru: 'Отлично', en: 'Great' }, position: 99 }));
  assert.ok((await (await fetch(`${API}/reviews?lang=en`)).json()).some((r) => r.body === 'Great'));
  await ok(editor.c.put(`/admin/r/reviews/${review.id}`, { visible: false }));
  assert.ok(!(await (await fetch(`${API}/reviews?lang=en`)).json()).some((r) => r.body === 'Great'));
  await ok(editor.c.del(`/admin/r/reviews/${review.id}`));

  await ok(editor.c.post('/admin/r/redirects', { from_path: 'no-slash', to_path: '/courses' }), 422);
  await ok(editor.c.post('/admin/r/redirects', { from_path: '/old-page', to_path: '//evil.example' }), 422);
  await ok(editor.c.post('/admin/r/redirects', { from_path: '/old-page', to_path: 'https://evil.example/' }), 422);
  // the site's own sections cannot be redirected away
  assert.equal((await ok(editor.c.post('/admin/r/redirects', { from_path: '/courses', to_path: '/news' }), 422)).fields.from_path, 'reserved');
  await ok(editor.c.post('/admin/r/redirects', { from_path: '/old-page', to_path: '/courses' }));
  assert.ok(JSON.stringify(await (await fetch(`${API}/redirects`)).json()).includes('/old-page'));
  await ok(editor.c.del(`/admin/r/redirects/${encodeURIComponent('/old-page')}`));
});

test('settings: design is normalised, texts are merged, the site shows them', async () => {
  const { editor } = ctx;
  await ok(editor.c.put('/admin/settings/nothing', {}), 404);
  await ok(editor.c.put('/admin/settings/design', []), 422);
  const d = await ok(editor.c.put('/admin/settings/design', { accent: 'teal', font: 'comic-sans', boardRows: 50, sections: [{ id: 'cta', on: false }] }));
  assert.equal(d.accent, 'teal'); assert.equal(d.font, 'geist'); assert.equal(d.boardRows, 8); assert.equal(d.sections.length, 9);
  const t = await ok(editor.c.put('/admin/settings/texts', { h1: { ru: 'Новый заголовок', en: 'New headline' } }));
  assert.ok(t.lead, 'texts that were not sent are kept');
  const site = await (await fetch(`${API}/site?lang=en`)).json();
  assert.equal(site.settings.design.accent, 'teal'); assert.equal(site.settings.texts.h1, 'New headline');
  assert.ok(!('notify' in site.settings), 'notification settings never reach the public site');
  // What the site puts into src and href must be ours or an ordinary web link
  await ok(editor.c.put('/admin/settings/texts', { team: [{ name: 'A', telegram: 'javascript:alert(1)', photo: '' }] }), 422);
  await ok(editor.c.put('/admin/settings/texts', { team: [{ name: 'A', telegram: '', photo: 'https://elsewhere.example/a.png' }] }), 422);
  await ok(editor.c.put('/admin/settings/texts', { email: 'not an address' }), 422);
  await ok(editor.c.put('/admin/settings/slots', { vue: 'https://elsewhere.example/a.png' }), 422);
  // counter ids are printed into the pages' scripts: only their real shapes are saved
  await ok(editor.c.put('/admin/settings/seo', { ga: "G-AB12CD34');alert(1)//" }), 422);
  await ok(editor.c.put('/admin/settings/seo', { ym: '<script>' }), 422);
  await ok(editor.c.put('/admin/settings/seo', { gsc: '"><script>alert(1)</script>' }), 422);
  const seo = await ok(editor.c.put('/admin/settings/seo', { ga: 'G-AB12CD34EF', ym: '98765432' }));
  assert.equal(seo.ga, 'G-AB12CD34EF');
  assert.equal((await (await fetch(`${API}/site?lang=ru`)).json()).settings.seo.ym, '98765432');
  await ok(editor.c.put('/admin/settings/seo', { ga: '', ym: '' }));
  assert.ok((await ok(editor.c.get('/admin/settings'))).texts.team.every((m) => !m.telegram.startsWith('javascript')), 'a refused change saves nothing');
  await ok(editor.c.put('/admin/settings/design', { accent: 'green', sections: [] }));
});

test('settings: the footer, interface texts and hero badges', async () => {
  const { editor, manager } = ctx;
  await ok(manager.c.put('/admin/settings/footer', { links: [] }), 403);
  // only safe links: https, our own pages, mail and phone
  for (const url of ['javascript:alert(1)', '//evil.example', 'http://plain.example', 'https://a.example/"onmouseover="x'])
    await ok(editor.c.put('/admin/settings/footer', { links: [{ label: { ru: 'X' }, url, col: 'contact' }] }), 422);
  await ok(editor.c.put('/admin/settings/footer', { links: [{ label: { ru: ' ' }, url: 'https://t.me/gtc' }] }), 422);
  const f = await ok(editor.c.put('/admin/settings/footer', {
    blurb: { ru: 'Учебный центр', en: 'A training centre' },
    links: [{ label: { ru: 'Телеграм', en: 'Telegram' }, url: 'https://t.me/gtc', col: 'contact' }, { label: { ru: 'Политика' }, url: '/privacy', col: 'odd' }],
    hide: ['exams', 'nonsense'],
  }));
  assert.equal(f.links[1].col, 'center'); assert.deepEqual(f.hide, ['exams']);
  let site = await (await fetch(`${API}/site?lang=en`)).json();
  assert.equal(site.settings.footer.blurb, 'A training centre'); assert.equal(site.settings.footer.links[0].label, 'Telegram');
  assert.equal(site.settings.footer.links[1].label, 'Политика', 'an untranslated label falls back to Russian');
  // removing a link removes it: the footer is replaced, not merged
  assert.equal((await ok(editor.c.put('/admin/settings/footer', { links: [] }))).links.length, 0);

  await ok(editor.c.put('/admin/settings/dict', { ru: { 'nav.apply': 5 } }), 422);
  await ok(editor.c.put('/admin/settings/dict', { ru: { '../x': 'y' } }), 422);
  const d = await ok(editor.c.put('/admin/settings/dict', { ru: { 'nav.courses': 'Обучение', 'footer.learn': '  ' }, en: { 'nav.courses': 'Training' } }));
  assert.deepEqual(d.ru, { 'nav.courses': 'Обучение' }, 'a blank text means the standard one');
  site = await (await fetch(`${API}/site?lang=en`)).json();
  assert.equal(site.settings.dict.en['nav.courses'], 'Training'); assert.equal(site.settings.dict.ru['nav.courses'], 'Обучение', 'both languages reach the site');
  assert.deepEqual((await ok(editor.c.put('/admin/settings/dict', { ru: {}, en: {} }))).ru, {}, 'an emptied map stays empty');

  await ok(editor.c.put('/admin/settings/texts', { badges: { trained: { value: 'lots' } } }), 422);
  await ok(editor.c.put('/admin/settings/texts', { badges: { trained: { value: 12000, label: { ru: 'выпускников' } }, vue: { on: false } } }));
  site = await (await fetch(`${API}/site?lang=ru`)).json();
  assert.equal(site.settings.texts.badges.trained.value, 12000); assert.equal(site.settings.texts.badges.trained.label, 'выпускников');
  await ok(editor.c.put('/admin/settings/texts', { badges: {} }));
  await ok(editor.c.put('/admin/settings/footer', { links: [], hide: [] }));
});

test('media: upload, resize, use, protect, delete', async () => {
  const { editor, course } = ctx;
  const form = new FormData();
  form.append('file', new Blob([png(2400, 1200)], { type: 'image/png' }), 'Class_photo-2026.png');
  form.append('file', new Blob([png(40, 40, [0, 0, 0, 0])], { type: 'image/png' }), 'logo.png');
  const [photo, logo] = await ok(editor.c.call('POST', '/admin/media/upload', form));
  assert.equal(photo.width, 1920); assert.equal(photo.height, 960); assert.match(photo.path, /^\/media\/[0-9a-f-]+\.jpg$/);
  assert.equal(photo.name.ru, 'Class photo 2026'); assert.match(logo.path, /\.png$/);
  const file = await fetch(`http://127.0.0.1:${PORT}${photo.path}`);
  assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/jpeg'); assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(`http://127.0.0.1:${PORT}${photo.thumb}`)).status, 200);

  const bad = new FormData();
  bad.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'evil.png');
  assert.equal((await ok(editor.c.call('POST', '/admin/media/upload', bad), 422)).reason, 'not_an_image');
  await ok(ctx.manager.c.call('POST', '/admin/media/upload', form), 403);

  await ok(editor.c.patch(`/admin/media/${photo.id}`, { name: { ru: 'Аудитория', en: 'Classroom' } }));
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { cover: photo.path }));
  const used = (await ok(editor.c.get('/admin/media'))).find((m) => m.id === photo.id);
  assert.deepEqual(used.used, ['Курс TST']); assert.equal(used.name.en, 'Classroom');
  assert.equal((await ok(editor.c.del(`/admin/media/${photo.id}`), 409)).reason, 'in_use');
  await ok(editor.c.put(`/admin/r/courses/${course.id}`, { cover: '' }));
  await ok(editor.c.del(`/admin/media/${photo.id}`));
  assert.equal((await fetch(`http://127.0.0.1:${PORT}${photo.path}`)).status, 404, 'the file is gone from the disk');
  await ok(editor.c.del(`/admin/media/${logo.id}`));

  await ok(editor.c.post('/admin/media/video', { url: 'javascript:alert(1)' }), 422);
  const video = await ok(editor.c.post('/admin/media/video', { url: 'https://youtu.be/abcdefghijk', name: 'Ролик' }));
  assert.equal(video.kind, 'video');
  await ok(editor.c.del(`/admin/media/${video.id}`));
});

test('live preview drafts', async () => {
  const { editor } = ctx;
  await ok(editor.c.put('/admin/preview', { kind: 'nope', data: {} }), 422);
  // the footer and the interface texts have drafts too; the interface texts keep both languages
  await ok(editor.c.put('/admin/preview', { kind: 'footer', data: { blurb: { ru: 'Черновик подвала' } } }));
  const dk = await ok(editor.c.put('/admin/preview', { kind: 'dict', data: { v: 1, ru: { 'nav.courses': 'Обучение' }, en: { 'nav.courses': 'Training' } } }));
  const dd = await (await fetch(`${API}/preview/${dk.key}?lang=en`)).json();
  assert.equal(dd.data.ru['nav.courses'], 'Обучение'); assert.equal(dd.data.en['nav.courses'], 'Training');
  const a = await ok(editor.c.put('/admin/preview', { kind: 'texts', data: { h1: { ru: 'Черновик', en: 'Draft' } } }));
  const b = await ok(editor.c.put('/admin/preview', { kind: 'texts', data: { h1: { ru: 'Черновик 2', en: 'Draft 2' } } }));
  assert.equal(a.key, b.key, 'one draft per person and kind');
  const seen = await (await fetch(`${API}/preview/${a.key}?lang=en`)).json();
  assert.equal(seen.kind, 'texts'); assert.equal(seen.data.h1, 'Draft 2');
  assert.equal((await fetch(`${API}/preview/00000000-0000-0000-0000-000000000000`)).status, 404);
  assert.equal((await (await fetch(`${API}/site?lang=en`)).json()).settings.texts.h1, 'New headline', 'a draft does not change the site');
});

test('notifications: connect Telegram, add e-mail, send a test', async () => {
  const { owner } = ctx;
  const status = await ok(owner.get('/admin/notify/status'));
  assert.deepEqual(status, { telegram: true, bot: 'gtc_test_bot', email: true });
  const link = await ok(owner.post('/admin/notify/telegram-link'));
  assert.match(link.private, /^https:\/\/t\.me\/gtc_test_bot\?start=[0-9a-f]{24}$/);
  const code = link.private.split('=')[1];
  // someone who found the bot without a code is not connected
  tg.updates.push({ update_id: tg.nextId++, message: { chat: { id: 111, first_name: 'Чужой' }, text: '/start' } });
  tg.updates.push({ update_id: tg.nextId++, message: { chat: { id: 555, first_name: 'Лилия', last_name: 'К' }, text: `/start ${code}` } });
  await until('the bot to answer both chats', () => tg.sent.filter((m) => m.chat_id === 555 || m.chat_id === 111).length === 2);
  assert.match(tg.sent.find((m) => m.chat_id === 555).text, /Чат подключён/);
  assert.doesNotMatch(tg.sent.find((m) => m.chat_id === 111).text, /подключён/);
  const cfg = (await ok(owner.get('/admin/settings'))).notify;
  assert.deepEqual(cfg.telegram, [{ chat_id: 555, name: 'Лилия К', on: true }]);
  // the code works once
  tg.updates.push({ update_id: tg.nextId++, message: { chat: { id: 777, first_name: 'Повтор' }, text: `/start ${code}` } });
  await until('the bot to refuse a used code', () => tg.sent.some((m) => m.chat_id === 777));
  assert.equal((await ok(owner.get('/admin/settings'))).notify.telegram.length, 1);

  await ok(owner.put('/admin/settings/notify', { email: [{ addr: 'sales@gtc.test', on: true }, { addr: 'off@gtc.test', on: false }] }));
  const before = tg.sent.length;
  const sent = await ok(owner.post('/admin/notify/test'));
  assert.deepEqual(sent.channels, ['telegram', 'email']);
  await until('the test message in Telegram', () => tg.sent.length > before);
  await until('the test e-mail', () => mails.length === 1);
  assert.deepEqual(mails[0].to, ['sales@gtc.test']);
  if (GRAPH) {
    assert.equal(mails[0].via, 'graph', 'Microsoft 365 is used instead of the mail server');
    assert.equal(mails[0].from, 'site@gtc.test'); assert.equal(mails[0].auth, 'Bearer graph-token');
    assert.match(mails[0].subject, /^Тестовое уведомление/); assert.match(mails[0].body, /Так будут приходить новые заявки/);
    assert.deepEqual(graphLogins, [{ grant_type: 'client_credentials', client_id: 'client-1', client_secret: 'graph-secret', scope: 'https://graph.microsoft.com/.default' }]);
  } else assert.match(mails[0].body, /Subject: =\?utf-8\?/i);
});

test('applications: from the form to «Записан», with history and notifications', async () => {
  const { manager, owner, course, session } = ctx;
  const [tgBefore, mailBefore] = [tg.sent.length, mails.length];
  const send = (body) => fetch(`${API}/leads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const form = { kind: 'course', name: 'Фируза Рахимова', phone: '+992 90 123 45 67', email: 'firuza@example.tj', course: 'test-course', session: session.id, format: 'offline', seats: 2, comment: 'Нужен счёт <на компанию>', locale: 'ru', consent: true };
  assert.equal((await send(form)).status, 200);
  assert.equal((await send({ ...form, name: 'x' })).status, 422);
  assert.equal((await send(form)).status, 200, 'a double click is answered ok');
  await until('the application in Telegram', () => tg.sent.length > tgBefore);
  await until('the application by e-mail', () => mails.length > mailBefore);
  if (GRAPH) {
    assert.match(mails.at(-1).subject, /^Новая заявка: Фируза Рахимова/); assert.match(mails.at(-1).body, /Фируза Рахимова/);
    assert.equal(graphLogins.length, 1, 'the token is reused');
  }
  const msg = tg.sent.at(-1);
  assert.equal(msg.chat_id, 555); assert.match(msg.text, /Новая заявка № \d+/); assert.match(msg.text, /&lt;на компанию&gt;/, 'visitor text is escaped');
  assert.match(msg.text, /\/admin\/leads\?id=\d+/);

  const list = await ok(manager.c.get('/admin/leads'));
  assert.equal(list.items.length, 1, 'the double click made one application'); assert.equal(list.counts.new, 1);
  const lead = list.items[0];
  assert.equal(lead.course.code, 'TST'); assert.equal(lead.session.office, 'Алматы'); assert.equal(lead.seats, 2);
  assert.equal((await ok(manager.c.get('/admin/leads?q=9012345'))).items.length, 1);
  assert.equal((await ok(manager.c.get('/admin/leads?q=' + encodeURIComponent('рахим')))).items.length, 1);
  assert.equal((await ok(manager.c.get('/admin/leads?q=nobody'))).items.length, 0);
  assert.equal((await ok(manager.c.get('/admin/leads?status=work'))).items.length, 0);

  await ok(manager.c.patch(`/admin/leads/${lead.id}`, { status: 'archived' }), 422);
  const noted = await ok(manager.c.patch(`/admin/leads/${lead.id}`, { note: 'Перезвонить в пятницу' }));
  assert.equal(noted.note, 'Перезвонить в пятницу'); assert.equal(noted.events[0].kind, 'note'); assert.equal(noted.events[0].by, 'manager');
  const sentBefore = tg.sent.length;
  const enrolled = await ok(manager.c.patch(`/admin/leads/${lead.id}`, { status: 'enrolled' }));
  assert.equal(enrolled.status, 'enrolled'); assert.equal(enrolled.events[0].body, 'Статус: Новая → Записан');
  assert.deepEqual(enrolled.events[0].channels, ['telegram']); assert.ok(enrolled.changed_at);
  assert.equal(enrolled.events.at(-1).kind, 'new'); assert.deepEqual(enrolled.events.at(-1).channels, ['telegram', 'email']);
  await until('the status change in Telegram', () => tg.sent.length > sentBefore);
  assert.match(tg.sent.at(-1).text, /Новая → Записан/);
  assert.match(tg.sent.at(-1).text, /Изменил\(а\): manager/);
  // the session counts seats by itself: one enrolled application = one seat taken
  const booked = async () => (await (await fetch(`${API}/sessions?lang=ru&scope=schedule`)).json()).find((s) => s.id === session.id).booked;
  assert.equal(await booked(), 2, 'two listeners take two seats');
  assert.equal((await ok(manager.c.get('/admin/r/sessions'))).find((x) => x.id === session.id).taken, 2);
  await ok(manager.c.patch(`/admin/leads/${lead.id}`, { status: 'declined' }));
  assert.equal(await booked(), 0, 'a declined application frees them');
  await ok(manager.c.patch(`/admin/leads/${lead.id}`, { status: 'enrolled' }));
  const dash = await ok(manager.c.get('/admin/dashboard'));
  assert.equal(dash.series.length, 14); assert.equal(dash.series.at(-1), 1); assert.equal(dash.new_leads, 0); assert.equal(dash.recent[0].id, lead.id);
  assert.deepEqual((await ok(ctx.editor.c.get('/admin/dashboard'))).recent, [], 'an editor sees no applications on the dashboard');

  const feed = await ok(owner.get('/admin/feed'));
  assert.ok(feed.unread > 0); assert.ok(feed.items.some((i) => i.kind === 'new' && i.lead_id === lead.id) && feed.items.some((i) => i.kind === 'status'));
  assert.ok(!(await ok(ctx.editor.c.get('/admin/feed'))).items.some((i) => i.lead_id), 'an editor does not see applicants in the bell');
  await ok(owner.post('/admin/feed/seen'));
  assert.equal((await ok(owner.get('/admin/feed'))).unread, 0);

  const csv = await manager.c.get('/admin/leads.csv');
  assert.equal(csv.status, 200); assert.match(csv.headers.get('content-disposition'), /attachment/);
  const bytes = Buffer.from(await (await fetch(`${API}/admin/leads.csv`, { headers: { cookie: manager.c.cookie } })).arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Excel needs the byte-order mark');
  const rows = csv.text.split('\r\n');
  assert.equal(rows.length, 2); assert.match(rows[1], /"Фируза Рахимова";"\+992 90 123 45 67"/); assert.match(rows[1], /"Записан"/); assert.match(rows[1], /"TST — Новое имя"/);
  // Requests that are not for a course are named in words, not by their internal code
  assert.equal((await send({ kind: 'pick', name: 'Подбор Курсов', phone: '+7 701 000 11 22', locale: 'ru', consent: true })).status, 200);
  const pick = (await manager.c.get('/admin/leads.csv')).text.split('\r\n').find((r) => r.includes('Подбор Курсов'));
  assert.match(pick, /"Подбор курса"/); assert.doesNotMatch(pick, /"pick"/);
  const extra = (await ok(manager.c.get('/admin/leads?q=' + encodeURIComponent('Подбор Курсов')))).items[0];
  await ok(manager.c.del(`/admin/leads/${extra.id}`));

  await ok(manager.c.del(`/admin/leads/${lead.id}`));
  await ok(manager.c.get(`/admin/leads/${lead.id}`), 404);
});

test('the site is told to refresh after a save', async () => {
  await until('cache refresh calls', () => hooks.length > 5);
  assert.ok(hooks.every((h) => h.secret === SECRET));
  const tags = new Set(hooks.flatMap((h) => h.tags));
  for (const t of ['site', 'courses', 'news', 'pages', 'redirects']) assert.ok(tags.has(t), `missing tag ${t}`);
});

test('clean-up through the API, blocked accounts, sign-out', async () => {
  const { owner, editor, manager, course, news } = ctx;
  await ok(editor.c.del(`/admin/r/news/${news.id}`));
  await ok(editor.c.del(`/admin/r/courses/${course.id}`));
  assert.equal((await fetch(`${API}/courses/test-course`)).status, 404);
  assert.equal((await ok(editor.c.get('/admin/r/sessions'))).some((s) => s.course_id === course.id), false, 'its dates go with it');
  await ok(owner.patch(`/admin/users/${editor.id}`, { active: false }));
  await ok(editor.c.get('/admin/me'), 401);
  assert.equal((await editor.c.login(editor.email, editor.password)).status, 422, 'a blocked account cannot sign in');
  await ok(owner.del(`/admin/users/${manager.id}`));
  await ok(manager.c.get('/admin/me'), 401);
  const out = await owner.post('/admin/logout');
  assert.match(out.setCookie, /Max-Age=0/);
  await ok(owner.get('/admin/me'), 401);
});

test('ten wrong passwords close the door for that address', async () => {
  const c = new Client();
  let status;
  for (let i = 0; i < 12; i++) status = (await c.login(ctx.ownerEmail, `wrong-${i}`)).status;
  assert.equal(status, 429);
  assert.equal((await c.login(ctx.ownerEmail, ctx.ownerPassword)).status, 429, 'even the right password waits');
});

// ---- run ----
let api, media, failed = 0;
const psql = (sql) => execFileSync('psql', [`${PG}/postgres`, '-qAt', '-c', sql], { stdio: ['ignore', 'pipe', 'pipe'] });
try {
  assert.ok(existsSync(BIN), 'build the API first: cd api && cargo build');
  const [fakePort, smtpPort] = [await listen(fake), await listen(smtp)];
  media = mkdtempSync(path.join(tmpdir(), 'gtc-test-media-'));
  psql(`create database ${DB}`);
  ctx.ownerEmail = 'owner@gtc.test';
  ctx.ownerPassword = randomBytes(12).toString('base64url');
  const env = {
    ...process.env, DATABASE_URL: `${PG}/${DB}`, BIND: `127.0.0.1:${PORT}`, MEDIA_DIR: media, SEED_DIR: path.join(root, 'api/seed'),
    SITE_URL: ORIGIN, WEB_URL: `http://127.0.0.1:${fakePort}`, REVALIDATE_SECRET: SECRET, TRUST_PROXY: 'false',
    TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_API_URL: `http://127.0.0.1:${fakePort}`, TELEGRAM_CHAT_IDS: '',
    SMTP_URL: `smtp://127.0.0.1:${smtpPort}`, SMTP_FROM: 'GTC <site@gtc.test>', RUST_LOG: process.env.RUST_LOG ?? 'gtc_api=warn',
    ...(GRAPH && {
      MS_TENANT_ID: 'tenant-1', MS_CLIENT_ID: 'client-1', MS_CLIENT_SECRET: 'graph-secret', MS_SENDER: 'site@gtc.test',
      MS_LOGIN_URL: `http://127.0.0.1:${fakePort}`, MS_GRAPH_URL: `http://127.0.0.1:${fakePort}`,
    }),
  };
  const cli = (...args) => execFileSync(BIN, args, { env, cwd: path.join(root, 'api'), stdio: ['ignore', 'pipe', 'inherit'] }).toString();
  cli('seed');
  assert.match(cli('user', 'add', ctx.ownerEmail, '--name', 'Владелец', '--password', ctx.ownerPassword), /Created owner@gtc\.test \(owner\)/);
  api = spawn(BIN, ['serve'], { env, cwd: path.join(root, 'api'), stdio: ['ignore', 'inherit', 'inherit'] });
  await until('the API to start', async () => (await fetch(`http://127.0.0.1:${PORT}/healthz`).catch(() => null))?.ok, 15000);

  for (const [name, fn] of tests) {
    try { await fn(); console.log(`  ok    ${name}`); }
    catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.stack ?? e).split('\n').slice(0, 6).join('\n        ')}`); }
  }
} catch (e) {
  failed++;
  console.error('setup failed:', e.message);
} finally {
  api?.kill('SIGTERM');
  await sleep(300);
  try { psql(`drop database if exists ${DB} with (force)`); } catch (e) { console.error('could not drop the test database:', e.message); }
  if (media) rmSync(media, { recursive: true, force: true });
  fake.close(); smtp.close(); fake.closeAllConnections?.();
}
console.log(failed ? `\n${failed} failed` : `\nall ${tests.length} passed`);
process.exit(failed ? 1 : 0);
