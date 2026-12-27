// Локальная модель «КСП-Автоматика». Все коллекции входят в один снимок:
// новая организация и её первая заявка сохраняются одним вызовом setItem.
(() => {
  'use strict';

  const key = 'ksp.automation.v1';
  const engineers = Object.freeze(['Анна Белова', 'Илья Соколов', 'Виктор Орлов']);
  const actors = { admin: 'Администратор', manager: 'Менеджер', engineer: 'Инженер' };
  const operations = {
    'new:work': 'В работе',
    'work:done': 'Выполнена',
    'new:cancelled': 'Отменена',
    'work:cancelled': 'Отменена',
    'cancelled:new': 'Возвращена в новые'
  };

  function check(condition, message, code = 'VALIDATION') {
    if (!condition) throw Object.assign(new Error(message), { code });
  }

  function allow(role, ...roles) {
    check(roles.includes(role), 'У выбранной роли нет прав на это действие.', 'DENIED');
  }

  function object(value) {
    check(value && typeof value === 'object' && !Array.isArray(value), 'Неверный формат записи.');
    return value;
  }

  function field(value, label, min, max) {
    check(typeof value === 'string', 'Заполните поле «' + label + '».');
    const text = value.trim();
    check(text.length >= min && text.length <= max,
      'Поле «' + label + '» должно содержать от ' + min + ' до ' + max + ' символов.');
    return text;
  }

  function clientData(data) {
    const name = field(data.name, 'Организация', 2, 100);
    const contact = field(data.contact, 'Контактное лицо', 2, 80);
    const phone = field(data.phone, 'Телефон', 11, 32);
    const email = field(data.email, 'Электронная почта', 5, 120).toLowerCase();
    check(/^\+?[\d ()-]+$/.test(phone) && /^(?:\+?7|8)\d{10}$/.test(phone.replace(/[ ()-]/g, '')),
      'Введите телефон из 11 цифр, например +7 (000) 123-45-67.');
    check(/^[\p{L}\d_%+'-]+(?:\.[\p{L}\d_%+'-]+)*@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+$/u.test(email),
      'Проверьте адрес электронной почты, например mail@example.com.');
    return { name, contact, phone, email };
  }

  function serviceData(data) {
    return {
      name: field(data.name, 'Название услуги', 2, 80),
      description: field(data.description, 'Описание услуги', 5, 300)
    };
  }

  function requestData(data) {
    const subject = field(data.subject, 'Тема', 3, 120);
    const details = field(data.details, 'Описание', 5, 2000);
    const { clientId, serviceId, priority, assignee } = data;
    check(['normal', 'high', 'low'].includes(priority), 'Выберите приоритет заявки.');
    check(assignee === '' || engineers.includes(assignee), 'Выберите инженера из списка.');
    return { clientId, serviceId, subject, details, priority, assignee };
  }

  function date(value) {
    check(typeof value === 'string' && Number.isFinite(Date.parse(value))
      && new Date(value).toISOString() === value, 'Некорректная дата в истории заявки.');
    return value;
  }

  function unique(set, value, message) {
    check(!set.has(value), message);
    set.add(value);
  }

  // Общая проверка для загрузки, записи и импорта. Собираем только известные поля.
  function validate(db) {
    object(db);
    check(db.version === 1, 'Неподдерживаемая версия базы.');
    check(Number.isSafeInteger(db.revision) && db.revision > 0, 'Некорректная ревизия базы.');
    check(Array.isArray(db.clients) && Array.isArray(db.services) && Array.isArray(db.requests),
      'В базе должны быть коллекции клиентов, услуг и заявок.');
    const ids = new Set(), emails = new Set(), names = new Set(), numbers = new Set();
    function checkId(record) {
      const { id } = object(record);
      check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id), 'Неверный идентификатор записи.');
      unique(ids, id, 'Идентификаторы записей повторяются.');
    }

    const clients = db.clients.map(item => {
      checkId(item);
      const data = clientData(item);
      unique(emails, data.email, 'Клиент с такой электронной почтой уже зарегистрирован.');
      return { id: item.id, ...data };
    });
    const services = db.services.map(item => {
      checkId(item);
      const data = serviceData(item);
      unique(names, data.name.toLowerCase().replace(/\s+/g, ' '), 'Услуга с таким названием уже есть.');
      return { id: item.id, ...data };
    });
    const clientIds = new Set(clients.map(c => c.id));
    const serviceIds = new Set(services.map(s => s.id));
    let minNext = 1001;
    const requests = db.requests.map(item => {
      checkId(item);
      const { id, number, status } = item;
      const data = requestData(item);
      check(clientIds.has(data.clientId), 'Выберите существующего клиента.');
      check(serviceIds.has(data.serviceId), 'Выберите существующую услугу.');
      check(Number.isSafeInteger(number) && number >= 1001, 'Некорректный номер заявки.');
      unique(numbers, number, 'Номера заявок повторяются.');
      minNext = Math.max(minNext, number + 1);
      check(['new', 'work', 'done', 'cancelled'].includes(status), 'Неизвестный статус заявки.');
      check(!['work', 'done'].includes(status) || data.assignee, 'Назначьте инженера в карточке заявки.');

      const createdAt = date(item.createdAt), updatedAt = date(item.updatedAt);
      check(Array.isArray(item.history) && item.history.length, 'Отсутствует история заявки.');
      let previous = createdAt;
      const history = item.history.map(event => {
        const at = date(object(event).at);
        check(previous <= at, 'Нарушена хронология истории заявки.');
        previous = at;
        const actor = field(event.actor, 'Автор', 2, 80);
        const text = field(event.text, 'Запись истории', 1, 1200);
        return { at, actor, text };
      });
      check(history[0].at === createdAt && previous === updatedAt,
        'Даты заявки не соответствуют её истории.');
      return { id, number, ...data, status, createdAt, updatedAt, history };
    });
    // Счётчик не уменьшается при удалении последней заявки.
    const nextNumber = db.nextNumber === undefined ? minNext : db.nextNumber;
    check(Number.isSafeInteger(nextNumber) && nextNumber >= minNext, 'Неверный следующий номер заявки.');
    return { version: 1, revision: db.revision, nextNumber, clients, services, requests };
  }

  function parse(raw) {
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error('Файл должен содержать данные в формате JSON.'); }
    return validate(data);
  }

  function load() {
    try { return window.localStorage.getItem(key); }
    catch { check(false, 'Браузер запретил доступ к локальному хранилищу. Разрешите сохранение данных.', 'STORAGE'); }
  }

  function write(db, original) {
    const json = JSON.stringify(validate(db));
    check(load() === original, 'Данные изменились в другой вкладке. Обновите страницу.', 'REVISION');
    try { window.localStorage.setItem(key, json); }
    catch { check(false, 'Не удалось сохранить данные. Проверьте свободное место и настройки браузера.', 'STORAGE'); }
  }

  // Ошибка чтения не должна приводить к автоматическому сбросу данных.
  function stored(raw) {
    try { return parse(raw); }
    catch (error) { check(false, 'Локальная база повреждена. ' + error.message, 'CORRUPT'); }
  }

  function read() {
    const raw = load();
    if (raw !== null) return stored(raw);
    const db = validate(demo());
    write(db, null);
    return db;
  }

  // Ревизия принадлежит открытой форме. Изменяем отдельный снимок, а затем
  // проверяем всю базу, включая связи, до единственной операции записи.
  function change(revision, edit) {
    const raw = load();
    const db = raw === null ? null : stored(raw);
    check(db && db.revision === revision, 'Данные изменились. Обновите страницу и повторите действие.', 'REVISION');
    const result = edit(db);
    db.revision++;
    write(db, raw);
    return result;
  }

  function replace(db, revision) {
    const raw = load();
    let previous;
    try { previous = stored(raw); }
    catch (error) {
      if (revision !== null || error.code !== 'CORRUPT') throw error;
    }
    check(previous ? previous.revision === revision : revision === null,
      'Данные изменились. Обновите страницу перед заменой базы.', 'REVISION');
    db.revision = (previous ? previous.revision : db.revision) + 1;
    write(db, raw);
    return db;
  }

  function restore(role, jsonString, revision) {
    allow(role, 'admin');
    return replace(parse(jsonString), revision);
  }

  function reset(role, revision) {
    allow(role, 'admin');
    return replace(validate(demo()), revision);
  }

  function find(db, collection, id) {
    const record = db[collection].find(item => item.id === id);
    check(record, 'Запись не найдена. Обновите список.');
    return record;
  }

  function newId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  function log(request, actor, text) {
    request.updatedAt = new Date(Math.max(Date.now(), Date.parse(request.updatedAt))).toISOString();
    request.history.push({ at: request.updatedAt, actor, text });
  }

  function createRequest(db, fields, actor) {
    const createdAt = new Date().toISOString();
    const text = fields.assignee ? 'Заявка создана. Инженер — ' + fields.assignee : 'Заявка создана.';
    const request = {
      id: newId(), number: db.nextNumber++, ...fields, status: 'new',
      createdAt, updatedAt: createdAt, history: [{ at: createdAt, actor, text }]
    };
    db.requests.unshift(request);
    return request;
  }

  function save(role, collection, data, revision) {
    check(['clients', 'services', 'requests'].includes(collection), 'Неизвестная коллекция.');
    if (collection === 'services') allow(role, 'admin');
    else allow(role, 'admin', 'manager');
    object(data);
    return change(revision, db => {
      const record = data.id ? find(db, collection, data.id) : null;
      if (collection === 'requests') {
        const fields = requestData(data);
        if (!record) return createRequest(db, fields, actors[role]);
        check(['new', 'work'].includes(record.status), 'Закрытую заявку нельзя изменить.');
        const assigned = record.assignee !== fields.assignee;
        Object.assign(record, fields);
        const note = fields.assignee ? 'Назначен инженер — ' + fields.assignee : 'Назначение инженера снято.';
        log(record, actors[role], assigned ? note : 'Данные заявки изменены.');
        return record;
      }
      const fields = collection === 'clients' ? clientData(data) : serviceData(data);
      if (record) return Object.assign(record, fields);
      const item = { id: newId(), ...fields };
      db[collection].push(item);
      return item;
    });
  }

  function remove(role, collection, id, revision) {
    allow(role, 'admin');
    check(['clients', 'services', 'requests'].includes(collection), 'Неизвестная коллекция.');
    return change(revision, db => {
      const record = find(db, collection, id);
      if (collection !== 'requests') {
        const field = collection === 'clients' ? 'clientId' : 'serviceId';
        check(!db.requests.some(item => item[field] === id), 'Нельзя удалить запись, на которую ссылаются заявки.');
      }
      db[collection].splice(db[collection].indexOf(record), 1);
      return record;
    });
  }

  function move(role, id, status, comment, revision) {
    allow(role, 'admin', 'manager', 'engineer');
    if (status === 'cancelled') allow(role, 'admin', 'manager');
    if (status === 'new') allow(role, 'admin');
    return change(revision, db => {
      const request = find(db, 'requests', id);
      const action = operations[request.status + ':' + status];
      check(action, 'Такой переход между статусами недоступен.');
      if (status === 'work') check(request.assignee, 'Сначала назначьте инженера в карточке заявки.');
      const required = status === 'done' || status === 'cancelled';
      const label = status === 'done' ? 'Результат работы' : status === 'cancelled' ? 'Причина отмены' : 'Комментарий';
      const note = field(comment ?? '', label, required ? 3 : 0, 1000);
      request.status = status;
      log(request, actors[role], action + (note ? '. ' + note : '.'));
      return request;
    });
  }

  function submit(data, revision) {
    const fields = clientData(object(data));
    return change(revision, db => {
      let client = db.clients.find(item => item.email === fields.email);
      if (client) {
        const digits = phone => phone.replace(/\D/g, '').slice(-10);
        check(client.name === fields.name && client.contact === fields.contact
          && digits(client.phone) === digits(fields.phone),
          'Для этой почты указаны другие данные клиента. Проверьте организацию, имя и телефон.');
      } else {
        client = { id: newId(), ...fields };
        db.clients.push(client);
      }
      const request = requestData({ ...data, clientId: client.id, priority: 'normal', assignee: '' });
      return createRequest(db, request, 'Сайт');
    });
  }

  // Вымышленные данные. Даты считаются от момента первого запуска или сброса.
  function demo() {
    const services = [
      ['Автоматизация производства', 'Комплексная автоматизация производственных линий и технологических процессов'],
      ['Системы управления', 'Разработка и внедрение АСУ ТП на базе современных контроллеров'],
      ['Мониторинг и аналитика', 'Системы сбора данных и аналитические платформы для оптимизации процессов'],
      ['Модернизация', 'Обновление устаревших систем автоматизации без остановки производства'],
      ['Безопасность систем', 'Обеспечение кибербезопасности промышленных систем управления'],
      ['Обучение персонала', 'Подготовка специалистов для работы с системами автоматизации']
    ].map(([name, description], i) => ({ id: 's' + (i + 1), name, description }));
    const clients = [
      ['ООО «Вектор»', 'Алексей Ларин', 'vector'],
      ['АО «СтальПро»', 'Мария Крылова', 'steel'],
      ['ООО «ТехноПак»', 'Павел Власов', 'pack'],
      ['АО «Механика»', 'Елена Семёнова', 'mech'],
      ['ООО «Ротор»', 'Михаил Демин', 'rotor'],
      ['ООО «СеверПласт»', 'Ольга Борисова', 'plast'],
      ['АО «Исток»', 'Сергей Жуков', 'istok'],
      ['ООО «Ритм»', 'Вера Назарова', 'ritm']
    ].map(([name, contact, email], i) => ({
      id: 'c' + (i + 1), name, contact, phone: '+7 (000) 555-01-0' + (i + 1), email: email + '@example.com'
    }));

    // Возраст в часах, клиент, услуга, приоритет, статус, инженер (0 — свободно), тема, описание, итог.
    const samples = [
      [1, 3, 1, 'high', 'new', 0, 'Автоматизация линии фасовки', 'Подобрать датчики и контроллер для дозатора на линии № 2.'],
      [6, 2, 3, 'normal', 'work', 1, 'Мониторинг печей в SCADA', 'Вывести температуру и графики за смену для шести печей.'],
      [20, 1, 2, 'normal', 'new', 2, 'Управление насосной станцией', 'Разработать алгоритм чередования двух насосов с учётом наработки.'],
      [35, 4, 6, 'low', 'done', 3, 'Обучение операторов линии', 'Показать порядок работы с панелью и журналом сообщений.', 'Проведено занятие для двух смен. Памятки переданы мастеру.'],
      [48, 6, 4, 'high', 'work', 2, 'Замена контроллера экструдера', 'Проверить программу старого контроллера и подобрать новый модуль ввода.'],
      [65, 5, 5, 'normal', 'cancelled', 0, 'Разграничение прав доступа', 'Согласовать роли операторов и наладчиков на стенде.', 'Заказчик перенёс ввод стенда на следующий квартал.'],
      [82, 8, 3, 'low', 'new', 0, 'Отчёт по простоям', 'Выгружать длительность и причины простоев конвейера за неделю.'],
      [104, 7, 1, 'normal', 'work', 3, 'Дозирование сырья', 'Согласовать подключение весового терминала к контроллеру смесителя.'],
      [124, 3, 4, 'normal', 'done', 1, 'Обновление панели оператора', 'Перенести экраны линии упаковки на новую панель.', 'Экраны перенесены. Проверка с оператором пройдена.'],
      [163, 2, 2, 'high', 'done', 2, 'Настройка привода рольганга', 'Согласовать скорость двух участков транспортировки.', 'На пробной партии подтверждена синхронная работа приводов.'],
      [187, 6, 3, 'normal', 'work', 1, 'Учёт расхода энергии', 'Добавить сводную таблицу по трём счётчикам в цехе.'],
      [225, 1, 5, 'high', 'done', 3, 'Роли пользователей АРМ', 'Подготовить раздельные профили оператора и начальника смены.', 'Профили созданы, проверены разрешения обеих ролей.'],
      [263, 8, 6, 'low', 'cancelled', 0, 'Семинар для наладчиков', 'Провести вводное занятие по работе с частотными приводами.', 'Группа слушателей ещё не сформирована.'],
      [316, 7, 4, 'normal', 'done', 2, 'Модернизация шкафа управления', 'Заменить модули дискретного ввода на стенде.', 'Модули установлены. Все входы проверены по ведомости.'],
      [391, 4, 1, 'normal', 'done', 1, 'Автоматизация подачи деталей', 'Добавить контроль наличия заготовок в накопителе.', 'Датчик подключён. Сигнал проверен на десяти циклах.'],
      [462, 5, 2, 'low', 'work', 3, 'Диспетчеризация вентиляции', 'Подготовить общий экран состояний вентиляционных установок.'],
      [511, 2, 6, 'low', 'done', 2, 'Работа с архивом событий', 'Разобрать фильтры журнала и экспорт отчётов для мастеров.', 'Мастера самостоятельно сформировали отчёт за смену.'],
      [590, 1, 3, 'normal', 'done', 1, 'Контроль давления в коллекторе', 'Подключить датчик к архиву и настроить тренд.', 'Тренд добавлен. Показания сверены с местным индикатором.']
    ];
    const now = Date.now();
    const requests = samples.map(([hours, c, s, priority, status, e, subject, details, result], i) => {
      const number = 1000 + samples.length - i;
      const at = offset => new Date(now - (hours - offset) * 3600000).toISOString();
      const assignee = engineers[e - 1] || '';
      const actor = priority === 'normal' ? 'Сайт' : 'Менеджер';
      const history = [{ at: at(0), actor, text: 'Заявка создана.' }];
      if (e) history.push({ at: at(1), actor: 'Менеджер', text: 'Назначен инженер — ' + assignee });
      if (['work', 'done'].includes(status)) history.push({ at: at(3), actor: 'Инженер', text: 'В работе.' });
      if (status === 'done') history.push({ at: at(28), actor: 'Инженер', text: 'Выполнена. ' + result });
      if (status === 'cancelled') history.push({ at: at(7), actor: 'Менеджер', text: 'Отменена. ' + result });
      return {
        id: 'r' + number, number, clientId: 'c' + c, serviceId: 's' + s, subject, details, priority,
        status, assignee, createdAt: at(0), updatedAt: history[history.length - 1].at, history
      };
    });
    return { version: 1, revision: 1, nextNumber: 1001 + requests.length, clients, services, requests };
  }

  window.KSP = Object.freeze({ key, engineers, read, save, remove, move, submit, restore, reset });
})();
