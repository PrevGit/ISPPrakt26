// Публичная часть работает на той же странице и с тем же хранилищем, что и кабинет.
(() => {
  'use strict';
  const site = document.getElementById('landing');
  const get = selector => site.querySelector(selector);
  const menu = get('#nav');
  const burger = get('#burger');
  const cards = get('#services-grid');
  const dialog = get('#consult');
  const form = get('#consult-form');
  const serviceSelect = form.elements.serviceId;
  const submitButton = get('#consult-form [type="submit"]');
  const success = get('#consult-success');
  let revision;

  function setMenu(open) {
    menu.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
  }
  burger.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
  document.addEventListener('click', event => {
    if (!burger.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.classList.contains('open')) {
      setMenu(false);
      burger.focus();
    }
  });

  function showMessage(element, text) {
    element.textContent = text;
    element.hidden = !text;
  }

  function icon(id) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const use = document.createElementNS(ns, 'use');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', '#site-' + id);
    svg.append(use);
    return svg;
  }

  // Названия и описания редактируют в кабинете. Выводим их только как текст.
  function serviceCard(service) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'service-card';
    card.dataset.consult = service.id;
    const name = document.createElement('strong');
    const desc = document.createElement('span');
    const label = document.createElement('span');
    name.textContent = service.name;
    desc.textContent = service.description;
    label.className = 'card-link';
    label.textContent = 'Оставить заявку';
    label.append(icon('arrow'));
    const key = /^s[1-6]$/.test(service.id) ? service.id : 'generic';
    card.append(icon('card-' + key), name, desc, label);
    return card;
  }

  function refreshServices() {
    cards.replaceChildren();
    let message = '';
    try {
      const services = window.KSP.read().services;
      if (!services.length) message = 'Список услуг пуст. Добавьте услуги в кабинете администратора.';
      for (const service of services) cards.append(serviceCard(service));
    } catch (error) {
      message = 'Не удалось прочитать список услуг. ' + error.message + ' Откройте кабинет для проверки данных.';
    }
    showMessage(get('#services-error'), message);
    cards.hidden = Boolean(message);
  }

  function fillOptions(db, selectedId) {
    revision = db.revision;
    serviceSelect.replaceChildren(new Option('Выберите услугу', ''));
    for (const service of db.services) serviceSelect.add(new Option(service.name, service.id));
    if (db.services.some(item => item.id === selectedId)) serviceSelect.value = selectedId;
    submitButton.disabled = !db.services.length;
    return db.services.length ? '' : 'Список услуг пуст. Добавьте услуги в кабинете администратора.';
  }

  function openForm(selectedId) {
    form.reset();
    form.hidden = false;
    success.hidden = true;
    dialog.setAttribute('aria-labelledby', 'consult-title');
    let message;
    try {
      message = fillOptions(window.KSP.read(), selectedId);
    } catch (error) {
      serviceSelect.replaceChildren();
      submitButton.disabled = true;
      message = 'Форма недоступна. ' + error.message + ' Откройте кабинет для проверки данных.';
    }
    showMessage(get('#consult-error'), message);
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  site.addEventListener('click', event => {
    const target = event.target.closest('[data-consult]');
    if (target) openForm(target.dataset.consult);
    if (event.target.closest('[data-close], #open-request')) dialog.close();
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    try {
      const request = window.KSP.submit(data, revision);
      form.hidden = true;
      success.hidden = false;
      get('#success-title').textContent = 'Заявка №' + request.number + ' создана';
      get('#open-request').href = '#/requests/' + encodeURIComponent(request.id);
      dialog.setAttribute('aria-labelledby', 'success-title');
      get('#success-title').focus();
      dialog.scrollTop = 0;
    } catch (error) {
      let message = error.message;
      // После параллельной правки в кабинете пользователь повторно подтверждает выбранную услугу.
      try {
        const db = window.KSP.read();
        if (revision !== db.revision) {
          message = fillOptions(db, data.serviceId) || 'Данные изменились. Проверьте выбранную услугу и отправьте заявку ещё раз.';
        }
      } catch {
        message += ' Проверьте доступ к хранилищу в кабинете.';
      }
      showMessage(get('#consult-error'), message);
      get('#consult-error').scrollIntoView({block: 'nearest'});
    }
  });

  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/')) {
      setMenu(false);
      if (dialog.open) dialog.close();
    }
  });
  window.addEventListener('storage', event => {
    if (!site.hidden && (!event.key || event.key === window.KSP.key)) refreshServices();
  });
  window.addEventListener('ksp-landing', refreshServices);
  if (!location.hash.startsWith('#/')) refreshServices();
})();
