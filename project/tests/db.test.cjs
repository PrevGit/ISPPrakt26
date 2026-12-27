'use strict';

// Запуск из корня проекта: node --test tests/db.test.cjs
// В каждой проверке свой аналог localStorage в памяти. Браузер пользователя не затрагивается.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const script = new vm.Script(fs.readFileSync(path.join(__dirname, '../src/js/db.js'), 'utf8'));

function open(storage) {
  const window = { localStorage: storage, crypto: webcrypto };
  script.runInNewContext({ window });
  return window.KSP;
}

function fixture() {
  const map = new Map();
  const storage = {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value)
  };
  const api = open(storage);
  const initial = api.read();
  const raw = () => storage.getItem(api.key);
  const rev = () => api.read().revision;
  return { api, initial, storage, raw, rev };
}

const client = {
  name: 'АО «Пример»', contact: 'Ирина Волкова',
  phone: '+7 (000) 555-23-32', email: 'irina@example.com'
};
const service = { name: 'Проверка датчика', description: 'Сверка показаний на стенде.' };
const request = {
  clientId: 'c1', serviceId: 's1', subject: 'Автоматика насоса',
  details: 'Нужна настройка реле давления.', priority: 'high', assignee: ''
};
const form = { ...client, ...request };
const noAccess = { code: 'DENIED' };
const invalid = { code: 'VALIDATION' };

test('Начальные данные загружаются один раз и переживают повторный запуск', () => {
  const { initial, storage, raw } = fixture();
  assert.equal(initial.clients.length, 8);
  assert.equal(initial.services.length, 6);
  assert.equal(initial.requests.length, 18);
  assert.equal(initial.revision, 1);
  assert.equal(initial.nextNumber, 1019);
  assert.equal(new Set(initial.requests.map(r => r.status)).size, 4);
  const snapshot = raw();
  initial.requests.length = 0;
  assert.equal(JSON.stringify(open(storage).read()), snapshot);
});

test('Клиенты и услуги создаются, читаются, меняются и удаляются', () => {
  const { api, rev, initial } = fixture();
  for (const [collection, sample, role] of [['clients', client, 'manager'], ['services', service, 'admin']]) {
    const saved = api.save(role, collection, sample, rev());
    assert.match(saved.id, /^[a-zA-Z0-9_-]+$/);
    const find = () => api.read()[collection].find(item => item.id === saved.id);
    assert.deepEqual(find(), saved);
    const updated = api.save(role, collection, { ...saved, name: 'Новое название' }, rev());
    assert.equal(updated.id, saved.id);
    assert.equal(find().name, 'Новое название');
    api.remove('admin', collection, saved.id, rev());
    assert.equal(find(), undefined);
    assert.deepEqual(api.read()[collection], initial[collection]);
  }
});

test('Номер новой заявки не повторяется после удаления последней', () => {
  const { api, rev } = fixture();
  const saved = api.save('manager', 'requests', { ...request, status: 'done', number: 42, history: [] }, rev());
  assert.equal(saved.number, 1019);
  assert.equal(saved.status, 'new');
  assert.equal(saved.history.length, 1);
  const edit = api.save('manager', 'requests', { ...saved, priority: 'low', status: 'work' }, rev());
  assert.equal(edit.status, 'new');
  assert.equal(edit.priority, 'low');
  assert.equal(edit.history.length, 2);
  api.remove('admin', 'requests', saved.id, rev());
  const next = api.save('admin', 'requests', request, rev());
  assert.equal(next.number, 1020);
  assert.notEqual(next.id, saved.id);
});

test('Сайт создаёт клиента и связанную заявку одним сохранением', () => {
  const { api, initial, storage, rev } = fixture();
  const submitted = api.submit(form, rev());
  const db = open(storage).read();
  assert.equal(db.revision, initial.revision + 1);
  assert.equal(db.clients.length, initial.clients.length + 1);
  assert.equal(db.requests.length, initial.requests.length + 1);
  assert.equal(submitted.status, 'new');
  assert.equal(submitted.priority, 'normal');
  assert.equal(submitted.assignee, '');
  assert.equal(submitted.history[0].actor, 'Сайт');
  assert.equal(db.clients.find(c => c.id === submitted.clientId).email, client.email);
});

test('Повторная заявка привязывается к клиенту, чужие данные не перезаписываются', () => {
  const { api, rev, raw } = fixture();
  const first = api.submit(form, rev());
  const second = api.submit({ ...form, email: 'IRINA@EXAMPLE.COM', phone: '80005552332' }, rev());
  assert.equal(first.clientId, second.clientId);
  assert.notEqual(first.id, second.id);
  const snapshot = raw();
  for (const values of [{ name: 'Цех' }, { contact: 'Лев' }, { phone: '80005552333' }]) {
    assert.throws(() => api.submit({ ...form, ...values }, rev()), invalid);
  }
  assert.equal(raw(), snapshot);
});

test('Ошибки формы не оставляют клиента без заявки', () => {
  const { api, rev, raw } = fixture();
  const snapshot = raw();
  for (const values of [
    { name: '   ' }, { name: 'я'.repeat(101) }, { contact: 'Я' },
    { phone: '123' }, { phone: '+80005552332' }, { phone: '8abc0005552332' },
    { email: 'irina@' }, { email: 'irina@example' }, { email: 'irina..v@example.com' },
    { serviceId: 'missing' }, { subject: '  Я ' }, { details: 'x'.repeat(2001) }
  ]) {
    assert.throws(() => api.submit({ ...form, ...values }, rev()), invalid);
  }
  assert.equal(raw(), snapshot);
});

test('Уникальность почты и названия услуги проверяется независимо от регистра', () => {
  const { api, initial, rev, raw } = fixture();
  const snapshot = raw();
  const duplicate = { ...client, email: initial.clients[0].email.toUpperCase() };
  assert.throws(() => api.save('manager', 'clients', duplicate, rev()), invalid);
  const other = { ...initial.services[1], name: ' АВТОМАТИЗАЦИЯ   производства ' };
  assert.throws(() => api.save('admin', 'services', other, rev()), invalid);
  assert.equal(raw(), snapshot);
});

test('Связанные справочники нельзя удалить, внешние ключи проверяются', () => {
  const { api, rev, raw } = fixture();
  const snapshot = raw();
  assert.throws(() => api.remove('admin', 'clients', request.clientId, rev()), invalid);
  assert.throws(() => api.remove('admin', 'services', request.serviceId, rev()), invalid);
  for (const values of [{ serviceId: 'c1' }, { clientId: '' }, { assignee: 'Незнакомый' }, { priority: 'other' }]) {
    assert.throws(() => api.save('manager', 'requests', { ...request, ...values }, rev()), invalid);
  }
  assert.equal(raw(), snapshot);
});

test('Ограничения ролей работают и при прямом вызове методов модели', () => {
  const { api, raw, rev } = fixture();
  const snapshot = raw();
  for (const role of ['manager', 'engineer', 'viewer', 'guest']) {
    assert.throws(() => api.remove(role, 'requests', 'r1018', rev()), noAccess);
    assert.throws(() => api.save(role, 'services', service, rev()), noAccess);
    assert.throws(() => api.restore(role, snapshot, rev()), noAccess);
    assert.throws(() => api.reset(role, rev()), noAccess);
    if (role === 'manager') continue;
    assert.throws(() => api.save(role, 'clients', client, rev()), noAccess);
    assert.throws(() => api.save(role, 'requests', request, rev()), noAccess);
    assert.throws(() => api.move(role, 'r1018', 'cancelled', 'Причина', rev()), noAccess);
    if (role !== 'engineer') assert.throws(() => api.move(role, 'r1016', 'work', '', rev()), noAccess);
  }
  assert.equal(raw(), snapshot);
});

test('Принятие требует инженера, завершение требует результата, выполненная заявка закрыта', () => {
  const { api, rev } = fixture();
  const saved = api.save('manager', 'requests', request, rev());
  const move = (status, comment = '') => api.move('engineer', saved.id, status, comment, rev());
  assert.throws(() => move('work'), invalid);
  assert.throws(() => move('done', 'Ок.'), invalid);
  api.save('manager', 'requests', { ...saved, assignee: api.engineers[0] }, rev());
  const active = move('work');
  assert.equal(active.status, 'work');
  assert.throws(() => api.save('admin', 'requests', { ...active, assignee: '' }, rev()), invalid);
  assert.throws(() => move('done', '    '), invalid);
  const done = move('done', 'Настройка завершена');
  assert.equal(done.status, 'done');
  assert.equal(done.history.length, 4);
  assert.match(done.history[3].text, /Настройка завершена/);
  assert.throws(() => api.save('admin', 'requests', done, rev()), invalid);
  assert.throws(() => api.move('admin', done.id, 'new', '', rev()), invalid);
});

test('Отмена требует причины, повторное открытие доступно администратору', () => {
  const { api, initial, rev } = fixture();
  for (const record of initial.requests.slice(0, 2)) {
    const move = (role, status, note = '') => api.move(role, record.id, status, note, rev());
    assert.throws(() => move('manager', 'cancelled'), invalid);
    const cancelled = move('manager', 'cancelled', 'Просьба клиента');
    assert.equal(cancelled.status, 'cancelled');
    assert.throws(() => api.save('manager', 'requests', cancelled, rev()), invalid);
    assert.throws(() => move('manager', 'new'), noAccess);
    assert.equal(move('admin', 'new').status, 'new');
  }
});

test('Устаревшая форма не затирает изменения другой вкладки', () => {
  const { api, storage, rev, raw } = fixture();
  const other = open(storage);
  const old = rev();
  other.submit(form, old);
  const snapshot = raw();
  for (const action of [
    () => api.remove('admin', 'requests', 'r1018', old),
    () => api.submit(form, old),
    () => api.restore('admin', snapshot, old),
    () => api.reset('admin', old),
    () => api.reset('admin', null)
  ]) assert.throws(action, { code: 'REVISION' });
  assert.equal(raw(), snapshot);
});

test('Сброс и восстановление копии возвращают все записи и историю', () => {
  const { api, raw, rev } = fixture();
  api.submit(form, rev());
  const snapshot = raw();
  api.reset('admin', rev());
  assert.equal(api.read().requests.length, 18);
  const prior = rev();
  api.restore('admin', snapshot, prior);
  assert.deepEqual(JSON.parse(raw()), { ...JSON.parse(snapshot), revision: prior + 1 });
});

test('Неправильный JSON, повтор ключа, битые связи и история блокируют импорт', () => {
  const { api, raw, rev } = fixture();
  const snapshot = raw();
  const restore = json => api.restore('admin', json, rev());
  assert.throws(() => restore('{'));
  for (const damage of [
    db => db.version++, db => db.revision = 0, db => db.services = {},
    db => db.clients[0].id = 'bad id', db => db.services[0].id = db.clients[0].id,
    db => db.requests[0].number = db.requests[1].number, db => db.nextNumber--,
    db => db.requests[0].clientId = 'c0', db => db.services.pop(),
    db => db.requests[0].status = 'deleted', db => db.requests[1].assignee = '',
    db => db.clients[0].email = db.clients[1].email, db => db.requests[0].history = [],
    db => db.requests[0].createdAt = 'январь', db => db.requests[1].history.reverse()
  ]) {
    const db = JSON.parse(snapshot);
    damage(db);
    assert.throws(() => restore(JSON.stringify(db)), invalid);
    assert.equal(raw(), snapshot);
  }
});

test('Повреждённая база сохраняется до явного восстановления или сброса', () => {
  const { api, storage, raw } = fixture();
  const backup = raw();
  storage.setItem(api.key, '{');
  assert.throws(() => api.read(), { code: 'CORRUPT' });
  assert.throws(() => api.reset('manager', null), noAccess);
  assert.equal(raw(), '{');
  api.restore('admin', backup, null);
  assert.equal(api.read().clients.length, 8);
  storage.setItem(api.key, 'null');
  api.reset('admin', null);
  assert.equal(api.read().services.length, 6);
});

test('Запрет чтения и превышение квоты дают ошибку без частичной записи', () => {
  const { api, storage, raw, rev } = fixture();
  const snapshot = raw();
  const denied = () => { throw new Error('Нет доступа'); };
  storage.setItem = denied;
  assert.throws(() => api.submit(form, rev()), { code: 'STORAGE' });
  assert.equal(raw(), snapshot);
  storage.getItem = denied;
  assert.throws(() => api.read(), { code: 'STORAGE' });
});
