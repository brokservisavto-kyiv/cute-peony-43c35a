/* ============================================================================
   АвтоДоговір — калькулятор податку з продажу транспортного засобу (2026).
   Ставки: легкове авто, мотоцикл, мопед — 1-й продаж за рік 0%, 2-й — 5% ПДФО,
   3-й і далі — 18% ПДФО; інший транспорт — 1-й і 2-й 5%, 3-й і далі 18%.
   Військовий збір 5% — коли є ПДФО. База — ціна в договорі, але не нижча
   за оцінну вартість.
   Підключення: <div data-tax-calc></div> <script src="/tax-calc.js" defer></script>
   ============================================================================ */
(function () {
  "use strict";
  var css =
    ".tc{background:#fff;border:1px solid #D2E2D8;border-radius:14px;padding:24px;font-family:'Manrope',system-ui,sans-serif;color:#0C1F16}" +
    ".tc h3{font-family:'Unbounded','Manrope',sans-serif;font-size:1.15rem;margin:0 0 16px}" +
    ".tc-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}" +
    ".tc label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}" +
    ".tc select,.tc input{width:100%;border:1.5px solid #B9D3C3;border-radius:10px;padding:12px;font:500 16px 'Manrope',system-ui,sans-serif;color:#0C1F16;background:#fff}" +
    ".tc select:focus,.tc input:focus{outline:none;border-color:#0E8C4A;box-shadow:0 0 0 3px rgba(14,140,74,.18)}" +
    ".tc-hint{font-size:12.5px;color:#3D5548;margin-top:5px;line-height:1.4}" +
    ".tc-res{margin-top:20px;background:#EDF5F0;border-radius:12px;padding:18px 20px}" +
    ".tc-row{display:flex;justify-content:space-between;gap:12px;padding:6px 0;font-size:15.5px}" +
    ".tc-row b{white-space:nowrap}" +
    ".tc-total{border-top:1px solid #B9D3C3;margin-top:6px;padding-top:12px;font-size:18px}" +
    ".tc-total b{font-family:'Unbounded',sans-serif;color:#0A6B39}" +
    ".tc-note{font-size:13.5px;color:#3D5548;margin:12px 0 0;line-height:1.5}" +
    ".tc-cta{display:inline-block;margin-top:14px;background:#0E8C4A;color:#fff;border-radius:10px;padding:12px 20px;font-weight:700;text-decoration:none}" +
    ".tc-cta:hover{background:#0A6B39;text-decoration:none}" +
    "@media(max-width:600px){.tc-grid{grid-template-columns:1fr}.tc{padding:18px}}";

  function fmt(n) { return Math.round(n).toLocaleString("uk-UA").replace(/,/g, " ") + " грн"; }
  function num(v) { var n = parseFloat(String(v || "").replace(/\s/g, "").replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; }

  function build(el) {
    var box = document.createElement("div");
    box.className = "tc";
    box.innerHTML =
      "<h3>Калькулятор податку з продажу авто</h3>" +
      '<div class="tc-grid">' +
      '<div><label for="tc-type">Тип транспорту</label><select id="tc-type">' +
      '<option value="car">Легкове авто, мотоцикл, мопед</option>' +
      '<option value="other">Вантажне авто, автобус, причіп, спецтехніка</option></select></div>' +
      '<div><label for="tc-n">Який це продаж за рік</label><select id="tc-n">' +
      '<option value="1">Перший</option><option value="2">Другий</option><option value="3">Третій і наступні</option></select>' +
      '<div class="tc-hint">Рахуються продажі будь-якого транспорту за календарний рік.</div></div>' +
      '<div><label for="tc-price">Ціна в договорі, грн</label><input id="tc-price" inputmode="decimal" placeholder="наприклад, 400 000"></div>' +
      '<div><label for="tc-ocinka">Оцінна вартість, грн</label><input id="tc-ocinka" inputmode="decimal" placeholder="зі звіту про оцінку">' +
      '<div class="tc-hint">Необовʼязково. Податок рахують з більшої з двох сум.</div></div>' +
      "</div>" +
      '<div class="tc-res" aria-live="polite"></div>';
    el.replaceWith(box);
    var $ = function (id) { return box.querySelector("#" + id); };
    var res = box.querySelector(".tc-res");

    function calc() {
      var car = $("tc-type").value === "car";
      var n = +$("tc-n").value;
      var price = num($("tc-price").value), oc = num($("tc-ocinka").value);
      var base = Math.max(price, oc);
      var pdfo = car ? (n === 1 ? 0 : n === 2 ? 0.05 : 0.18) : (n <= 2 ? 0.05 : 0.18);
      var vz = pdfo > 0 ? 0.05 : 0;
      if (!base) {
        res.innerHTML = '<p class="tc-note" style="margin:0">' +
          (pdfo === 0 ? "Перший продаж легкового авто, мотоцикла чи мопеда за рік податком не обкладається." :
            "Вкажіть ціну в договорі — порахуємо ПДФО (" + pdfo * 100 + "%) і військовий збір (5%).") + "</p>";
        return;
      }
      var p = base * pdfo, v = base * vz;
      var h =
        '<div class="tc-row"><span>База оподаткування' + (oc > price ? " (оцінна вартість)" : "") + "</span><b>" + fmt(base) + "</b></div>" +
        '<div class="tc-row"><span>ПДФО ' + pdfo * 100 + "%</span><b>" + fmt(p) + "</b></div>" +
        '<div class="tc-row"><span>Військовий збір ' + vz * 100 + "%</span><b>" + fmt(v) + "</b></div>" +
        '<div class="tc-row tc-total"><span>Разом до сплати</span><b>' + fmt(p + v) + "</b></div>";
      if (pdfo === 0) {
        h += '<p class="tc-note">Перший продаж легкового авто, мотоцикла чи мопеда за календарний рік не оподатковується.</p>';
      } else {
        h += '<p class="tc-note">Податок сплачують до нотаріального посвідчення або перереєстрації. Якщо ціна в договорі нижча за оцінну вартість, базою стає оцінка — тому для другого й наступних продажів потрібен звіт про оцінку.</p>' +
          '<a class="tc-cta" href="/otsinka-avto">Замовити звіт про оцінку</a>';
      }
      res.innerHTML = h;
      try { if (typeof gtag === "function") gtag("event", "tax_calc_used", { sale: n, type: car ? "car" : "other" }); } catch (x) {}
    }
    var t;
    ["tc-type", "tc-n", "tc-price", "tc-ocinka"].forEach(function (id) {
      $(id).addEventListener("input", function () { clearTimeout(t); t = setTimeout(calc, 250); });
      $(id).addEventListener("change", calc);
    });
    calc();
  }

  function init() {
    var els = document.querySelectorAll("[data-tax-calc]");
    if (!els.length) return;
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    for (var i = 0; i < els.length; i++) build(els[i]);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
