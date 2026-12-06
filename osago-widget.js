/* ═══════════ ОСЦПВ UPSELL — повний віджет (v2, через ukasko-proxy) ═══════════ */
(function () {
  'use strict';

  // Публічні налаштування. Логін і пароль Ukasko тут НЕ зберігаються —
  // вони в секретах Supabase Edge Function «ukasko-proxy».
  var CONFIG = {
    proxyUrl: 'https://rhduokjaawmorcyiuviy.supabase.co/functions/v1/ukasko-proxy',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJoZHVva2phYXdtb3JjeWl1dml5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA4NDE1NDgsImV4cCI6MjA5NjQxNzU0OH0.usjLWtdJW0OJt8dgUfCnkVljKN6kpG7vJ907Y_XWieg'
  };
  var PENDING_KEY = 'uw_osago_pending_v1';

  var root = document.getElementById('ukasko-widget-root');
  if (!root) return;

  // ─────────── довідники ───────────
  var CATEGORIES = [
    ['B1', 'Легковий, до 1600 см³'], ['B2', 'Легковий, 1601–2000 см³'],
    ['B3', 'Легковий, 2001–3000 см³'], ['B4', 'Легковий, понад 3000 см³'],
    ['B5', 'Електромобіль'], ['A1', 'Мотоцикл, до 300 см³'], ['A2', 'Мотоцикл, понад 300 см³'],
    ['C1', 'Вантажний, до 2 т'], ['C2', 'Вантажний, понад 2 т'],
    ['D1', 'Автобус, до 20 місць'], ['D2', 'Автобус, понад 20 місць'],
    ['E', 'Причіп до вантажного'], ['F', 'Причіп до легкового']
  ];
  var TEMP_PERIODS = [[15, '15 днів'], [21, '21 день'], [1, '1 місяць'], [2, '2 місяці'], [3, '3 місяці'], [4, '4 місяці'], [5, '5 місяців']];
  var PERIODS = { 1: [[12, '12 місяців'], [6, '6 місяців']], 2: TEMP_PERIODS, 3: TEMP_PERIODS };
  var DOC_TYPES = {
    DOCUMENT_ID_CARD: { id: 3, label: 'ID-картка', serialLabel: 'Запис № (УНЗР)', serialPh: '19900101-01234', issuedLabel: 'Орган, що видав (код)', issuedPh: '1234', hasExpiry: true },
    DOCUMENT_PASSPORT: { id: 1, label: 'Паспорт (книжечка)', serialLabel: 'Серія', serialPh: 'АА', issuedLabel: 'Ким виданий', issuedPh: 'Як у паспорті', hasExpiry: false },
    DOCUMENT_EXTERNAL_PASSPORT: { id: 2, label: 'Закордонний паспорт', serialLabel: 'Серія', serialPh: 'FA', issuedLabel: 'Орган, що видав', issuedPh: '1234', hasExpiry: true },
    DOCUMENT_DRIVERS_LICENSE: { id: 4, label: 'Водійське посвідчення', serialLabel: 'Серія', serialPh: 'ВХХ', issuedLabel: 'Ким видане', issuedPh: 'ТСЦ 1234', hasExpiry: true }
  };

  // ─────────── стан ───────────
  var state = {
    f1: { plate: '', cat: 'B1', year: '', bday: '', reg: 1, period: 12 },
    f3: null, car: {}, city: null, addrCity: null, calc: null, offers: [], offer: null,
    orderId: null, leadId: null, otpSent: false, invoice: null, contractId: null,
    draftId: null, draftOfferId: null, ukaskoId: null // чернетка, яку можна повторно заявити
  };

  // ─────────── утиліти ───────────
  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? esc(u) : '#'; }
  function safeQr(u) { return /^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(String(u || '')) ? u : ''; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function parseDate(s) {
    var m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(s || '').trim());
    if (!m) return null;
    var d = +m[1], mo = +m[2], y = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCDate() !== d || dt.getUTCMonth() !== mo - 1) return null;
    return dt;
  }
  function fmtDate(dt) { return pad(dt.getUTCDate()) + '.' + pad(dt.getUTCMonth() + 1) + '.' + dt.getUTCFullYear(); }
  function ts(dt) { return Math.floor(dt.getTime() / 1000); } // Ukasko чекає timestamp опівночі UTC
  function tomorrowUTC() { var n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate() + 1)); }
  function finishDate(start, periodId) {
    var d = new Date(start.getTime());
    if (periodId === 15 || periodId === 21) {
      d.setUTCDate(d.getUTCDate() + periodId - 1);
    } else {
      d.setUTCMonth(d.getUTCMonth() + periodId);
      d.setUTCDate(d.getUTCDate() - 1); // як у документації: 28.02.2025 → 27.02.2026
    }
    return d;
  }
  function age(bd) {
    var n = new Date(), a = n.getFullYear() - bd.getUTCFullYear(), m = n.getMonth() - bd.getUTCMonth();
    if (m < 0 || (m === 0 && n.getDate() < bd.getUTCDate())) a--;
    return a;
  }
  function normPhone(raw) {
    var d = String(raw || '').replace(/\D/g, '');
    if (d.indexOf('380') === 0) d = d.slice(2);
    else if (d.indexOf('80') === 0 && d.length === 11) d = d.slice(1);
    if (d.length === 9) d = '0' + d;
    if (!/^0\d{9}$/.test(d)) return null;
    return '+38 (' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6, 8) + '-' + d.slice(8, 10);
  }
  function fmtPrice(p) { var n = Number(p); return isFinite(n) ? n.toLocaleString('uk-UA') : esc(p); }
  function plural(n, one, few, many) {
    var a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
    return many;
  }
  function generateUlid() {
    var ENC = '0123456789abcdefghjkmnpqrstvwxyz', t = Date.now(), out = '', i;
    for (i = 0; i < 10; i++) { out = ENC[t % 32] + out; t = Math.floor(t / 32); }
    var rnd = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(rnd);
    for (i = 0; i < 16; i++) out += ENC[rnd[i] % 32];
    return out;
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function todayKey() { var n = new Date(); return n.getFullYear() + '-' + (n.getMonth() + 1) + '-' + n.getDate(); }

  // ─────────── незавершене оформлення (переживає перезавантаження сторінки) ───────────
  function savePending() {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({
        orderId: state.orderId, leadId: state.leadId, invoice: state.invoice,
        contractId: state.contractId, day: todayKey()
      }));
    } catch (e) { /* storage недоступний — не критично */ }
  }
  function loadPending() {
    try {
      var p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      if (!p || !p.orderId) return null;
      if (p.day !== todayKey()) { clearPending(); return null; } // неоплачена заявка не живе довше доби
      return p;
    } catch (e) { return null; }
  }
  function clearPending() { try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* ignore */ } }

  // ─────────── API через проксі ───────────
  function api(action, payload) {
    return fetch(CONFIG.proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CONFIG.anonKey, Authorization: 'Bearer ' + CONFIG.anonKey },
      body: JSON.stringify({ action: action, payload: payload || {} })
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (json) {
        if (!json || json.ok !== true) throw new Error((json && json.error) || ('помилка сервера ' + res.status));
        return json.data;
      });
    }, function () {
      throw new Error('немає звʼязку з сервером. Перевірте інтернет і спробуйте ще раз');
    });
  }

  // ─────────── рендер ───────────
  function progress(step) {
    var h = '<div class="uw-progress">';
    for (var i = 1; i <= 5; i++) h += '<i class="' + (i <= step ? 'done' : '') + '"></i>';
    return h + '</div>';
  }
  function render(html, scroll) {
    root.innerHTML = '<div class="uw-card">' + html + '</div>';
    if (scroll && root.getBoundingClientRect().top < 0) root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function renderLoading(text) { render('<div class="uw-loading"><div class="uw-spinner"></div>' + esc(text) + '</div>'); }
  function errBox(msg) { return '<div class="uw-error' + (msg ? ' show' : '') + '">' + esc(msg || '') + '</div>'; }

  function attachCitySearch(input, box, onPick) {
    var timer;
    input.addEventListener('input', function () {
      onPick(null);
      var q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 2) { box.style.display = 'none'; return; }
      timer = setTimeout(function () {
        api('cities', { q: q }).then(function (list) {
          if (!list || !list.length) {
            box.innerHTML = '<div class="uw-opt uw-muted">Нічого не знайдено</div>';
          } else {
            box.innerHTML = list.map(function (c, i) {
              return '<div class="uw-opt" data-i="' + i + '">' + esc(c.name_full_name_ua || c.name_ua) + '</div>';
            }).join('');
            Array.prototype.forEach.call(box.querySelectorAll('.uw-opt[data-i]'), function (el) {
              el.onclick = function () {
                var c = list[+el.getAttribute('data-i')];
                input.value = c.name_full_name_ua || c.name_ua;
                box.style.display = 'none';
                onPick(c);
              };
            });
          }
          box.style.display = 'block';
        }).catch(function () {
          box.innerHTML = '<div class="uw-opt uw-muted">Не вдалося завантажити міста</div>';
          box.style.display = 'block';
        });
      }, 300);
    });
  }

  // ═════════ КРОК 1 — розрахунок ═════════
  function renderStep1(errMsg) {
    var f = state.f1;
    render(
      progress(1) +
      '<p class="uw-step-title">Розрахунок ОСЦПВ</p>' +
      '<p class="uw-step-sub">Введіть держномер — підтягнемо дані авто автоматично. Або заповніть вручну.</p>' +
      errBox(errMsg) +
      '<div class="uw-field"><label>Державний номер</label>' +
        '<div class="uw-inline"><input id="uw-plate" type="text" placeholder="АА1234ВВ" autocomplete="off" value="' + esc(f.plate) + '">' +
        '<button class="uw-btn uw-btn-inline" id="uw-lookup" type="button">Знайти</button></div>' +
        '<div class="uw-hint" id="uw-lookup-note"></div></div>' +
      '<div class="uw-field"><label>Тип транспорту</label><select id="uw-cat">' +
        CATEGORIES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === f.cat ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="uw-row">' +
        '<div class="uw-field"><label>Рік випуску</label><input id="uw-year" type="number" inputmode="numeric" placeholder="2015" value="' + esc(f.year) + '"></div>' +
        '<div class="uw-field"><label>Дата народження водія</label><input id="uw-bday" type="text" inputmode="numeric" placeholder="дд.мм.рррр" value="' + esc(f.bday) + '"></div>' +
      '</div>' +
      '<div class="uw-hint" style="margin:-8px 0 14px">Якщо водіїв кілька — вкажіть наймолодшого.</div>' +
      '<div class="uw-field"><label>Місто реєстрації авто</label>' +
        '<input id="uw-city" type="text" placeholder="Почніть вводити назву" autocomplete="off" value="' + esc(state.city ? (state.city.name_full_name_ua || state.city.name_ua) : '') + '">' +
        '<div class="uw-dropdown" id="uw-city-box"></div></div>' +
      '<div class="uw-row">' +
        '<div class="uw-field"><label>Реєстрація</label><select id="uw-reg">' +
          '<option value="1">Постійна</option><option value="2">Тимчасова</option><option value="3">Тимчасовий вʼїзд</option>' +
        '</select></div>' +
        '<div class="uw-field"><label>Строк</label><select id="uw-period"></select></div>' +
      '</div>' +
      '<p class="uw-hint" style="margin:-6px 0 16px">Поліс діятиме з ' + fmtDate(tomorrowUTC()) + '.</p>' +
      '<button class="uw-btn" id="uw-calc" type="button">Розрахувати вартість</button>',
      !!errMsg
    );

    var reg = $('uw-reg'), per = $('uw-period');
    function fillPeriods(keep) {
      var list = PERIODS[reg.value] || PERIODS[1];
      per.innerHTML = list.map(function (p) { return '<option value="' + p[0] + '">' + p[1] + '</option>'; }).join('');
      if (keep && list.some(function (p) { return String(p[0]) === String(keep); })) per.value = String(keep);
    }
    reg.value = String(f.reg);
    fillPeriods(f.period);
    reg.onchange = function () { fillPeriods(); };

    attachCitySearch($('uw-city'), $('uw-city-box'), function (c) { state.city = c; });
    $('uw-lookup').onclick = lookupCar;
    $('uw-calc').onclick = calculate;
  }

  function lookupCar() {
    var btn = $('uw-lookup'), note = $('uw-lookup-note');
    var n = $('uw-plate').value.replace(/\s+/g, '').toUpperCase();
    if (n.length < 4) { note.className = 'uw-hint uw-bad'; note.textContent = 'Введіть держномер, наприклад АА1234ВВ.'; return; }
    btn.disabled = true; btn.textContent = '…';
    api('carLookup', { number: n }).then(function (d) {
      if (!d || typeof d !== 'object') throw new Error('empty');
      state.car = { number: d.number || n, brand: d.mark || '', model: d.model || '', vin: d.vin || '', params: d.additionalParameters || {} };
      if (d.year) $('uw-year').value = d.year;
      var cat = d.autoCategory || d.type;
      if (cat && CATEGORIES.some(function (c) { return c[0] === cat; })) $('uw-cat').value = cat;
      if (d.city && d.city.id) {
        state.city = { id: d.city.id, zone: d.city.zone, name_ua: d.city.name_ua, name_full_name_ua: d.city.name_full_name_ua };
        $('uw-city').value = d.city.name_full_name_ua || d.city.name_ua || '';
      }
      note.className = 'uw-hint uw-ok';
      note.textContent = 'Знайдено: ' + [d.mark, d.model, d.year].filter(Boolean).join(' ');
    }).catch(function () {
      state.car = { number: n };
      note.className = 'uw-hint uw-bad';
      note.textContent = 'Авто не знайдено в базі — заповніть поля вручну.';
    }).then(function () { btn.disabled = false; btn.textContent = 'Знайти'; });
  }

  function calculate() {
    var f = state.f1 = {
      plate: $('uw-plate').value.trim(), cat: $('uw-cat').value, year: $('uw-year').value.trim(),
      bday: $('uw-bday').value.trim(), reg: +$('uw-reg').value, period: +$('uw-period').value
    };
    var cityText = $('uw-city').value.trim();
    var year = parseInt(f.year, 10), nowY = new Date().getFullYear();
    if (!(year >= 1950 && year <= nowY + 1)) return renderStep1('Вкажіть рік випуску авто.');
    var bd = parseDate(f.bday);
    if (!bd) return renderStep1('Вкажіть дату народження водія у форматі дд.мм.рррр.');
    if (age(bd) < 18) return renderStep1('Водію має бути щонайменше 18 років.');
    if (!state.city) return renderStep1(cityText ? 'Оберіть місто зі списку підказок під полем.' : 'Вкажіть місто реєстрації авто.');

    var start = tomorrowUTC();
    state.calc = { autoCategoryType: f.cat, year: year, birthday: fmtDate(bd), registrationType: f.reg, period_id: f.period, start: start };
    if (f.plate) state.car.number = f.plate.replace(/\s+/g, '').toUpperCase();

    renderLoading('Рахуємо пропозиції страхових компаній…');
    api('offers', {
      autoCategoryType: f.cat, isTaxi: 0, isEuroCar: 0, customerType: 1,
      registrationPlaceId: state.city.id, zone: state.city.zone,
      startDate: fmtDate(start), customerPrivilege: 1, registrationType: f.reg,
      period_id: f.period, carYear: year, carBirthdayAt: fmtDate(bd)
    }).then(function (offers) {
      state.offers = (Array.isArray(offers) ? offers : [])
        .filter(function (o) { return o && o.offerId && o.companyId; })
        .sort(function (a, b) { return Number(a.price) - Number(b.price); });
      renderStep2();
    }).catch(function (e) { renderStep1('Не вдалося розрахувати: ' + e.message); });
  }

  // ═════════ КРОК 2 — вибір пропозиції ═════════
  function renderStep2() {
    if (!state.offers.length) {
      render(
        progress(2) +
        '<p class="uw-step-title">Пропозицій не знайдено</p>' +
        '<p class="uw-step-sub">Для цих параметрів страхові компанії не повернули жодної пропозиції. Перевірте тип транспорту й місто реєстрації або зателефонуйте нам — підберемо поліс вручну.</p>' +
        '<button class="uw-btn" id="uw-back" type="button">← Змінити параметри</button>', true);
      $('uw-back').onclick = function () { renderStep1(); };
      return;
    }
    var n = state.offers.length;
    render(
      progress(2) +
      '<button class="uw-back" id="uw-back" type="button">← Назад</button>' +
      '<p class="uw-step-title">Оберіть страхову компанію</p>' +
      '<p class="uw-step-sub">' + n + ' ' + plural(n, 'пропозиція', 'пропозиції', 'пропозицій') + ' · поліс з ' + fmtDate(state.calc.start) + '</p>' +
      state.offers.map(function (o, i) {
        return '<div class="uw-offer" data-i="' + i + '"><div class="uw-offer-top">' +
          '<span class="uw-offer-company">' + esc(o.companyNamePublic || o.companyName || 'Страхова компанія') + '</span>' +
          '<span class="uw-offer-price">' + fmtPrice(o.price) + ' <small>грн</small></span></div></div>';
      }).join('') +
      '<button class="uw-btn" id="uw-next" type="button" style="margin-top:8px" disabled>Продовжити</button>', true);

    var sel = null;
    $('uw-back').onclick = function () { renderStep1(); };
    Array.prototype.forEach.call(root.querySelectorAll('.uw-offer'), function (el) {
      el.onclick = function () {
        Array.prototype.forEach.call(root.querySelectorAll('.uw-offer'), function (x) { x.classList.remove('selected'); });
        el.classList.add('selected');
        sel = +el.getAttribute('data-i');
        $('uw-next').disabled = false;
      };
    });
    $('uw-next').onclick = function () {
      if (!state.offer || state.offer.offerId !== state.offers[sel].offerId) { state.draftId = null; state.draftOfferId = null; }
      state.offer = state.offers[sel];
      if (!state.addrCity) state.addrCity = state.city;
      renderStep3();
    };
  }

  // ═════════ КРОК 3 — дані для поліса ═════════
  function docOptions(o) {
    var avail = Array.isArray(o.available_documents) ? o.available_documents : [];
    var list = Object.keys(DOC_TYPES).filter(function (k) { return avail.indexOf(k) !== -1; });
    return list.length ? list : ['DOCUMENT_ID_CARD', 'DOCUMENT_PASSPORT'];
  }

  function renderStep3(errMsg) {
    var o = state.offer, f = state.f3 || {}, car = state.car || {}, p = car.params || {};
    var cat = state.calc.autoCategoryType, isEv = cat === 'B5', isTrailer = cat === 'E' || cat === 'F';
    var docs = docOptions(o);
    var docType = (f.docType && docs.indexOf(f.docType) !== -1) ? f.docType : (docs.indexOf('DOCUMENT_ID_CARD') !== -1 ? 'DOCUMENT_ID_CARD' : docs[0]);
    function v(key, fallback) { return esc(f[key] != null ? f[key] : (fallback != null ? fallback : '')); }
    function input(id, label, key, fallback, attrs) {
      return '<div class="uw-field"><label>' + label + '</label><input id="' + id + '" type="text" value="' + v(key, fallback) + '"' + (attrs || '') + '></div>';
    }
    var NUM = ' inputmode="numeric"', DATE = ' inputmode="numeric" placeholder="дд.мм.рррр"';

    render(
      progress(3) +
      '<button class="uw-back" id="uw-back" type="button">← Назад</button>' +
      '<p class="uw-step-title">Дані для поліса</p>' +
      '<p class="uw-step-sub">' + esc(o.companyNamePublic || o.companyName) + ' · ' + fmtPrice(o.price) + ' грн</p>' +
      errBox(errMsg) +

      '<p class="uw-section">Страхувальник</p>' +
      '<div class="uw-row">' + input('f-surname', 'Прізвище', 'surname', '', ' autocomplete="family-name"') + input('f-name', 'Імʼя', 'name', '', ' autocomplete="given-name"') + '</div>' +
      '<div class="uw-row">' + input('f-patronymic', 'По батькові', 'patronymic', '') + input('f-bday', 'Дата народження', 'bday', state.calc.birthday, DATE) + '</div>' +
      '<div class="uw-row">' + input('f-phone', 'Телефон', 'phone', '', ' type="tel" placeholder="+380…" autocomplete="tel"') + input('f-email', 'Email', 'email', '', ' autocomplete="email"') + '</div>' +
      '<div class="uw-hint" style="margin:-8px 0 14px">На email прийде код підтвердження і договір.</div>' +
      input('f-inn', 'ІПН (РНОКПП)', 'inn', '', NUM + ' maxlength="10"') +

      '<p class="uw-section">Документ</p>' +
      '<div class="uw-field"><label>Тип документа</label><select id="f-doctype">' +
        docs.map(function (k) { return '<option value="' + k + '"' + (k === docType ? ' selected' : '') + '>' + DOC_TYPES[k].label + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="uw-row">' +
        '<div class="uw-field"><label id="f-serial-label">Серія</label><input id="f-serial" type="text" value="' + v('serial') + '"></div>' +
        input('f-docnum', 'Номер документа', 'docNumber', '') +
      '</div>' +
      '<div class="uw-field"><label id="f-issued-label">Ким виданий</label><input id="f-issued" type="text" value="' + v('issuedBy') + '"></div>' +
      '<div class="uw-row">' + input('f-issuedate', 'Дата видачі', 'issueDate', '', DATE) +
        '<div class="uw-field" id="f-expiry-wrap"><label>Дійсний до</label><input id="f-expiry" type="text" value="' + v('expiry') + '"' + DATE + '></div>' +
      '</div>' +

      '<p class="uw-section">Адреса реєстрації страхувальника</p>' +
      '<div class="uw-field"><label>Населений пункт</label>' +
        '<input id="f-acity" type="text" autocomplete="off" value="' + esc(state.addrCity ? (state.addrCity.name_full_name_ua || state.addrCity.name_ua) : '') + '">' +
        '<div class="uw-dropdown" id="f-acity-box"></div></div>' +
      input('f-street', 'Вулиця', 'street', '') +
      '<div class="uw-row">' + input('f-house', 'Будинок', 'house', '') + input('f-flat', 'Квартира', 'flat', '') + '</div>' +

      '<p class="uw-section">Транспортний засіб</p>' +
      '<div class="uw-row">' + input('f-brand', 'Марка', 'brand', car.brand) + input('f-model', 'Модель', 'model', car.model) + '</div>' +
      '<div class="uw-row">' + input('f-vin', 'VIN', 'vin', car.vin, ' maxlength="20"') + input('f-number', 'Держномер', 'number', car.number) + '</div>' +
      (isEv ? input('f-kvt', 'Потужність, кВт', 'kvt', p.kvt, NUM) : (isTrailer ? '' : input('f-capacity', 'Обʼєм двигуна, см³', 'capacity', p.capacity, NUM))) +
      '<div class="uw-row">' + (isTrailer ? '' : input('f-seats', 'Кількість місць', 'seats', p.numberOfSeats, NUM)) + input('f-odometr', 'Пробіг, км', 'odometr', '', NUM) + '</div>' +
      '<div class="uw-row">' + input('f-ownweight', 'Маса без навантаження, кг', 'ownWeight', p.ownWeight, NUM) + input('f-totalweight', 'Повна маса, кг', 'totalWeight', p.totalWeight, NUM) + '</div>' +
      '<div class="uw-hint" style="margin:-8px 0 16px">Дані є у свідоцтві про реєстрацію: обʼєм — P.1, повна маса — F.1, маса без навантаження — G, місця — S.1.</div>' +

      '<label class="uw-check"><input type="checkbox" id="f-agree"' + (f.agree ? ' checked' : '') + '> Погоджуюсь на обробку персональних даних для оформлення поліса</label>' +
      '<button class="uw-btn" id="uw-submit" type="button">Оформити заявку</button>',
      true
    );

    function updateDocLabels() {
      var t = DOC_TYPES[$('f-doctype').value];
      $('f-serial-label').textContent = t.serialLabel;
      $('f-serial').placeholder = t.serialPh;
      $('f-issued-label').textContent = t.issuedLabel;
      $('f-issued').placeholder = t.issuedPh;
      $('f-expiry-wrap').style.display = t.hasExpiry ? '' : 'none';
    }
    $('f-doctype').onchange = updateDocLabels;
    updateDocLabels();
    attachCitySearch($('f-acity'), $('f-acity-box'), function (c) { state.addrCity = c; });
    $('uw-back').onclick = function () { state.f3 = collectStep3(); renderStep2(); };
    $('uw-submit').onclick = submitStep3;
  }

  function collectStep3() {
    function g(id) { var el = $(id); return el ? el.value.trim() : ''; }
    return {
      surname: g('f-surname'), name: g('f-name'), patronymic: g('f-patronymic'), bday: g('f-bday'),
      phone: g('f-phone'), email: g('f-email'), inn: g('f-inn'),
      docType: g('f-doctype'), serial: g('f-serial'), docNumber: g('f-docnum'), issuedBy: g('f-issued'),
      issueDate: g('f-issuedate'), expiry: g('f-expiry'),
      street: g('f-street'), house: g('f-house'), flat: g('f-flat'),
      brand: g('f-brand'), model: g('f-model'), vin: g('f-vin').toUpperCase(),
      number: g('f-number').replace(/\s+/g, '').toUpperCase(),
      kvt: g('f-kvt'), capacity: g('f-capacity'), seats: g('f-seats'), odometr: g('f-odometr'),
      ownWeight: g('f-ownweight'), totalWeight: g('f-totalweight'),
      agree: !!($('f-agree') && $('f-agree').checked)
    };
  }

  function submitStep3() {
    var f = state.f3 = collectStep3();
    function num(s) { return /^\d+$/.test(s) ? parseInt(s, 10) : NaN; }
    var cat = state.calc.autoCategoryType, isEv = cat === 'B5', isTrailer = cat === 'E' || cat === 'F';

    if (!f.surname || !f.name) return renderStep3('Вкажіть прізвище та імʼя.');
    var bd = parseDate(f.bday);
    if (!bd || age(bd) < 18) return renderStep3('Вкажіть дату народження страхувальника (дд.мм.рррр, 18+).');
    var phone = normPhone(f.phone);
    if (!phone) return renderStep3('Вкажіть телефон у форматі +380XXXXXXXXX.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return renderStep3('Вкажіть коректний email — на нього прийде код підтвердження.');
    if (!/^\d{10}$/.test(f.inn)) return renderStep3('ІПН має містити 10 цифр.');
    var doc = DOC_TYPES[f.docType];
    if (!doc) return renderStep3('Оберіть тип документа.');
    if (!f.serial || !f.docNumber || !f.issuedBy) return renderStep3('Заповніть дані документа.');
    var issued = parseDate(f.issueDate);
    if (!issued) return renderStep3('Вкажіть дату видачі документа (дд.мм.рррр).');
    var expiry = null;
    if (doc.hasExpiry && f.expiry) {
      expiry = parseDate(f.expiry);
      if (!expiry) return renderStep3('Перевірте дату «Дійсний до» (дд.мм.рррр).');
    }
    if (!state.addrCity) return renderStep3('Оберіть населений пункт адреси зі списку підказок.');
    if (!f.street || !f.house) return renderStep3('Вкажіть вулицю та номер будинку.');
    if (!f.brand || !f.model) return renderStep3('Вкажіть марку та модель авто.');
    if (f.vin.length < 5) return renderStep3('Вкажіть VIN-код авто.');
    if (f.number.length < 4) return renderStep3('Вкажіть держномер авто.');
    if (isEv && !(num(f.kvt) > 0)) return renderStep3('Вкажіть потужність електродвигуна, кВт.');
    if (!isEv && !isTrailer && !(num(f.capacity) > 0)) return renderStep3('Вкажіть обʼєм двигуна, см³.');
    if (!isTrailer && !(num(f.seats) > 0)) return renderStep3('Вкажіть кількість місць.');
    if (!(num(f.odometr) >= 0)) return renderStep3('Вкажіть пробіг авто, км.');
    if (!(num(f.ownWeight) > 0) || !(num(f.totalWeight) > 0)) return renderStep3('Вкажіть масу авто з техпаспорта.');
    if (!f.agree) return renderStep3('Потрібна згода на обробку персональних даних.');

    var c = state.calc, o = state.offer, city = state.city, ac = state.addrCity;
    var params = { ownWeight: num(f.ownWeight), totalWeight: num(f.totalWeight) };
    if (isEv) params.kvt = num(f.kvt); else if (!isTrailer) params.capacity = num(f.capacity);
    if (!isTrailer) params.numberOfSeats = num(f.seats);

    var order = {
      productType: 'osago', franchise: 0, isTaxi: 0, isEuroCar: 0, withoutOtk: 1,
      companyId: o.companyId, offerId: o.offerId, price: Number(o.price).toFixed(2),
      autoCategoryType: cat, registrationPlaceId: city.id, zone: city.zone,
      cityName: city.name_full_name_ua || city.name_ua,
      customerPrivilege: 1, registrationType: c.registrationType, period_id: c.period_id,
      startDate: ts(c.start), finishAt: ts(finishDate(c.start, c.period_id)),
      ukasko_id: null, // підставляється нижче: один ID і для чернетки, і для заяви
      car: {
        brand: f.brand, model: f.model, vin: f.vin, number: f.number, year: c.year, withoutVin: 0,
        birthdayAt: c.birthday, odometr: String(num(f.odometr)), kilometers: String(num(f.odometr)),
        additional_parameters: params
      },
      customer: {
        customerType: 1, surname: f.surname, name: f.name, patronymic: f.patronymic,
        identificationCode: f.inn, withoutIdentificationCode: false, erdpyCode: null,
        dateBirth: ts(bd), phone: phone, email: f.email,
        documentation: {
          type: doc.id, serial: f.serial, number: f.docNumber, issuedBy: f.issuedBy,
          dateOfIssue: ts(issued), endDateOfIssue: expiry ? ts(expiry) : null
        },
        address: {
          cityId: ac.id, cityName: ac.name_ua || '', full: ac.name_full_name_ua || ac.name_ua || '',
          street: f.street, house: f.house, number: f.flat
        }
      }
    };

    // Якщо чернетку для цієї пропозиції вже створено (а заява впала) — не створюємо нову
    var reuse = state.draftId && state.draftOfferId === o.offerId;
    if (!reuse) state.ukaskoId = generateUlid();
    order.ukasko_id = state.ukaskoId;

    renderLoading('Створюємо заявку на поліс… Страхова може відповідати до хвилини.');
    var draftStep = reuse
      ? Promise.resolve({ id: state.draftId })
      : api('draft', { order: order }).then(function (draft) {
          if (!draft || !draft.id) throw new Error('страхова не створила чернетку поліса');
          state.draftId = draft.id; state.draftOfferId = o.offerId;
          return draft;
        });
    draftStep.then(function (draft) {
      return api('declare', { order: order, orderId: draft.id, companyName: o.companyNamePublic || o.companyName })
        .then(function (d) { return { draft: draft, d: d || {} }; });
    }).then(function (r) {
      state.draftId = null; state.draftOfferId = null;
      state.orderId = r.d.id || r.draft.id;
      state.leadId = r.d.leadId || null;
      state.otpSent = false; state.invoice = null; state.contractId = null;
      if (r.d.warningCancelMessage) renderWarning(r.d.warningCancelMessage); else renderStep4();
    }).catch(function (e) { renderStep3('Не вдалося оформити заявку: ' + e.message); });
  }

  function renderWarning(msg) {
    render(
      '<p class="uw-step-title">Зверніть увагу</p>' +
      '<div class="uw-warning">' + esc(msg) + '</div>' +
      '<p class="uw-step-sub">Якщо продовжити, вказаний чинний договір буде припинено.</p>' +
      '<button class="uw-btn" id="w-yes" type="button">Продовжити оформлення</button>' +
      '<button class="uw-btn-ghost" id="w-no" type="button">Повернутися до даних</button>', true);
    $('w-yes').onclick = function () { renderStep4(); };
    $('w-no').onclick = function () { renderStep3(); };
  }

  // ═════════ КРОК 4 — OTP ═════════
  function renderStep4(errMsg, infoMsg) {
    var email = state.f3 && state.f3.email;
    render(
      progress(4) +
      '<p class="uw-step-title">Підтвердження заявки</p>' +
      '<p class="uw-step-sub">Ми надіслали одноразовий код на ' + esc(email || 'ваш email') + '. Код замінює ваш підпис на договорі. У тому ж листі — проєкт договору в PDF.</p>' +
      errBox(errMsg) +
      (infoMsg ? '<div class="uw-info">' + esc(infoMsg) + '</div>' : '') +
      '<div class="uw-field"><label>Код підтвердження</label><input id="f-otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></div>' +
      '<button class="uw-btn" id="otp-ok" type="button">Підтвердити</button>' +
      '<button class="uw-btn-ghost" id="otp-sms" type="button">Надіслати код SMS / Viber</button>' +
      '<button class="uw-btn-ghost" id="otp-mail" type="button">Надіслати код на email ще раз</button>', true);

    $('otp-ok').onclick = function () {
      var otp = $('f-otp').value.trim();
      if (!otp) return renderStep4('Введіть код з повідомлення.');
      renderLoading('Перевіряємо код…');
      api('checkOtp', { orderId: state.orderId, otp: otp })
        .then(function () { renderStep5(); })
        .catch(function (e) { renderStep4(e.message); });
    };
    function resend(type) {
      renderLoading('Надсилаємо код…');
      api('sendOtp', { orderId: state.orderId, type: type })
        .then(function () { renderStep4(null, type === 2 ? 'Код надіслано SMS / Viber.' : 'Код надіслано на email ще раз.'); })
        .catch(function (e) { renderStep4('Не вдалося надіслати код: ' + e.message); });
    }
    $('otp-sms').onclick = function () { resend(2); };
    $('otp-mail').onclick = function () { resend(1); };

    if (!state.otpSent) {
      state.otpSent = true;
      api('sendOtp', { orderId: state.orderId, type: 1 })
        .catch(function (e) { renderStep4('Не вдалося надіслати код: ' + e.message); });
    }
  }

  // ═════════ КРОК 5 — оплата ═════════
  function renderStep5(infoMsg) {
    if (!state.invoice) {
      renderLoading('Формуємо рахунок на оплату…');
      api('invoice', { orderId: state.orderId, resultUrl: location.href.split('#')[0] }).then(function (inv) {
        if (!inv || !inv.invoiceLink) throw new Error('страхова не повернула посилання на оплату');
        state.invoice = inv;
        savePending();
        renderStep5(infoMsg);
      }).catch(function (e) {
        render(progress(5) + '<p class="uw-step-title">Не вдалося сформувати рахунок</p>' + errBox(e.message) +
          '<button class="uw-btn" id="inv-retry" type="button">Спробувати ще раз</button>', true);
        $('inv-retry').onclick = function () { renderStep5(); };
      });
      return;
    }
    var inv = state.invoice, qr = safeQr(inv.qrCode);
    render(
      progress(5) +
      '<p class="uw-step-title">Оплата поліса</p>' +
      '<p class="uw-step-sub">Оплатіть карткою через LiqPay. Після оплати поверніться на цю сторінку й натисніть «Я оплатив». Неоплачена заявка діє до кінця сьогоднішнього дня.</p>' +
      (infoMsg ? '<div class="uw-info">' + esc(infoMsg) + '</div>' : '') +
      (qr ? '<div class="uw-qr"><img src="' + qr + '" alt="QR-код для оплати"></div>' : '') +
      '<a class="uw-btn uw-btn-link" href="' + safeUrl(inv.invoiceLink) + '" target="_blank" rel="noopener">Перейти до оплати</a>' +
      '<button class="uw-btn-ghost" id="pay-check" type="button">Я оплатив — перевірити</button>' +
      '<button class="uw-back" id="pay-restart" type="button" style="margin-top:14px">Почати оформлення заново</button>', true);

    $('pay-check').onclick = function () {
      renderLoading('Перевіряємо оплату…');
      var attempt = 0;
      (function poll() {
        api('checkInvoice', { orderId: state.orderId }).then(function (r) {
          if (r && r.paid) { renderStep6(); return; }
          throw new Error('not paid');
        }).catch(function () {
          attempt++;
          if (attempt < 5) { sleep(3000).then(poll); return; } // Ukasko: мінімум 2 перевірки
          renderStep5('Оплату ще не зафіксовано. Якщо ви вже оплатили — зачекайте хвилину й перевірте ще раз.');
        });
      })();
    };
    $('pay-restart').onclick = restart;
  }

  // ═════════ КРОК 6 — договір ═════════
  function renderStep6() {
    renderLoading('Оформлюємо договір…');
    var chain = state.contractId ? Promise.resolve() : api('confirm', { orderId: state.orderId }).then(function (conf) {
      if (!conf || !conf.contractId) throw new Error('страхова не підтвердила договір');
      state.contractId = conf.contractId;
      savePending();
    });
    chain.then(function () {
      return api('take', { contractId: state.contractId, orderId: state.orderId, leadId: state.leadId });
    }).then(function (d) {
      d = d || {};
      clearPending();
      var dgo = d.extraFiles && d.extraFiles.contractDgoFile;
      render(
        '<div class="uw-success-icon">✓</div>' +
        '<p class="uw-step-title" style="text-align:center">Поліс оформлено</p>' +
        '<p class="uw-step-sub" style="text-align:center">' +
          (d.mtsbuCode ? 'Номер поліса в МТСБУ: <b>' + esc(d.mtsbuCode) + '</b>. ' : '') +
          'Договір також надіслано на ваш email.</p>' +
        (d.contract ? '<a class="uw-doc-link" href="' + safeUrl(d.contract) + '" target="_blank" rel="noopener">Завантажити договір (PDF)</a>' : '') +
        (dgo ? '<a class="uw-doc-link" href="' + safeUrl(dgo) + '" target="_blank" rel="noopener">Договір ДЦВ (PDF)</a>' : '') +
        (d.mtsbuLink ? '<a class="uw-doc-link" href="' + safeUrl(d.mtsbuLink) + '" target="_blank" rel="noopener">Перевірити поліс на сайті МТСБУ</a>' : ''),
        true);
    }).catch(function (e) {
      render(
        '<p class="uw-step-title">Оплату отримано</p>' +
        errBox('Договір не вдалося сформувати автоматично: ' + e.message) +
        '<p class="uw-step-sub">Не хвилюйтеся — заявку збережено, ми звʼяжемося з вами й завершимо оформлення.</p>' +
        '<button class="uw-btn" id="fin-retry" type="button">Спробувати ще раз</button>', true);
      $('fin-retry').onclick = renderStep6;
    });
  }

  // ═════════ незавершене оформлення ═════════
  function restart() {
    clearPending();
    state.orderId = null; state.leadId = null; state.invoice = null; state.contractId = null; state.otpSent = false;
    state.draftId = null; state.draftOfferId = null; state.ukaskoId = null;
    renderStep1();
  }

  function renderResume(p) {
    render(
      '<p class="uw-step-title">Ви не завершили оформлення поліса</p>' +
      '<p class="uw-step-sub">Заявку вже підтверджено. Залишилось оплатити або перевірити оплату.</p>' +
      '<button class="uw-btn" id="res-go" type="button">Продовжити</button>' +
      '<button class="uw-btn-ghost" id="res-new" type="button">Почати заново</button>');
    $('res-go').onclick = function () {
      state.orderId = p.orderId; state.leadId = p.leadId || null;
      state.invoice = p.invoice || null; state.contractId = p.contractId || null;
      if (state.contractId) renderStep6(); else renderStep5();
    };
    $('res-new').onclick = restart;
  }

  // ─────────── старт ───────────
  var pending = loadPending();
  if (pending) renderResume(pending); else renderStep1();
})();
