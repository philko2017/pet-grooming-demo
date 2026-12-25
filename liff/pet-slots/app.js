/**
 * 03｜查空檔＋線上預約（LIFF 2012766085-TC2EpM5n）
 * - 看空檔不用登入（讀 Apps Script doGet?action=slots）
 * - 點「可約」→「預約這個時段」才要求 LINE 登入：
 *   老客人：選毛孩、服務、備註 → book_slot（保留時段＋建立日曆事件）→ 顯示訂金匯款資訊與回報表單
 *   新客人：導到填顧客單（帶 date、time、from=slots），填完回到這頁（帶 record）確認預約
 * 網址參數（皆在 liff.init 之後讀取）：
 *   ?book=YYYY-MM-DD_HH:mm   進入預約表單（登入回來時接續）
 *   ?record=G-0001&date=…&time=…   新客人填完顧客單接回確認
 */
(function () {
  const cfg = window.PWC_CONFIG || {};
  const api = window.PwcApi;
  const LIFF_ID = (cfg.LIFF_IDS && cfg.LIFF_IDS.SLOTS) || "";

  let serviceCatalog = [
    { name: "基礎洗澡", price: "" },
    { name: "日常洗護", price: "" },
    { name: "全身造型大美容", price: "" },
    { name: "SPA 水療", price: "" },
    { name: "局部修剪", price: "" },
    { name: "剪指甲／清耳朵", price: "" }
  ];
  function applyServiceCatalog(list) {
    if (Array.isArray(list) && list.length) {
      serviceCatalog = list.map(function (it) {
        return typeof it === "string" ? { name: it, price: "" } : { name: String(it.name || ""), price: String(it.price || "") };
      }).filter(function (it) { return Boolean(it.name); });
    }
  }

  const mainEl = document.getElementById("slotsMain");
  const refreshBtn = document.getElementById("btnRefresh");
  const mockBadge = document.getElementById("mockBadge");
  const footerInner = document.getElementById("footerInner");
  const headerTitle = document.getElementById("headerTitle");
  const headerSub = document.getElementById("headerSub");

  let slotsPayload = null;
  let selectedDate = "";
  let selectedWishes = []; // 最多 3 個：{ date, time, label, weekdayLabel }
  let authCtx = null;
  let submitting = false;

  const form = {
    wishSlots: [],
    petIds: [],
    pets: [],
    ownerName: "",
    serviceTags: [],
    serviceCustom: "",
    note: "",
    requestId: ""
  };

  if (api.isMockMode() && mockBadge) {
    mockBadge.classList.remove("hidden");
  }

  function oaId() {
    return (slotsPayload && slotsPayload.lineOaId) || cfg.LINE_OA_ID || "@976fowuq";
  }

  function newRequestId() {
    return "BK-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function setHeader(title, sub, showRefresh) {
    if (headerTitle) headerTitle.textContent = title;
    if (headerSub) headerSub.textContent = sub;
    if (refreshBtn) refreshBtn.classList.toggle("hidden", !showRefresh);
  }

  function setFooter(html) {
    if (footerInner) footerInner.innerHTML = html;
  }

  function lineAskFooter(msg) {
    setFooter(
      '<a class="btn btn-secondary btn-block" href="' +
      api.escapeHtml(api.buildOaMessageUrl(oaId(), msg || "您好，我有特殊時段需求（例如 21:00 或其他時間），想詢問預約🐾")) +
      '">💬 特殊需求／用 LINE 詢問店家</a>'
    );
  }

  /** 改網址參數（不重新載入），讓 LINE 登入回來或重新整理時能接續 */
  function setUrlParams(params) {
    try {
      const url = new URL(window.location.href);
      ["book", "record", "date", "time", "liff.state"].forEach(function (k) { url.searchParams.delete(k); });
      Object.keys(params || {}).forEach(function (k) {
        if (params[k]) url.searchParams.set(k, params[k]);
      });
      window.history.replaceState(null, "", url.toString());
    } catch (ignore) {
      // 舊瀏覽器忽略
    }
  }

  function renderLoading() {
    mainEl.innerHTML =
      '<div class="skeleton"></div>' +
      '<div class="skeleton" style="height: 68px;"></div>' +
      '<div class="skeleton" style="height: 220px;"></div>';
  }

  function renderError(msg, retryFn) {
    mainEl.innerHTML =
      '<div class="card">' +
      '  <div class="state-emoji" style="text-align:center;">🐾</div>' +
      '  <p style="text-align:center;margin:0 0 12px;">' + api.escapeHtml(msg) + "</p>" +
      '  <div class="btn-row">' +
      '    <button type="button" class="btn btn-primary" id="btnRetry">重新整理</button>' +
      "  </div>" +
      "</div>";
    lineAskFooter();
    document.getElementById("btnRetry").addEventListener("click", retryFn || loadSlots);
  }

  // -------------------------------------------------------------------------
  // 1. 查空檔
  // -------------------------------------------------------------------------

  function pickDefaultDate(days) {
    if (!days || !days.length) return "";
    const firstAvail = days.find(function (d) { return d.hasAvailable; });
    return firstAvail ? firstAvail.date : days[0].date;
  }

  function petRuleBadge(rule) {
    if (rule === "dog_only") return '<span class="pill" style="white-space:nowrap;background:#DBEAFE;color:#1E40AF;border:1px solid #93C5FD;">🐶 僅限狗</span>';
    if (rule === "cat_only") return '<span class="pill" style="white-space:nowrap;background:#FCE7F3;color:#9D174D;border:1px solid #F9A8D4;">🐱 僅限貓</span>';
    return '<span class="pill" style="white-space:nowrap;background:#F3F4F6;color:#4B5563;border:1px solid #E5E7EB;">🐾 貓狗都可以</span>';
  }

  function slotPetNoteHtml(rule) {
    if (rule === "dog_only") return '<span style="font-size:11.5px;font-weight:700;color:#1E40AF;white-space:nowrap;">🐶 僅限狗</span>';
    if (rule === "cat_only") return '<span style="font-size:11.5px;font-weight:700;color:#9D174D;white-space:nowrap;">🐱 僅限貓</span>';
    return '<span style="font-size:11.5px;font-weight:600;color:#6B7280;white-space:nowrap;">🐾 貓狗都可以</span>';
  }

  function wishIndexOf(date, time) {
    return selectedWishes.findIndex(function (w) { return w.date === date && w.time === time; });
  }

  function maxWishCount() {
    const n = Number(slotsPayload && slotsPayload.wishMax);
    return n >= 1 && n <= 5 ? n : 3;
  }

  function isPastSlot(dateStr, timeStr) {
    const d = String(dateStr || "").trim();
    const t = String(timeStr || "").trim();
    const tm = t.match(/^(\d{1,2}):(\d{2})$/);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !tm) return false;
    const ms = Date.parse(d + "T" + tm[1].padStart(2, "0") + ":" + tm[2] + ":00+08:00");
    return !isNaN(ms) && ms <= Date.now();
  }

  function effectiveSlotStatus(dateStr, slot) {
    if (!slot) return "unavailable";
    if (isPastSlot(dateStr, slot.time)) return "unavailable";
    return slot.status;
  }

  function dayHasAvailableNow(dayObj) {
    if (!dayObj || dayObj.closed) return false;
    return (dayObj.slots || []).some(function (sl) {
      return effectiveSlotStatus(dayObj.date, sl) === "available";
    });
  }

  function renderSlotsFooter() {
    const maxWish = maxWishCount();
    if (selectedWishes.length > 0) {
      setFooter(
        '<button type="button" class="btn btn-secondary" id="btnSpecialReq" style="flex:0 0 auto;">特殊需求</button>' +
        '<button type="button" class="btn btn-primary" style="flex:1;" id="btnBookSlot">送出許願單（已選 ' + selectedWishes.length + "/" + maxWish + " 個時段）›</button>"
      );
      document.getElementById("btnSpecialReq").addEventListener("click", function () {
        window.location.href = api.buildOaMessageUrl(oaId(), "您好，我有特殊預約時段需求，想與店家確認🐾");
      });
      document.getElementById("btnBookSlot").addEventListener("click", function () {
        startBooking();
      });
    } else {
      lineAskFooter();
    }
  }

  function renderSlots() {
    if (!slotsPayload || !slotsPayload.days) return;
    const maxWish = maxWishCount();
    selectedWishes = selectedWishes.filter(function (w) { return !isPastSlot(w.date, w.time); });
    setHeader("查詢可預約時段（許願單）", "最多複選 " + maxWish + " 個希望時段，店家確認後才鎖定", true);
    const days = slotsPayload.days;

    if (!selectedDate || !days.some(function (d) { return d.date === selectedDate; })) {
      const firstNow = days.find(dayHasAvailableNow);
      selectedDate = firstNow ? firstNow.date : pickDefaultDate(days);
    }

    const activeDay = days.find(function (d) { return d.date === selectedDate; }) || days[0];
    const html = [];

    if (slotsPayload.notice) {
      html.push(
        '<div class="notice-banner" style="padding:8px 12px;font-size:13px;">' +
        api.escapeHtml(slotsPayload.notice) +
        "</div>"
      );
    }

    if (selectedWishes.length > 0) {
      html.push('<div class="card" style="border-color:var(--primary);background:#FFFDF9;">');
      html.push('<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><strong>📝 已選許願時段（' + selectedWishes.length + "/" + maxWish + '）</strong><button type="button" class="btn btn-outline btn-sm" id="btnClearWishes">全部清除</button></div>');
      selectedWishes.forEach(function (w, idx) {
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;font-size:14px;">' +
          '  <span><strong>志願 ' + (idx + 1) + "：</strong>" + api.escapeHtml(w.label + "（週" + w.weekdayLabel + "）" + w.time) + "</span>" +
          '  <button type="button" class="btn btn-outline btn-sm" data-remove-wish="' + idx + '" style="padding:2px 8px;">移除</button>' +
          "</div>"
        );
      });
      html.push("</div>");
    }

    // 部分行事曆暫時讀不到（程式檢視第 10 項）：後端只回通用的一句話，不含日曆名稱
    if (Array.isArray(slotsPayload.warnings) && slotsPayload.warnings.length) {
      html.push(
        '<div class="alert-box" style="background:var(--amber-bg);border-color:#FCD34D;color:#92400E;">' +
        '  <div class="alert-box-body">' + slotsPayload.warnings.map(function (w) { return api.escapeHtml(String(w)); }).join("<br>") +
        "</div>" +
        "</div>"
      );
    }

    if (!slotsPayload.calendarConfigured && !api.isMockMode()) {
      html.push(
        '<div class="alert-box" style="background:var(--amber-bg);border-color:#FCD34D;color:#92400E;">' +
        "  <div class=\"alert-box-body\">目前尚未設定日曆 ID，顯示為預設營業時段，實際檔期請在 LINE 確認喔！</div>" +
        "</div>"
      );
    }

    html.push('<div class="date-strip" id="dateStrip">');
    days.forEach(function (d) {
      const cls = ["date-pill"];
      if (d.date === activeDay.date) cls.push("active");
      if (d.closed) cls.push("closed");
      const availNow = dayHasAvailableNow(d);
      const dotClass = d.closed || !availNow ? "dot-indicator dot-closed" : "dot-indicator dot-avail";
      const ruleShort = d.petRule === "dog_only" ? "🐶限狗" : (d.petRule === "cat_only" ? "🐱限貓" : "");
      const subText = d.closed ? (d.closedReason || "公休") : (ruleShort || ("(" + d.weekdayLabel + ")"));
      html.push(
        '<button type="button" class="' + cls.join(" ") + '" data-date="' + api.escapeHtml(d.date) + '">' +
        '  <span class="date-md">' + api.escapeHtml(d.label) + "</span>" +
        '  <span class="date-wd">' + api.escapeHtml(subText) + "</span>" +
        '  <span class="' + dotClass + '"></span>' +
        "</button>"
      );
    });
    html.push("</div>");

    html.push('<div class="card">');
    html.push(
      '<h2 class="card-title">' +
      "  <span>📅 " + api.escapeHtml(activeDay.label) + "（週" + api.escapeHtml(activeDay.weekdayLabel) + "）</span>" +
      '  <span style="display:flex;gap:6px;align-items:center;">' + petRuleBadge(activeDay.petRule) +
      (activeDay.closed ? '  <span class="pill">休假日</span>' : "") + "</span>" +
      "</h2>"
    );

    if (activeDay.closed) {
      const nextAvail = days.find(dayHasAvailableNow);
      html.push(
        '<div style="text-align:center;padding:22px 8px;">' +
        '  <div style="font-size:34px;margin-bottom:6px;">🛌</div>' +
        '  <div style="font-weight:700;margin-bottom:4px;">這天是' + api.escapeHtml(activeDay.closedReason || "公休") + "喔</div>" +
        '  <div class="muted" style="margin-bottom:14px;">這天不開放預約，歡迎看看其他天的時段～</div>' +
        (nextAvail
          ? '<button type="button" class="btn btn-secondary btn-sm" id="btnJumpAvail" data-date="' + api.escapeHtml(nextAvail.date) + '">跳到最近可約日（' + api.escapeHtml(nextAvail.label) + "）</button>"
          : "") +
        "</div>"
      );
    } else if (!activeDay.slots || activeDay.slots.length === 0) {
      html.push('<p class="muted" style="text-align:center;padding:18px 0;">這天沒有開放時段</p>');
    } else {
      html.push('<div class="slots-grid">');
      activeDay.slots.forEach(function (slot) {
        const effStatus = effectiveSlotStatus(activeDay.date, slot);
        if (effStatus === "available") {
          const wIdx = wishIndexOf(activeDay.date, slot.time);
          const isSel = wIdx !== -1;
          const slotRule = slot.petRule !== undefined ? slot.petRule : activeDay.petRule;
          html.push(
            '<button type="button" class="slot-card slot-available" data-time="' + api.escapeHtml(slot.time) + '"' +
            (isSel ? ' style="outline:3px solid var(--primary);outline-offset:1px;"' : "") + ">" +
            '  <span style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;">' +
            '    <span class="slot-time">' + api.escapeHtml(slot.time) + "</span>" +
            "    " + slotPetNoteHtml(slotRule) +
            "  </span>" +
            '  <span class="slot-badge" style="white-space:nowrap;flex-shrink:0;">' + (isSel ? ("志願 " + (wIdx + 1) + " ✓") : "可選 ›") + "</span>" +
            "</button>"
          );
        } else {
          html.push(
            '<div class="slot-card ' + (effStatus === "full" ? "slot-full" : "slot-unavailable") + '">' +
            '  <span class="slot-time">' + api.escapeHtml(slot.time) + "</span>" +
            '  <span class="slot-badge">' + (effStatus === "full" ? "已滿" : "不開放") + "</span>" +
            "</div>"
          );
        }
      });
      html.push("</div>");
    }

    html.push("</div>");
    html.push(
      '<div class="notice-banner" style="padding:8px 12px;font-size:13px;margin-top:8px;">' +
      '🔄 <strong>需要包月服務？</strong>可先選第一次希望的時段並於備註寫「包月」，或直接於 LINE 聊天室私訊我們安排固定週期喔！' +
      "</div>"
    );
    mainEl.innerHTML = html.join("");
    renderSlotsFooter();

    const strip = document.getElementById("dateStrip");
    if (strip) {
      strip.querySelectorAll("[data-date]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          selectedDate = btn.getAttribute("data-date");
          renderSlots();
        });
      });
    }
    mainEl.querySelectorAll("[data-time]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const t = btn.getAttribute("data-time");
        if (isPastSlot(activeDay.date, t)) {
          api.showToast("這個時段已經過囉，請選擇其他時段");
          loadSlots();
          return;
        }
        const existIdx = wishIndexOf(activeDay.date, t);
        if (existIdx !== -1) {
          selectedWishes.splice(existIdx, 1);
        } else {
          if (selectedWishes.length >= maxWish) {
            api.showToast("最多可複選 " + maxWish + " 個希望時段喔！");
            return;
          }
          selectedWishes.push({
            date: activeDay.date,
            time: t,
            label: activeDay.label,
            weekdayLabel: activeDay.weekdayLabel
          });
        }
        renderSlots();
      });
    });
    mainEl.querySelectorAll("[data-remove-wish]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const idx = Number(btn.getAttribute("data-remove-wish"));
        if (!Number.isNaN(idx)) selectedWishes.splice(idx, 1);
        renderSlots();
      });
    });
    const clearBtn = document.getElementById("btnClearWishes");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        selectedWishes = [];
        renderSlots();
      });
    }
    const jumpBtn = document.getElementById("btnJumpAvail");
    if (jumpBtn) {
      jumpBtn.addEventListener("click", function () {
        selectedDate = jumpBtn.getAttribute("data-date");
        renderSlots();
      });
    }
  }

  async function loadSlots() {
    setUrlParams({});
    renderLoading();
    const res = await api.apiGetSlots();
    if (!res || !res.ok) {
      renderError((res && res.message) || "暫時無法取得空檔資料，請稍後再試");
      return;
    }
    slotsPayload = res;
    applyServiceCatalog(res.serviceCatalog);
    renderSlots();
  }

  // -------------------------------------------------------------------------
  // 2. 預約表單（老客人）
  // -------------------------------------------------------------------------

  async function ensureAuth() {
    if (authCtx && authCtx.ok) return authCtx;
    authCtx = await api.initLiffAuth(LIFF_ID);
    return authCtx;
  }

  function slotLabel(date, time) {
    const f = api.formatMmDdWeekday(date);
    return f.label + (f.weekdayLabel ? "（週" + f.weekdayLabel + "）" : "") + " " + time;
  }

  async function startBooking() {
    selectedWishes = selectedWishes.filter(function (w) { return !isPastSlot(w.date, w.time); });
    if (!selectedWishes.length) {
      api.showToast("請先選擇至少 1 個未過期的希望時段");
      renderSlots();
      return;
    }
    form.wishSlots = selectedWishes.slice(0, maxWishCount());
    setUrlParams({});
    setHeader("送出預約許願單", "已選 " + form.wishSlots.length + " 個希望時段", false);
    setFooter("");
    renderLoading();

    const auth = await ensureAuth();
    if (!auth.ok) {
      if (!auth.redirecting) renderError(auth.message || "請在 LINE 裡開啟這個頁面", function () { startBooking(); });
      return;
    }

    const prof = await api.apiPost("load_profile", {}, auth);
    if (!prof || !prof.ok) {
      renderError(api.errorText(prof && prof.error, prof && prof.message), function () { startBooking(); });
      return;
    }
    applyServiceCatalog(prof.serviceCatalog);
    form.pets = (!prof.isNew && Array.isArray(prof.pets)) ? prof.pets : [];
    form.ownerName = (prof.owner && prof.owner.name) || "";
    form.petIds = form.petIds.filter(function (id) {
      return form.pets.some(function (p) { return p.petId === id; });
    });
    if (!form.petIds.length && form.pets.length === 1) {
      form.petIds = [form.pets[0].petId];
    }
    form.requestId = newRequestId();
    renderBookForm();
  }

  function formUrlForBooking(date, time, isNewPet) {
    const base = (cfg.PAGES && cfg.PAGES.FORM_LIFF) || "../pet-form/";
    return base + (base.indexOf("?") === -1 ? "?" : "&") +
      "date=" + encodeURIComponent(date || "") + "&time=" + encodeURIComponent(time || "") + "&from=slots" +
      (isNewPet ? "&newPet=1" : "");
  }

  function composedService() {
    const parts = form.serviceTags.slice();
    if (form.serviceCustom.trim()) parts.push(form.serviceCustom.trim());
    return parts.join("、");
  }

  function captureForm() {
    const custom = document.getElementById("inServiceCustom");
    const note = document.getElementById("inBookNote");
    if (custom) form.serviceCustom = custom.value;
    if (note) form.note = note.value;
  }

  function renderBookForm() {
    const html = [];
    const firstWish = form.wishSlots[0] || { date: "", time: "" };
    html.push('<div class="card">');
    html.push('<h2 class="card-title"><span>📅 希望時段（許願單）</span><span class="pill">共 ' + form.wishSlots.length + ' 個志願</span></h2>');
    form.wishSlots.forEach(function (w, idx) {
      html.push('<div style="padding:3px 0;font-size:15px;"><strong>志願 ' + (idx + 1) + '：</strong>' + api.escapeHtml(slotLabel(w.date, w.time)) + "</div>");
    });
    html.push('<p class="muted" style="margin:8px 0 0;font-size:13px;">' + api.escapeHtml(form.ownerName ? form.ownerName + "您好～" : "") + "送出後會將文字整併至 LINE 對話框，由店家與您確認最終時間。</p>");
    html.push("</div>");

    html.push('<div class="card">');
    html.push('<h2 class="card-title">🐾 要來的毛孩（可複選）<span class="req-star">*</span></h2>');
    if (form.pets.length) {
      form.pets.forEach(function (p) {
        const active = form.petIds.indexOf(p.petId) !== -1;
        const lastStr = p.lastVisitDate ? '<div class="muted" style="font-size:12px;margin-top:4px;">上次來玩：' + api.escapeHtml(String(p.lastVisitDate).replace(/-/g, "/")) + "</div>" : "";
        html.push(
          '<div class="card" style="cursor:pointer;border-width:2px;border-color:' + (active ? "var(--primary)" : "var(--border)") + ';background:' + (active ? "#FFFDF9" : "#FFF") + ';" data-pick-pet="' + api.escapeHtml(p.petId) + '">' +
          '  <div style="display:flex;justify-content:space-between;align-items:center;">' +
          '    <strong style="font-size:17px;">' + (active ? "☑️ " : "☐ ") + (p.species === "貓" ? "🐱 " : "🐶 ") + api.escapeHtml(p.name) + "</strong>" +
          '    <span class="pill">' + api.escapeHtml(p.species || "") + (p.breed ? "・" + api.escapeHtml(p.breed) : "") + (p.size ? "・" + api.escapeHtml(p.size) : "") + "</span>" +
          "  </div>" +
          lastStr +
          "</div>"
        );
      });
    } else {
      html.push(
        '<div class="form-group"><label class="form-label" for="inTempPetName">毛孩名字與品種（選填）</label>' +
        '<input class="form-input" id="inTempPetName" placeholder="例如：大白（柴犬）" value="' + api.escapeHtml(form.tempPetName || "") + '"></div>'
      );
    }
    const recordsUrl = (cfg.PAGES && cfg.PAGES.RECORDS_LIFF) || "../pet-records/";
    html.push(
      '<div style="display:flex;gap:8px;margin-top:6px;">' +
      '  <a class="btn btn-outline btn-sm" style="flex:1;text-align:center;" href="' + api.escapeHtml(formUrlForBooking(firstWish.date, firstWish.time, form.pets.length > 0)) + '">＋ 新增毛孩／顧客單</a>' +
      '  <a class="btn btn-outline btn-sm" style="flex:1;text-align:center;" href="' + api.escapeHtml(recordsUrl) + '">🔗 家人帳號綁定</a>' +
      "</div>"
    );
    html.push("</div>");

    html.push('<div class="card">');
    html.push('<h2 class="card-title">✂️ 服務項目<span class="req-star">*</span></h2>');
    html.push(
      '<div class="chips-grid" style="margin-bottom:8px;">' +
      serviceCatalog.map(function (sv) {
        const sel = form.serviceTags.indexOf(sv.name) !== -1;
        const label = sv.name + (sv.price ? "（$" + sv.price + "）" : "");
        return '<button type="button" class="chip chip-sm ' + (sel ? "selected" : "") + '" data-service="' + api.escapeHtml(sv.name) + '">' + api.escapeHtml(label) + "</button>";
      }).join("") +
      "</div>" +
      '<input class="form-input" id="inServiceCustom" placeholder="其他指定項目或加購（選填）" value="' + api.escapeHtml(form.serviceCustom) + '">'
    );
    html.push(
      '<div class="form-group" style="margin:12px 0 0;">' +
      '  <label class="form-label" for="inBookNote">這次想交代的事（選填）</label>' +
      '  <textarea class="form-textarea" id="inBookNote" maxlength="500" placeholder="例如：最近皮膚有點紅、這次想剪短一點、想預約包月">' + api.escapeHtml(form.note) + "</textarea>" +
      '  <div class="field-hint">💡 若為「包月」方案，請在備註註明「包月」，店家確認後會為您安排固定週期。</div>' +
      "</div>"
    );
    html.push("</div>");
    html.push(
      '<div class="notice-banner" style="padding:8px 12px;font-size:13px;margin-top:8px;">' +
      '🔄 <strong>需要包月服務？</strong>可先選第一次希望的時段並於備註寫「包月」，或直接於 LINE 聊天室私訊我們安排固定週期喔！' +
      "</div>"
    );
    mainEl.innerHTML = html.join("");

    setFooter(
      '<button type="button" class="btn btn-secondary" id="btnBookBack">重選時段</button>' +
      '<button type="button" class="btn btn-primary" style="flex:2;" id="btnBookConfirm">送出預約許願單</button>'
    );

    mainEl.querySelectorAll("[data-pick-pet]").forEach(function (el) {
      el.addEventListener("click", function () {
        captureForm();
        const pid = el.getAttribute("data-pick-pet");
        const idx = form.petIds.indexOf(pid);
        if (idx === -1) form.petIds.push(pid); else form.petIds.splice(idx, 1);
        renderBookForm();
      });
    });
    mainEl.querySelectorAll("[data-service]").forEach(function (el) {
      el.addEventListener("click", function () {
        captureForm();
        const sv = el.getAttribute("data-service");
        const idx = form.serviceTags.indexOf(sv);
        if (idx === -1) form.serviceTags.push(sv); else form.serviceTags.splice(idx, 1);
        renderBookForm();
      });
    });
    document.getElementById("btnBookBack").addEventListener("click", function () {
      renderSlots();
    });
    document.getElementById("btnBookConfirm").addEventListener("click", submitBooking);
  }

  async function submitBooking() {
    if (submitting) return;
    captureForm();
    const tmpPetEl = document.getElementById("inTempPetName");
    if (tmpPetEl) form.tempPetName = String(tmpPetEl.value || "").trim();

    if (form.pets.length && !form.petIds.length) return api.showToast("請至少勾選 1 隻毛孩");
    if (!form.pets.length && !form.tempPetName) return api.showToast("請輸入毛孩名字或先建檔");
    const service = composedService();
    if (!service) return api.showToast("請選擇服務項目");
    if (form.wishSlots.some(function (w) { return isPastSlot(w.date, w.time); })) {
      api.showToast("所選時段中有已過去的時間，請重新挑選");
      loadSlots();
      return;
    }

    submitting = true;
    const btn = document.getElementById("btnBookConfirm");
    if (btn) { btn.disabled = true; btn.textContent = "送出許願單中…"; }
    const res = await api.apiPost("book_slot", {
      requestId: form.requestId,
      wishSlots: form.wishSlots.map(function (w) { return { date: w.date, time: w.time }; }),
      date: form.wishSlots[0].date,
      time: form.wishSlots[0].time,
      petIds: form.petIds,
      petId: form.petIds[0] || "",
      tempPetName: form.tempPetName || "",
      service: service,
      note: form.note
    }, authCtx);
    submitting = false;
    handleBookResult(res, function () {
      if (btn) { btn.disabled = false; btn.textContent = "送出預約許願單"; }
    });
  }

  function handleBookResult(res, onFail) {
    if (res && res.ok) {
      selectedWishes = [];
      renderDone(res);
      return;
    }
    if (res && res.error === "slot_taken") {
      api.showToast(res.message || api.errorText("slot_taken"));
      loadSlots();
      return;
    }
    if (onFail) onFail();
    api.showToast(api.errorText(res && res.error, res && res.message));
  }

  // -------------------------------------------------------------------------
  // 3. 新客人填完顧客單接回
  // -------------------------------------------------------------------------

  async function startResume(recordId, date, time) {
    if (isPastSlot(date, time)) {
      api.showToast("原本挑選的時段已經過了，請重新選擇希望時段");
      loadSlots();
      return;
    }
    form.date = date;
    form.time = time;
    setHeader("送出預約許願單", "顧客單已送出", false);
    setFooter("");
    renderLoading();
    const auth = await ensureAuth();
    if (!auth.ok) {
      if (!auth.redirecting) renderError(auth.message || "請在 LINE 裡開啟這個頁面", function () { startResume(recordId, date, time); });
      return;
    }
    mainEl.innerHTML =
      '<div class="card" style="text-align:center;padding:22px 16px;">' +
      '  <div class="state-emoji">🐾</div>' +
      '  <h2 style="margin:0 0 8px;color:var(--primary-dark);">顧客單填好了！</h2>' +
      '  <p style="margin:0 0 16px;">最後一步，送出預約許願單（由店家與您確認最終時間）：<br><strong style="font-size:18px;">' + api.escapeHtml(slotLabel(date, time)) + "</strong></p>" +
      "</div>";
    setFooter('<button type="button" class="btn btn-primary btn-block" id="btnResumeConfirm">送出預約許願單</button>');
    const btn = document.getElementById("btnResumeConfirm");
    btn.addEventListener("click", async function () {
      if (submitting) return;
      if (isPastSlot(date, time)) {
        api.showToast("這個時段已經過了，請重新挑選");
        loadSlots();
        return;
      }
      submitting = true;
      btn.disabled = true;
      btn.textContent = "送出許願單中…";
      const res = await api.apiPost("book_slot", { recordId: recordId, wishSlots: [{ date: date, time: time }] }, authCtx);
      submitting = false;
      if (res && !res.ok && res.error === "validation") {
        // 例如顧客單還在等店家核對身分
        mainEl.innerHTML =
          '<div class="card" style="text-align:center;padding:22px 16px;">' +
          '  <div class="state-emoji">📞</div>' +
          '  <p style="margin:0 0 12px;">' + api.escapeHtml(res.message || "") + "</p>" +
          "</div>";
        lineAskFooter("您好，我剛填好顧客單，想預約 " + slotLabel(date, time) + " 🐾");
        return;
      }
      handleBookResult(res, function () { btn.disabled = false; btn.textContent = "送出預約許願單"; });
    });
  }

  // -------------------------------------------------------------------------
  // 4. 預約完成：訂金與回報
  // -------------------------------------------------------------------------

  async function renderDone(res) {
    setUrlParams({});
    const b = res.booking || {};
    const wishText = res.wishText || ("🐾 預約許願單（" + (b.recordId || "") + "）\n毛孩：" + (b.petName || "") + "\n服務：" + (b.service || ""));
    let autoSentToChat = false;
    if (window.liff && !api.isMockMode() && typeof window.liff.isInClient === "function" && window.liff.isInClient()) {
      try {
        await window.liff.sendMessages([{ type: "text", text: wishText }]);
        autoSentToChat = true;
      } catch (ignore) {
        autoSentToChat = false;
      }
    }

    setHeader("許願單已送出", b.recordId || "", false);
    mainEl.innerHTML =
      '<div class="card" style="text-align:center;padding:18px 16px;">' +
      '  <div class="state-emoji">🎉</div>' +
      '  <h2 style="margin:0 0 6px;color:var(--primary-dark);">許願單已送出！</h2>' +
      '  <p style="margin:0 0 10px;">' + (autoSentToChat ? "✅ 已自動將以下預約文字傳送到 LINE 對話框，店長確認後會直接回覆您最終時段！" : "請點下方按鈕將整併文字傳送到 LINE 對話框，方便店長與您確認最終時段！") + "</p>" +
      '  <div class="pref-box" style="text-align:left;white-space:pre-wrap;font-size:13.5px;line-height:1.55;">' + api.escapeHtml(wishText) + "</div>" +
      '  <button type="button" class="btn btn-outline btn-block" id="btnSendWishLine" style="margin-top:10px;">💬 複製許願文字並開啟 LINE 對話</button>' +
      "</div>" +
      '<div id="bookingPayBox"></div>';
    window.PwcBookingPay.render(document.getElementById("bookingPayBox"), {
      booking: b,
      wishText: wishText
    });
    const recordsUrl = (cfg.PAGES && cfg.PAGES.RECORDS_LIFF) || "../pet-records/";
    setFooter(
      '<button type="button" class="btn btn-secondary" id="btnDoneSlots">回查空檔</button>' +
      '<a class="btn btn-primary" style="flex:2;" href="' + api.escapeHtml(recordsUrl) + '">查看我的紀錄</a>'
    );
    document.getElementById("btnDoneSlots").addEventListener("click", loadSlots);
    document.getElementById("btnSendWishLine").addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(wishText).catch(function () {});
      }
      window.location.href = api.buildOaMessageUrl(oaId(), wishText);
    });
  }

  // -------------------------------------------------------------------------
  // 進入點
  // -------------------------------------------------------------------------

  async function initPage() {
    renderLoading();
    if (window.liff && !api.isMockMode() && LIFF_ID) {
      try {
        await api.liffInitOnce(LIFF_ID);
      } catch (ignore) {
        // 外部瀏覽器或 LIFF 初始化失敗：仍可看空檔，按預約時再處理
      }
    }
    // 重要：liff.init 之後才讀網址參數
    const record = api.getParam("record");
    const date = api.getParam("date");
    const time = api.getParam("time");
    const book = api.getParam("book");
    if (record && /^\d{4}-\d{2}-\d{2}$/.test(date) && time) {
      startResume(record, date, time);
      return;
    }
    const m = book.match(/^(\d{4}-\d{2}-\d{2})_(\d{1,2}:\d{2})$/);
    if (m) {
      startBooking(m[1], m[2]);
      return;
    }
    loadSlots();
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", loadSlots);
  }
  initPage();
})();
