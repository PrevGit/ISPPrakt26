'use strict';

// Запуск из каталога проекта: node tests/ui.cjs
// Нужны Node.js, установленный Google Chrome и пакет playwright.
// Тесты работают с отдельным профилем. Данные в обычном браузере не используются.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const startURL = pathToFileURL(path.resolve(__dirname, '../src/index.html')).href;
const tmp = fs.realpathSync(os.tmpdir());
const profile = fs.mkdtempSync(path.join(tmp, 'ksp-ui-'));
const errors = [];
let browser, page, step = 0;

async function openBrowser() {
  browser = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, chromiumSandbox: true,
    acceptDownloads: true, viewport: { width: 1440, height: 900 }
  });
  page = browser.pages()[0] || await browser.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(startURL);
  await at('#landing .btn-consult').first().waitFor();
}

const at = selector => page.locator(selector);
const read = () => page.evaluate(() => window.KSP.read());
const field = name => at(`#editor [name="${name}"]`);
const rows = '#results tbody tr[data-id]';
const ids = () => at(rows).evaluateAll(list => list.map(row => row.dataset.id));
const waitRoute = hash => page.waitForURL(url => url.hash === hash);
const absent = async selector => assert.equal(await at(selector).filter({ visible: true }).count(), 0, selector);

function passed(title) {
  assert.deepEqual(errors, [], 'Исключение на странице: ' + errors.join(', '));
  console.log(`OK ${String(++step).padStart(2, '0')}  ${title}`);
}

async function section(name) {
  const hash = '#/' + name;
  await at(`#app aside a[href="${hash}"]`).first().click();
  await waitRoute(hash);
  await at(({ reports: '#total', data: '#backup' })[name] || '#results').waitFor();
}

async function details(collection, id) {
  const hash = `#/${collection}/${id}`;
  await at(`${rows}[data-id="${id}"] a[href="${hash}"]`).first().click();
  await waitRoute(hash);
}

async function confirm() {
  await at('#editor [type="submit"]').click();
  if (await at('#formError').isVisible() && (await at('#formError').innerText()).trim()) {
    assert.fail(await at('#formError').innerText());
  }
  await at('#editor').waitFor({ state: 'hidden' });
}

async function fillForm(data, prefix = '#editor') {
  for (const [name, value] of Object.entries(data)) {
    await at(`${prefix} [name="${name}"]`).fill(value);
  }
}

async function downloadedBytes(selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), at(selector).click()]);
  assert.equal(await file.failure(), null);
  const bytes = fs.readFileSync(await file.path());
  assert.ok(bytes.length > 0, 'Пустой файл ' + file.suggestedFilename());
  return bytes;
}

async function noOverflow(where) {
  const delta = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(delta <= 1, `${where}. Выход за границы экрана на ${delta} пикс.`);
}

const person = {
  name: 'АО «Тестовый цех»', contact: 'Светлана Примерова',
  phone: '+7 (999) 000-00-41', email: 'ceh@example.test'
};
const request = {
  subject: 'Контроль давления на линии ТС-482',
  details: 'Нужно передать показания датчика давления в диспетчерскую.'
};

async function submitFromSite() {
  const before = await read();
  const serviceId = before.services[0].id;
  await at('#landing .btn-consult').first().click();
  await fillForm({ ...person, ...request, phone: '123' }, '#consult-form');
  await at('#consult-form [name="serviceId"]').selectOption(serviceId);
  const send = at('#consult-form [type="submit"]');
  await send.click();
  await at('#consult-form').waitFor();
  assert.ok(await at('#consult-form :invalid').count() > 0 ||
    (await at('#consult-error').innerText()).trim().length > 0, 'Нет предупреждения о телефоне');
  assert.deepEqual(await read(), before);
  passed('Короткий телефон отклонён, база не изменилась');

  await at('#consult-form [name="phone"]').fill(person.phone);
  await send.click();
  await at('#consult-success').waitFor();
  const after = await read();
  assert.equal(after.requests.length, before.requests.length + 1);
  assert.equal(after.clients.length, before.clients.length + 1);
  const created = after.requests.find(r => r.subject === request.subject);
  const client = after.clients.find(c => c.email === person.email);
  assert.equal(created.clientId, client.id);
  assert.equal(created.serviceId, serviceId);
  assert.equal(created.status, 'new');
  assert.ok((await at('#consult-success').innerText()).includes(String(created.number)));
  await at('#open-request').click();
  await waitRoute('#/requests/' + created.id);
  await at('#history').waitFor();
  assert.ok((await at('#app').innerText()).includes(request.subject));
  passed('Отправка с сайта, создание клиента и переход к его заявке');
  return created;
}

async function relaunch(created) {
  const before = await read();
  await browser.close();
  await openBrowser();
  await at('#landing .cabinet').first().click();
  await waitRoute('#/requests');
  await at(rows).first().waitFor();
  assert.deepEqual(await read(), before);
  assert.equal((await ids())[0], created.id);
  assert.ok((await at(rows).first().innerText()).includes(String(created.number)));
  passed('Полный перезапуск Chrome с тем же профилем сохранил базу и новую запись');
}

async function browse(created) {
  const { requests, services } = await read();
  const ordered = requests.sort((a, b) => a.number - b.number).map(r => r.id);
  for (const order of ['oldest', 'newest']) {
    await at('#sort').selectOption(order);
    assert.deepEqual(await ids(), order === 'oldest' ? ordered : ordered.slice().reverse());
  }
  passed('Сортировка всех строк по возрастанию и убыванию номера');

  await at('#query').fill('тс-482');
  await at(rows).nth(1).waitFor({ state: 'detached' });
  assert.deepEqual(await ids(), [created.id]);
  await at('[data-status="new"]').click();
  await at('#serviceFilter').selectOption(services.find(s => s.id !== created.serviceId).id);
  assert.deepEqual(await ids(), []);
  await at('#serviceFilter').selectOption(created.serviceId);
  await at('#priorityFilter').selectOption('normal');
  assert.deepEqual(await ids(), [created.id]);
  await at('#priorityFilter').selectOption('high');
  assert.deepEqual(await ids(), []);
  await at('#clearFilters').first().click();
  assert.equal((await ids()).length, requests.length);
  await at('[data-status="work"]').click();
  const inWork = requests.filter(r => r.status === 'work').map(r => r.id);
  assert.ok(inWork.length > 0);
  assert.deepEqual((await ids()).sort(), inWork.sort());
  await at('[data-status="all"]').click();
  passed('Поиск без учёта регистра, фильтры, пустая выдача и сброс');
}

async function processRequest(created) {
  const role = name => at('#role').selectOption(name);
  const getRequest = async () => (await read()).requests.find(r => r.id === created.id);
  await role('viewer');
  await absent('#create');
  await details('requests', created.id);
  await absent('#edit, #delete, [data-move]');
  await role('manager');
  await absent('#delete');
  await at('#edit').click();
  const assignee = await page.evaluate(() => window.KSP.engineers[0]);
  await field('assignee').selectOption(assignee);
  await field('priority').selectOption('high');
  await confirm();
  assert.equal((await getRequest()).assignee, assignee);
  assert.equal((await getRequest()).priority, 'high');
  passed('Права наблюдателя и менеджера, назначение инженера и приоритета');

  await role('engineer');
  await absent('#edit, #delete, [data-move="cancelled"]');
  await at('[data-move="work"]').click();
  await confirm();
  assert.equal((await getRequest()).status, 'work');
  await at('[data-move="done"]').click();
  await at('#editor [type="submit"]').click();
  assert.ok(await at('#editor').isVisible());
  assert.equal((await getRequest()).status, 'work');
  const result = 'Показания выведены на экран оператора';
  await field('comment').fill(result);
  await confirm();
  const done = await getRequest();
  assert.equal(done.status, 'done');
  assert.ok(done.history.length >= created.history.length + 3);
  assert.ok((await at('#history').innerText()).includes(result));
  await role('admin');
  await absent('#edit, [data-move]');
  passed('Работа инженера, обязательный результат, история и запрет редактирования после завершения');
}

async function dictionary(collection, linkedId, data) {
  await section(collection);
  await details(collection, linkedId);
  const before = await read();
  await at('#delete').click();
  await at('#editor [type="submit"]').click();
  await at('#formError').waitFor();
  assert.ok((await at('#formError').innerText()).trim());
  assert.deepEqual(await read(), before);
  await at('#editor [data-close]').first().click();
  await section(collection);
  await at('#create').click();
  await fillForm(data);
  await confirm();
  const added = (await read())[collection].find(item => item.name === data.name);
  assert.ok(added);
  await waitRoute(`#/${collection}/${added.id}`);
  assert.ok((await at('#app').innerText()).includes(data.name));
  await at('#edit').click();
  const changed = data.name + ' 2';
  await field('name').fill(changed);
  await confirm();
  assert.equal((await read())[collection].find(item => item.id === added.id).name, changed);
  await at('#delete').click();
  await confirm();
  await waitRoute('#/' + collection);
  assert.deepEqual((await read())[collection], before[collection]);
  passed((collection === 'clients' ? 'Клиенты' : 'Услуги') +
    ' — запрет удаления связанной записи, создание, просмотр, правка и удаление свободной');
}

async function manualRequest(created) {
  await section('requests');
  const before = (await read()).requests;
  const subject = 'Проверка резервного датчика';
  await at('#create').click();
  await field('clientId').selectOption(created.clientId);
  await field('serviceId').selectOption(created.serviceId);
  await field('priority').selectOption('low');
  await fillForm({ subject, details: 'Проверить показания на стенде.' });
  await confirm();
  const added = (await read()).requests.find(r => r.subject === subject);
  assert.ok(added && added.number > created.number && added.priority === 'low');
  await waitRoute('#/requests/' + added.id);
  await at('#delete').click();
  await confirm();
  await waitRoute('#/requests');
  assert.deepEqual((await read()).requests, before);
  passed('Ручное создание заявки, новый номер и удаление администратором');
}

async function report(created) {
  await section('reports');
  const { requests } = await read();
  assert.equal(Number((await at('#total').innerText()).trim()), requests.length);
  const csv = await downloadedBytes('#csv');
  assert.ok(csv.includes(String(created.number)), 'В CSV нет номера созданной заявки');
  passed('Число заявок в сводке и выгрузка добавленной записи в CSV');
}

async function backup(created) {
  await section('data');
  const before = await read();
  const bytes = await downloadedBytes('#backup');
  const data = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  assert.deepEqual(data.requests, before.requests);
  await at('#reset').click();
  await confirm();
  assert.ok(!(await read()).requests.some(r => r.id === created.id));
  await at('#restore').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: bytes });
  await confirm();
  const restored = await read();
  for (const key of ['requests', 'clients', 'services']) {
    assert.deepEqual(restored[key], before[key]);
  }
  passed('Скачивание JSON, возврат к демоданным и восстановление всех трёх коллекций');
}

async function mobile(created) {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [hash, selector] of [
    ['#home', '#landing .btn-consult'], ['#/requests', rows],
    ['#/requests/' + created.id, '#history'], ['#/reports', '#total']
  ]) {
    await page.goto(startURL + hash);
    await at(selector).first().waitFor();
    await noOverflow(hash);
  }
  passed('При ширине 390 пикселей главная, список, карточка и отчёт помещаются по ширине');
}

async function run() {
  try {
    await openBrowser();
    const created = await submitFromSite();
    await relaunch(created);
    await browse(created);
    await processRequest(created);
    await dictionary('clients', created.clientId, {
      name: 'Учебный комбинат', contact: 'Пётр Примеров',
      phone: '+7 999 000-00-42', email: 'test42@example.test'
    });
    await dictionary('services', created.serviceId, {
      name: 'Проверка стенда', description: 'Диагностика учебного стенда.'
    });
    await manualRequest(created);
    await report(created);
    await backup(created);
    await mobile(created);
    console.log(`Пройдено проверок: ${step}. Ошибок JavaScript нет.`);
  } finally {
    if (browser) await browser.close();
    // Удаляем исключительно временный каталог, выделенный этому запуску.
    const actual = fs.realpathSync(profile);
    if (actual === profile && path.dirname(actual) === tmp && /^ksp-ui-[a-zA-Z0-9]{6}$/.test(path.basename(actual))) {
      fs.rmSync(actual, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
    }
  }
}

run().catch(error => {
  console.error(`Сбой на проверке ${step + 1}.`, error);
  process.exitCode = 1;
});
