/**
 * 07｜店家手機後台 LIFF（今日客人、搜尋、待確認對應、顧客卡、寵物頁、筆記與紀錄編輯）
 */
(function () {
  const cfg = window.PWC_CONFIG || {};
  const api = window.PwcApi;
  const viewer = window.PwcViewer;

  const mainEl = document.getElementById("staffMain");
  const navEl = document.getElementById("staffBottomNav");
  const pendingBadge = document.getElementById("navPendingBadge");
  const mockBadge = document.getElementById("mockBadge");

  if (api.isMockMode() && mockBadge) {
    mockBadge.classList.remove("hidden");
  }

  let authCtx = null;
  let activeTab = "today"; // today | calendar | bookings | search | pending | customer_menu
  let subView = null; // null | { kind: "customer", phone } | { kind: "pet", petId, backPhone? } | { kind: "calendar_sources" }
  let todayDate = api.todayIsoTaipei(0);
  let searchKeyword = "";
  let pendingFilter = "待處理";
  let calMode = "calendar"; // "calendar" | "slots_editor"
  let calView = "week"; // "month" | "week" | "day"
  let calAnchor = todayDate;
  let calMonthSelectedDate = todayDate;
  let slotsEditorDate = "";
  let slotsEditorData = null;
  let slotsEditorRules = {};

  function loadCalHidden() {
    try {
      const raw = localStorage.getItem("pwc_cal_hidden");
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
      return new Set();
    }
  }

  function saveCalHidden(set) {
    try {
      localStorage.setItem("pwc_cal_hidden", JSON.stringify(Array.from(set)));
    } catch (e) {
      // 忽略儲存失敗（例如無痕模式配額限制）
    }
  }

  let calHidden = loadCalHidden();

  function shiftIsoDate(iso, deltaDays) {
    const ms = Date.parse(iso + "T00:00:00+08:00") + deltaDays * 86400000 + 8 * 3600000;
    return new Date(ms).toISOString().slice(0, 10);
  }

  function formatPhoneLast3Html(phone) {
    const raw = String(phone || "").trim();
    if (!raw) return "—";
    if (raw.length <= 3) return "<strong>" + api.escapeHtml(raw) + "</strong>";
    const head = raw.slice(0, raw.length - 3);
    const tail = raw.slice(-3);
    return api.escapeHtml(head) + '<strong style="color:#7c4a1d;text-decoration:underline;text-underline-offset:2px;">' + api.escapeHtml(tail) + "</strong>";
  }

  function formatLineDisplayPill(c) {
    if (!c) return "";
    if (c.lineDisplayName) {
      return '<span class="pill" style="background:#e8f5e9;color:#1b5e20;font-size:11.5px;">LINE：' + api.escapeHtml(c.lineDisplayName) + "</span>";
    }
    if (c.lineId) {
      return '<span class="pill" style="font-size:11.5px;">LINE ID：' + api.escapeHtml(c.lineId) + "</span>";
    }
    return "";
  }

  function renderLoading() {
    mainEl.innerHTML =
      '<div class="skeleton"></div>' +
      '<div class="skeleton"></div>';
  }

  function renderNotAdmin(message) {
    if (navEl) navEl.classList.add("hidden");
    const mySub = (authCtx && authCtx.sub) || "";
    mainEl.innerHTML =
      '<div class="fullscreen-state">' +
      '  <div class="state-emoji">🔒</div>' +
      '  <h2 style="margin:0 0 8px;font-size:19px;">' + api.escapeHtml(message || "此頁面僅限店家人員使用") + "</h2>" +
      '  <p class="muted" style="margin:0 0 18px;">如果您是顧客，請回到官方帳號選單點選「填顧客單」或「我的紀錄」。</p>' +
      (mySub
        ? '<details class="clean-details" style="width:100%;max-width:360px;text-align:left;">' +
          "  <summary>店家首次開通權限說明（查看我的 LINE ID）</summary>" +
          '  <p class="field-hint" style="margin:8px 0;">請將下方 LINE User ID 貼入 Google 試算表「店家名單」分頁並勾選「啟用」：</p>' +
          '  <div style="background:#FFF;padding:8px;border-radius:8px;border:1px solid var(--border);font-family:monospace;font-size:12px;word-break:break-all;margin-bottom:8px;" id="myLineSubBox">' + api.escapeHtml(mySub) + "</div>" +
          '  <button type="button" class="btn btn-secondary btn-sm btn-block" id="btnCopyMySub">複製 LINE User ID</button>' +
          "</details>"
        : "") +
      "</div>";
    const cpBtn = document.getElementById("btnCopyMySub");
    if (cpBtn && mySub) {
      cpBtn.addEventListener("click", function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(mySub);
          api.showToast("已複製 LINE User ID");
        }
      });
    }
  }

  function updatePendingBadge(count) {
    if (!pendingBadge) return;
    if (count > 0) {
      pendingBadge.textContent = String(count);
      pendingBadge.classList.remove("hidden");
    } else {
      pendingBadge.classList.add("hidden");
    }
  }

  function setNavActive(tab) {
    activeTab = tab;
    if (!navEl) return;
    navEl.classList.remove("hidden");
    navEl.querySelectorAll("[data-tab]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tab && !subView);
    });
  }

  async function refreshPendingCount() {
    const res = await api.apiPost("staff_pending_list", { status: "待處理" }, authCtx);
    if (res && res.ok) {
      updatePendingBadge((res.items || []).length);
    }
    return res;
  }

  // ---------- 許願單／工作卡 ----------
  const bookingBadge = document.getElementById("navBookingBadge");

  function updateBookingBadge(list) {
    if (!bookingBadge) return;
    const n = (list || []).filter(function (b) {
      return b.status === "許願待確認" || b.status === "待店家確認" || b.status === "待確認收款";
    }).length;
    bookingBadge.textContent = String(n);
    bookingBadge.classList.toggle("hidden", n === 0);
  }

  async function refreshBookingCount() {
    const res = await api.apiPost("staff_booking_list", {}, authCtx);
    if (res && res.ok) updateBookingBadge(res.bookings);
  }

  async function loadBookings(opts) {
    subView = null;
    setNavActive("bookings");
    renderLoading();
    const res = await api.apiPost("staff_booking_list", { statuses: ["許願待確認", "待店家確認", "已確認"] }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      mainEl.innerHTML = '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p></div>";
      return;
    }
    updateBookingBadge(res.bookings);
    renderBookings(res, opts);
  }

  function renderBookings(data, opts) {
    const list = data.bookings || [];
    const groups = [
      { status: "許願待確認", title: "🌟 待確認許願單", hint: "" },
      { status: "待店家確認", title: "✅ 待店家確認", hint: "" },
      { status: "已確認", title: "📋 已確認工作卡", hint: "" }
    ];
    const html = [];
    html.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin:2px 2px 10px;flex-wrap:wrap;gap:6px;">' +
      '  <strong style="font-size:17px;">工作卡／許願單</strong>' +
      '  <span style="display:flex;gap:6px;flex-wrap:wrap;">' +
      '    <button type="button" class="btn btn-primary btn-sm" id="btnQuickBooking">＋ 快速補單</button>' +
      '    <button type="button" class="btn btn-secondary btn-sm" id="btnRevenueStats">💰 營收統計</button>' +
      '    <button type="button" class="btn btn-secondary btn-sm" id="btnBookingSettings">⚙️ 設定</button>' +
      '    <button type="button" class="btn btn-outline btn-sm" id="btnBookingsRefresh">重整</button>' +
      "  </span>" +
      "</div>"
    );
    if (!list.length) {
      html.push('<div class="card" style="text-align:center;"><div class="state-emoji">🎉</div><p class="muted" style="margin:0;">目前沒有許願單或工作卡，可點上方「＋ 快速補單」建立</p></div>');
    }
    groups.forEach(function (g) {
      const items = list.filter(function (b) { return b.status === g.status; });
      if (!items.length) return;
      html.push('<h2 class="card-title" style="margin:12px 2px 6px;">' + g.title + '（' + items.length + "）</h2>");
      if (g.hint) html.push('<p class="field-hint" style="margin:0 2px 8px;">' + api.escapeHtml(g.hint) + "</p>");
      items.forEach(function (b) {
        const id = api.escapeHtml(b.recordId);
        const safeDomId = String(b.recordId || "").replace(/[^A-Za-z0-9_-]/g, "");
        const st = api.escapeHtml(b.status);
        const isConfirmed = b.status === "已確認";
        const wishList = !isConfirmed && Array.isArray(b.wishSlots) && b.wishSlots.length
          ? b.wishSlots
          : (b.date ? [{ date: b.date, time: b.time }] : []);
        html.push('<div class="card" id="bk-' + api.escapeHtml(safeDomId) + '">');
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;">' +
          '  <strong style="font-size:16px;">🐾 ' + api.escapeHtml(b.petName || "") + "・" + api.escapeHtml(b.service || "") + "</strong>" +
          '  <span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">' +
          (b.visitType === "包月" ? '<span class="pill pill-amber">🔄 包月</span>' : "") +
          (isConfirmed ? ('<span class="pill" style="background:' + (b.calendarSynced ? "#e8f5e9;color:#2e7d32" : "#fff3e0;color:#e65100") + ';">' + (b.calendarSynced ? "✅ 已同步日曆" : "⚠️ 未同步日曆") + "</span>") : "") +
          '    <span class="pill">' + id + "</span>" +
          "  </span>" +
          "</div>"
        );
        html.push(
          '<div class="muted" style="margin:4px 0;">' +
          (isConfirmed && b.date ? ('<strong>📅 ' + api.escapeHtml(String(b.date).replace(/-/g, "/") + " " + (b.time || "")) + "</strong>　") : "") +
          api.escapeHtml(b.ownerName || "") + "　" +
          (b.phone ? '<a href="tel:' + api.escapeHtml(b.phone) + '">' + api.escapeHtml(b.phone) + "</a>" : "") +
          (b.groomer ? ("　✂️ " + api.escapeHtml(b.groomer)) : "") +
          "</div>"
        );
        if (b.paymentStatus === "已收款" && b.amount !== null && b.amount !== undefined) {
          html.push(
            '<div style="margin-top:6px;padding:6px 10px;border-radius:8px;background:#f0fdf4;color:#166534;font-size:13px;">' +
            '💰 已結帳：<strong>NT$ ' + Number(b.amount).toLocaleString("en-US") + "</strong>（" + api.escapeHtml(b.paymentMethod || "現金") +
            (b.visitType ? "・" + api.escapeHtml(b.visitType) : "") + "）" +
            (b.addons ? "<br>加購：" + api.escapeHtml(b.addons) : "") +
            "</div>"
          );
        }
        if (b.customerNote) {
          html.push('<div class="notice-banner" style="margin-top:8px;">客人備註：' + api.escapeHtml(b.customerNote) + "</div>");
        }
        if (!isConfirmed && wishList.length) {
          html.push('<div class="pref-box" style="margin-top:8px;"><div style="display:flex;flex-direction:column;gap:6px;">');
          wishList.forEach(function (w, idx) {
            html.push(
              '<button type="button" class="btn btn-green btn-sm" data-wish-confirm="' + id + '" data-bk-st="' + st + '" data-cdate="' + api.escapeHtml(w.date) + '" data-ctime="' + api.escapeHtml(w.time) + '">' +
              "✅ 確認志願 " + (idx + 1) + "：" + api.escapeHtml(String(w.date || "").replace(/-/g, "/") + " " + (w.time || "")) +
              "</button>"
            );
          });
          html.push("</div></div>");
        }
        html.push('<div class="btn-row" style="margin-top:10px;flex-wrap:wrap;">');
        if (isConfirmed) {
          html.push('<button type="button" class="btn btn-secondary btn-sm" data-bk-sync="' + id + '">' + (b.calendarSynced ? "🔄 更新日曆" : "📅 同步至 Google 行事曆") + "</button>");
          html.push('<button type="button" class="btn btn-primary btn-sm" data-bk-checkout="' + id + '">' + (b.paymentStatus === "已收款" ? "✏️ 修改結帳" : "💳 結帳／記帳") + "</button>");
          html.push('<button type="button" class="btn btn-outline btn-sm" data-bk-repeat="' + id + '">🔁 重複補單</button>');
          html.push('<button type="button" class="btn btn-danger btn-sm" data-bk-act="staff_cancel_booking" data-bk-id="' + id + '" data-bk-st="' + st + '">取消預約</button>');
        } else {
          html.push('<button type="button" class="btn btn-outline btn-sm" data-bk-act="staff_confirm_custom" data-bk-id="' + id + '" data-bk-st="' + st + '">改約其他時段</button>');
          html.push('<button type="button" class="btn btn-danger btn-sm" data-bk-act="staff_cancel_booking" data-bk-id="' + id + '" data-bk-st="' + st + '">取消許願單</button>');
        }
        html.push("</div></div>");
      });
    });
    mainEl.innerHTML = html.join("");

    if (opts && opts.focusRecordId) {
      const targetId = "bk-" + String(opts.focusRecordId).replace(/[^A-Za-z0-9_-]/g, "");
      const focusEl = document.getElementById(targetId);
      if (focusEl) {
        focusEl.scrollIntoView({ block: "center" });
        focusEl.classList.add("card-focus");
        setTimeout(function () {
          focusEl.classList.remove("card-focus");
        }, 2000);
      } else {
        api.showToast("這筆預約目前不在待處理清單");
      }
    }

    document.getElementById("btnBookingsRefresh").addEventListener("click", function () { loadBookings(); });
    document.getElementById("btnBookingSettings").addEventListener("click", openBookingSettings);
    document.getElementById("btnQuickBooking").addEventListener("click", function () { openQuickBookingModal(data); });
    document.getElementById("btnRevenueStats").addEventListener("click", function () { loadRevenueStats(); });

    mainEl.querySelectorAll("[data-bk-sync]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const recordId = btn.getAttribute("data-bk-sync");
        btn.disabled = true;
        btn.textContent = "同步中…";
        const res = await api.apiPost("staff_sync_calendar", { recordId: recordId }, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          api.showToast(api.errorText(res && res.error, res && res.message));
          return;
        }
        api.showToast("✅ 已同步至 Google 行事曆！");
        loadBookings();
      });
    });

    mainEl.querySelectorAll("[data-bk-checkout]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const recordId = btn.getAttribute("data-bk-checkout");
        const bk = list.find(function (x) { return x.recordId === recordId; });
        if (bk) openCheckoutModal(bk, data);
      });
    });
    mainEl.querySelectorAll("[data-bk-repeat]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const recordId = btn.getAttribute("data-bk-repeat");
        const bk = list.find(function (x) { return x.recordId === recordId; });
        if (bk) {
          openQuickBookingModal(data, {
            phone: bk.phone || "",
            petName: bk.petName || "",
            service: bk.service || "",
            groomer: bk.groomer || "",
            visitType: bk.visitType || "包月",
            date: shiftIsoDate(bk.date || api.todayIsoTaipei(0), 7),
            time: bk.time || "14:00",
            note: bk.customerNote || ""
          });
        }
      });
    });
    mainEl.querySelectorAll("[data-wish-confirm]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const recordId = btn.getAttribute("data-wish-confirm");
        const expectedStatus = btn.getAttribute("data-bk-st");
        const confirmedDate = btn.getAttribute("data-cdate");
        const confirmedTime = btn.getAttribute("data-ctime");
        btn.disabled = true;
        const res = await api.apiPost("staff_confirm_booking", {
          recordId: recordId,
          expectedStatus: expectedStatus,
          confirmedDate: confirmedDate,
          confirmedTime: confirmedTime
        }, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          api.showToast(api.errorText(res && res.error, res && res.message));
          return;
        }
        api.showToast("✅ 已確認 " + confirmedDate + " " + confirmedTime + "，其餘時段已釋出！");
        loadBookings();
      });
    });
    mainEl.querySelectorAll("[data-bk-act]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const act = btn.getAttribute("data-bk-act");
        const recordId = btn.getAttribute("data-bk-id");
        const expectedStatus = btn.getAttribute("data-bk-st");
        if (act === "staff_confirm_custom") {
          const customSlot = await promptSheet(
            "改約其他時段確認",
            "請輸入與客人敲定的日期與時段（如 2026-12-18 15:00）：",
            { placeholder: "YYYY-MM-DD HH:mm", confirmText: "確認敲定", confirmClass: "btn-green" }
          );
          if (!customSlot) return;
          const parts = customSlot.trim().split(/\s+/);
          btn.disabled = true;
          const res = await api.apiPost("staff_confirm_booking", {
            recordId: recordId,
            expectedStatus: expectedStatus,
            confirmedDate: parts[0] || "",
            confirmedTime: parts[1] || ""
          }, authCtx);
          if (!res || !res.ok) {
            btn.disabled = false;
            api.showToast(api.errorText(res && res.error, res && res.message));
            return;
          }
          api.showToast("✅ 已確認改約時段，原許願時段已全數釋出！");
          loadBookings();
          return;
        }
        const params = { recordId: recordId, expectedStatus: expectedStatus };
        if (act === "staff_cancel_booking") {
          const isConfirmedCancel = expectedStatus === "已確認";
          const reason = await promptSheet(
            isConfirmedCancel ? "取消預約" : "取消許願單",
            isConfirmedCancel ? "確定要取消這筆預約嗎？" : "確定要取消這筆許願單嗎？",
            { placeholder: "原因（選填；僅更新狀態與日曆，不會自動推播 LINE 給客人）", confirmText: "確定取消", confirmClass: "btn-danger" }
          );
          if (reason === null) return;
          params.reason = reason;
        }
        btn.disabled = true;
        const res = await api.apiPost(act, params, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          api.showToast(api.errorText(res && res.error, res && res.message));
          if (res && res.error === "stale") loadBookings();
          return;
        }
        api.showToast("已更新為「" + res.status + "」");
        loadBookings();
      });
    });
  }

  function renderTodayError(res) {
    const msg = api.errorText(res && res.error, res && res.message);
    mainEl.innerHTML =
      '<div class="card">' +
      '  <p class="muted" style="margin:0 0 12px;">' + api.escapeHtml(msg) + "</p>" +
      '  <button type="button" class="btn btn-primary btn-sm" id="btnRetryToday">重新載入</button>' +
      "</div>";
    document.getElementById("btnRetryToday").addEventListener("click", function () {
      loadToday();
    });
  }

  // ---------- 預約設定（訂金、匯款帳號、付款期限、需店家確認、新預約通知） ----------
  async function openBookingSettings() {
    subView = { kind: "booking_settings" };
    setNavActive("bookings");
    renderLoading();
    const res = await api.apiPost("staff_booking_settings", { op: "get" }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      mainEl.innerHTML =
        '<button type="button" class="btn btn-secondary btn-sm" id="btnBsBackErr" style="margin-bottom:10px;">‹ 返回許願單</button>' +
        '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p></div>";
      document.getElementById("btnBsBackErr").addEventListener("click", function () { loadBookings(); });
      return;
    }
    renderBookingSettings(res.settings || {});
  }

  function renderBookingSettings(cur) {
    const defaultBh = {
      "0": [["10:00", "12:30"], ["13:30", "19:00"]],
      "1": [],
      "2": [["10:00", "12:30"], ["13:30", "19:00"]],
      "3": [["10:00", "12:30"], ["13:30", "19:00"]],
      "4": [["10:00", "12:30"], ["13:30", "19:00"]],
      "5": [["10:00", "12:30"], ["13:30", "19:00"]],
      "6": [["10:00", "12:30"], ["13:30", "19:00"]]
    };
    const defaultServices = [
      { name: "基礎洗澡", price: "" },
      { name: "日常洗護", price: "" },
      { name: "全身造型大美容", price: "" },
      { name: "SPA 水療", price: "" },
      { name: "局部修剪", price: "" },
      { name: "剪指甲／清耳朵", price: "" }
    ];
    const cloneBh = function (src) {
      const out = {};
      for (let d = 0; d <= 6; d++) {
        const k = String(d);
        const arr = src && Array.isArray(src[k]) ? src[k] : defaultBh[k];
        out[k] = arr.map(function (w) { return [String(w[0] || "10:00"), String(w[1] || "19:00")]; });
      }
      return out;
    };
    const cloneWd = function (src, bh) {
      const out = {};
      for (let d = 0; d <= 6; d++) {
        const k = String(d);
        if (!bh[k] || !bh[k].length) out[k] = "closed";
        else if (src && src[k] === "booked") out[k] = "booked";
        else out[k] = "open";
      }
      return out;
    };
    const initBh = cloneBh(cur.businessHours);
    const form = {
      deposit: "0",
      deadlineHours: String(cur.deadlineHours || 24),
      bankAccount: "",
      needShopConfirm: true,
      notifyStaff: cur.notifyStaff !== false,
      notifyCustomerOnWishExpire: cur.notifyCustomerOnWishExpire !== false,
      wishExpiredReplyText: String(cur.wishExpiredReplyText || "很可惜這次沒能媒合到合適的時段，希望下次有機會再為您與毛孩服務！\n若之後有其他方便的時間，歡迎隨時再從選單「查空檔」重新許願或直接私訊我們喔 ✨"),
      stepMin: String(cur.stepMin || 60),
      capacity: String(cur.capacity || 2),
      daysAhead: String(cur.daysAhead || 30),
      minNoticeHours: String(cur.minNoticeHours === undefined ? 2 : cur.minNoticeHours),
      businessHours: initBh,
      weeklyDefaults: cloneWd(cur.weeklyDefaults, initBh),
      serviceCatalog: Array.isArray(cur.serviceCatalog) && cur.serviceCatalog.length
        ? cur.serviceCatalog.map(function (s) { return { name: String(s.name || ""), price: String(s.price || "") }; })
        : defaultServices.map(function (s) { return Object.assign({}, s); }),
      addonCatalog: Array.isArray(cur.addonCatalog) && cur.addonCatalog.length
        ? cur.addonCatalog.map(function (s) { return { name: String(s.name || ""), price: String(s.price || "") }; })
        : [{ name: "剃腳底毛", price: "100" }, { name: "拆結", price: "200" }, { name: "藥浴", price: "250" }],
      groomersText: Array.isArray(cur.groomers) && cur.groomers.length ? cur.groomers.join("、") : "沙沙、史丹利",
      paymentMethodsText: Array.isArray(cur.paymentMethods) && cur.paymentMethods.length ? cur.paymentMethods.join("、") : "現金、轉帳、LINE 轉帳",
      medicalTagsText: Array.isArray(cur.medicalTags) && cur.medicalTags.length ? cur.medicalTags.join("、") : "皮膚/耳道、情緒/咬人、過敏/禁藥、特殊照護、其他",
      personalityOptsText: Array.isArray(cur.personalityOptions) && cur.personalityOptions.length ? cur.personalityOptions.join("、") : "親人、親狗、親貓、容易緊張、有攻擊性、不會咬人、會咬人、不會咬貓狗、會咬貓狗、抗拒吹風機",
      healthOptsText: Array.isArray(cur.healthOptions) && cur.healthOptions.length ? cur.healthOptions.join("、") : "狀況良好、心臟病、氣喘、氣管塌陷、癲癇、心絲蟲、手術外傷未癒合、髖關節問題、皮膚敏感／過敏、傳染性疾病、懷孕"
    };
    const yesNo = function (name, val) {
      return '<div class="chips-grid">' +
        '<button type="button" class="chip ' + (val ? "selected" : "") + '" data-bs-yn="' + name + '" data-val="1">是</button>' +
        '<button type="button" class="chip ' + (!val ? "selected" : "") + '" data-bs-yn="' + name + '" data-val="0">否</button>' +
        "</div>";
    };
    const dayOrder = [
      { k: "1", label: "週一" }, { k: "2", label: "週二" }, { k: "3", label: "週三" },
      { k: "4", label: "週四" }, { k: "5", label: "週五" }, { k: "6", label: "週六" }, { k: "0", label: "週日" }
    ];

    mainEl.innerHTML =
      '<button type="button" class="btn btn-secondary btn-sm" id="btnBsBack" style="margin-bottom:10px;">‹ 返回許願單</button>' +
      '<div class="card">' +
      '  <h2 class="card-title">📅 日期開關與貓／狗限制</h2>' +
      '  <button type="button" class="btn btn-primary btn-block" id="btnOpenSlotsEditorFromBs" style="margin-bottom:10px;">🎛️ 用客人空檔介面直接編輯（點格子開關）›</button>' +
      '  <p class="field-hint" style="margin:0 0 10px;">也可以直接在下方快速指定單日或單時段規則：</p>' +
      '  <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">' +
      '    <input class="form-input" id="bsRuleDate" type="date" style="flex:1;" value="' + api.escapeHtml(api.todayIsoTaipei(1)) + '">' +
      '    <select class="form-input" id="bsRuleTime" style="flex:1;">' +
      '      <option value="">整天適用</option>' +
      '      <option value="10:00">10:00 卡片</option><option value="11:00">11:00 卡片</option><option value="12:00">12:00 卡片</option>' +
      '      <option value="13:00">13:00 卡片</option><option value="14:00">14:00 卡片</option><option value="15:00">15:00 卡片</option>' +
      '      <option value="16:00">16:00 卡片</option><option value="17:00">17:00 卡片</option><option value="18:00">18:00 卡片</option>' +
      '    </select>' +
      "  </div>" +
      '  <div class="chips-grid">' +
      '    <button type="button" class="chip chip-sm" data-day-rule="">貓狗皆可</button>' +
      '    <button type="button" class="chip chip-sm" data-day-rule="dog_only">🐶 僅限狗</button>' +
      '    <button type="button" class="chip chip-sm" data-day-rule="cat_only">🐱 僅限貓</button>' +
      '    <button type="button" class="chip chip-sm" data-day-rule="full">🚫 設為滿約</button>' +
      '    <button type="button" class="chip chip-sm" data-day-rule="closed">🛌 關閉公休</button>' +
      "  </div>" +
      "</div>" +
      '<div class="card">' +
      '  <h2 class="card-title">⚙️ 系統參數設定</h2>' +
      '  <div class="form-group">' +
      '    <label class="form-label" for="bsWishMax">許願單最多可選時段數（1～5）</label>' +
      '    <input class="form-input" id="bsWishMax" type="number" inputmode="numeric" min="1" max="5" step="1" value="' + api.escapeHtml(String(cur.wishMax || 3)) + '">' +
      "  </div>" +
      '  <div class="form-group">' +
      '    <label class="form-label">客戶端隱藏消費金額（A 版）</label>' + yesNo("hideAmountForClient", cur.hideAmountForClient !== false) +
      "  </div>" +
      '  <div class="form-group">' +
      '    <label class="form-label">允許客戶在「我的紀錄」自行編修資料</label>' + yesNo("allowClientEdit", cur.allowClientEdit !== false) +
      "  </div>" +
      '  <div class="form-group">' +
      '    <label class="form-label">有新許願單時用 LINE 通知店家嗎？</label>' + yesNo("notifyStaff", form.notifyStaff) +
      "  </div>" +
      '  <div class="form-group">' +
      '    <label class="form-label">許願單過期自動結案時，發 LINE 訊息給客人嗎？</label>' + yesNo("notifyCustomerOnWishExpire", form.notifyCustomerOnWishExpire) +
      "  </div>" +
      '  <div class="form-group" style="margin-bottom:0;">' +
      '    <label class="form-label" for="bsWishExpiredReplyText">許願過期自動結案時，給客人的回覆文字</label>' +
      '    <textarea class="form-textarea" id="bsWishExpiredReplyText" rows="4" maxlength="1000" placeholder="留空則使用系統預設文字">' + api.escapeHtml(form.wishExpiredReplyText) + "</textarea>" +
      '    <div class="field-hint">可於此編輯或直接到試算表「設定」分頁修改 <code>wish_expired_reply_text</code>；若留空則維持系統預設關懷文字。</div>' +
      "  </div>" +
      "</div>" +
      '<div class="card">' +
      '  <h2 class="card-title">🕒 營業時間、公休日與名額</h2>' +
      '  <div class="form-group">' +
      '    <label class="form-label" for="bsStepMin">時段間隔（分鐘）</label>' +
      '    <div class="chips-grid" style="margin-bottom:8px;" id="bsStepChips">' +
      [30, 60, 90, 120].map(function (m) {
        return '<button type="button" class="chip chip-sm ' + (Number(form.stepMin) === m ? "selected" : "") + '" data-step-preset="' + m + '">' + m + " 分鐘</button>";
      }).join("") +
      "    </div>" +
      '    <input class="form-input" id="bsStepMin" type="number" inputmode="numeric" min="15" max="240" step="5" value="' + api.escapeHtml(form.stepMin) + '">' +
      "  </div>" +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
      '    <div class="form-group">' +
      '      <label class="form-label" for="bsCapacity">同時段名額（隻）</label>' +
      '      <input class="form-input" id="bsCapacity" type="number" inputmode="numeric" min="1" max="20" step="1" value="' + api.escapeHtml(form.capacity) + '">' +
      "    </div>" +
      '    <div class="form-group">' +
      '      <label class="form-label" for="bsDaysAhead">開放幾天內預約</label>' +
      '      <input class="form-input" id="bsDaysAhead" type="number" inputmode="numeric" min="1" max="31" step="1" value="' + api.escapeHtml(form.daysAhead) + '">' +
      "    </div>" +
      "  </div>" +
      '  <div class="form-group">' +
      '    <label class="form-label" for="bsMinNotice">最晚提前幾小時預約</label>' +
      '    <input class="form-input" id="bsMinNotice" type="number" inputmode="decimal" min="0" max="72" step="0.5" value="' + api.escapeHtml(form.minNoticeHours) + '">' +
      "  </div>" +
      '  <div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0 8px;">' +
      '    <label class="form-label" style="margin:0;">每週營業與公休日</label>' +
      '    <button type="button" class="btn btn-outline btn-sm" id="btnCopyBhAll">將首個營業日套用到全部</button>' +
      "  </div>" +
      '  <div id="bsBhList"></div>' +
      "</div>" +
      '<div class="card">' +
      '  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '    <h2 class="card-title" style="margin:0;">✂️ 服務項目與價格</h2>' +
      '    <button type="button" class="btn btn-outline btn-sm" id="btnAddSvc">＋ 新增項目</button>' +
      "  </div>" +
      '  <div id="bsSvcList"></div>' +
      "</div>" +
      '<div class="card">' +
      '  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '    <h2 class="card-title" style="margin:0;">➕ 結帳加購子項目</h2>' +
      '    <button type="button" class="btn btn-outline btn-sm" id="btnAddAddon">＋ 新增加購</button>' +
      "  </div>" +
      '  <div id="bsAddonList"></div>' +
      "</div>" +
      '<div class="card">' +
      '  <h2 class="card-title">📋 店內名單設定（試算表同步）</h2>' +
      '  <div class="form-group">' +
      '    <label class="form-label" for="bsGroomers">美容師名單（頓號或逗號分隔）</label>' +
      '    <input class="form-input" id="bsGroomers" type="text" value="' + api.escapeHtml(form.groomersText) + '">' +
      "  </div>" +
      '  <div class="form-group" style="margin-bottom:0;">' +
      '    <label class="form-label" for="bsPayMethods">結帳收款方式（頓號或逗號分隔）</label>' +
      '    <input class="form-input" id="bsPayMethods" type="text" value="' + api.escapeHtml(form.paymentMethodsText) + '">' +
      "  </div>" +
      "</div>" +
      '<button type="button" class="btn btn-primary btn-block" id="btnBsSave" style="margin-bottom:16px;">儲存全部設定</button>';

    const bhListEl = document.getElementById("bsBhList");
    const svcListEl = document.getElementById("bsSvcList");
    const addonListEl = document.getElementById("bsAddonList");

    const captureBhInputs = function () {
      bhListEl.querySelectorAll("[data-bh-day]").forEach(function (row) {
        const k = row.getAttribute("data-bh-day");
        if (!form.businessHours[k] || !form.businessHours[k].length) return;
        const next = [];
        row.querySelectorAll("[data-bh-win]").forEach(function (wEl) {
          const s = wEl.querySelector("[data-bh-start]").value || "10:00";
          const e = wEl.querySelector("[data-bh-end]").value || "19:00";
          next.push([s, e]);
        });
        form.businessHours[k] = next;
      });
    };

    const renderBhList = function () {
      bhListEl.innerHTML = dayOrder.map(function (d) {
        const wins = form.businessHours[d.k] || [];
        const mode = form.weeklyDefaults[d.k] || (wins.length > 0 ? "open" : "closed");
        const isClosed = mode === "closed";
        const isBooked = mode === "booked";
        let winHtml = "";
        if (!isClosed) {
          winHtml = wins.map(function (w, idx) {
            return (
              '<div data-bh-win="' + idx + '" style="display:flex;align-items:center;gap:6px;margin-top:6px;">' +
              '  <input class="form-input" style="padding:6px 8px;flex:1;" type="time" data-bh-start value="' + api.escapeHtml(w[0]) + '">' +
              '  <span>～</span>' +
              '  <input class="form-input" style="padding:6px 8px;flex:1;" type="time" data-bh-end value="' + api.escapeHtml(w[1]) + '">' +
              (idx > 0
                ? '<button type="button" class="btn btn-outline btn-sm" data-bh-delwin="' + d.k + ":" + idx + '">✕</button>'
                : (wins.length === 1
                  ? '<button type="button" class="btn btn-outline btn-sm" data-bh-addwin="' + d.k + '" title="拆兩段（如加午休）">＋午休</button>'
                  : "")) +
              "</div>"
            );
          }).join("");
        }
        const cardBg = isBooked ? "#FFFBEB" : (isClosed ? "#F8F6F2" : "#FFF");
        const cardBorder = isBooked ? "#FCD34D" : "var(--border)";
        return (
          '<div data-bh-day="' + d.k + '" style="border:1px solid ' + cardBorder + ';border-radius:10px;padding:10px;margin-bottom:8px;background:' + cardBg + ';">' +
          '  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">' +
          '    <strong>' + d.label + "</strong>" +
          '    <div style="display:flex;gap:4px;">' +
          '      <button type="button" class="chip chip-sm ' + (mode === "open" ? "selected" : "") + '" data-bh-mode="' + d.k + ':open">營業</button>' +
          '      <button type="button" class="chip chip-sm ' + (mode === "booked" ? "selected" : "") + '" data-bh-mode="' + d.k + ':booked">已預約</button>' +
          '      <button type="button" class="chip chip-sm ' + (mode === "closed" ? "selected" : "") + '" data-bh-mode="' + d.k + ':closed">公休</button>' +
          "    </div>" +
          "  </div>" +
          (isBooked ? '<div class="field-hint" style="margin:6px 0 0;color:#92400E;">預設整天顯示已滿，可再到「編輯客人空檔」個別打開釋出時段</div>' : "") +
          winHtml +
          "</div>"
        );
      }).join("");

      bhListEl.querySelectorAll("[data-bh-mode]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          captureBhInputs();
          const parts = btn.getAttribute("data-bh-mode").split(":");
          const k = parts[0];
          const nextMode = parts[1];
          form.weeklyDefaults[k] = nextMode;
          if (nextMode === "closed") {
            form.businessHours[k] = [];
          } else if (!form.businessHours[k] || !form.businessHours[k].length) {
            let tmpl = null;
            for (let i = 0; i < dayOrder.length; i++) {
              const w = form.businessHours[dayOrder[i].k];
              if (w && w.length) { tmpl = w; break; }
            }
            form.businessHours[k] = tmpl
              ? tmpl.map(function (w) { return [w[0], w[1]]; })
              : [["10:00", "12:30"], ["13:30", "19:00"]];
          }
          renderBhList();
        });
      });
      bhListEl.querySelectorAll("[data-bh-addwin]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          captureBhInputs();
          const k = btn.getAttribute("data-bh-addwin");
          if (form.businessHours[k].length < 4) {
            form.businessHours[k].push(["13:30", "19:00"]);
            renderBhList();
          }
        });
      });
      bhListEl.querySelectorAll("[data-bh-delwin]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          captureBhInputs();
          const parts = btn.getAttribute("data-bh-delwin").split(":");
          const k = parts[0], idx = Number(parts[1]);
          form.businessHours[k].splice(idx, 1);
          renderBhList();
        });
      });
    };

    const captureSvcInputs = function () {
      const next = [];
      svcListEl.querySelectorAll("[data-svc-row]").forEach(function (row) {
        next.push({
          name: row.querySelector("[data-svc-name]").value,
          price: row.querySelector("[data-svc-price]").value
        });
      });
      if (next.length) form.serviceCatalog = next;
    };

    const renderSvcList = function () {
      svcListEl.innerHTML = form.serviceCatalog.map(function (sv, idx) {
        return (
          '<div data-svc-row="' + idx + '" style="border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-bottom:8px;">' +
          '  <div style="display:flex;gap:6px;margin-bottom:6px;">' +
          '    <input class="form-input" style="flex:2;" maxlength="40" placeholder="服務名稱（如：基礎洗澡）" data-svc-name value="' + api.escapeHtml(sv.name) + '">' +
          '    <input class="form-input" style="flex:1;" maxlength="30" placeholder="價格（選填）" data-svc-price value="' + api.escapeHtml(sv.price) + '">' +
          "  </div>" +
          '  <div style="display:flex;justify-content:flex-end;gap:6px;">' +
          (idx > 0 ? '<button type="button" class="btn btn-outline btn-sm" data-svc-up="' + idx + '">↑</button>' : "") +
          (idx < form.serviceCatalog.length - 1 ? '<button type="button" class="btn btn-outline btn-sm" data-svc-down="' + idx + '">↓</button>' : "") +
          (form.serviceCatalog.length > 1 ? '<button type="button" class="btn btn-outline btn-sm" data-svc-del="' + idx + '">刪除</button>' : "") +
          "  </div>" +
          "</div>"
        );
      }).join("");

      svcListEl.querySelectorAll("[data-svc-up]").forEach(function (b) {
        b.addEventListener("click", function () {
          captureSvcInputs();
          const i = Number(b.getAttribute("data-svc-up"));
          const tmp = form.serviceCatalog[i - 1];
          form.serviceCatalog[i - 1] = form.serviceCatalog[i];
          form.serviceCatalog[i] = tmp;
          renderSvcList();
        });
      });
      svcListEl.querySelectorAll("[data-svc-down]").forEach(function (b) {
        b.addEventListener("click", function () {
          captureSvcInputs();
          const i = Number(b.getAttribute("data-svc-down"));
          const tmp = form.serviceCatalog[i + 1];
          form.serviceCatalog[i + 1] = form.serviceCatalog[i];
          form.serviceCatalog[i] = tmp;
          renderSvcList();
        });
      });
      svcListEl.querySelectorAll("[data-svc-del]").forEach(function (b) {
        b.addEventListener("click", function () {
          captureSvcInputs();
          const i = Number(b.getAttribute("data-svc-del"));
          if (form.serviceCatalog.length > 1) {
            form.serviceCatalog.splice(i, 1);
            renderSvcList();
          }
        });
      });
    };

    const captureAddonInputs = function () {
      const next = [];
      addonListEl.querySelectorAll("[data-addon-row]").forEach(function (row) {
        next.push({
          name: row.querySelector("[data-addon-name]").value,
          price: row.querySelector("[data-addon-price]").value
        });
      });
      form.addonCatalog = next;
    };

    const renderAddonList = function () {
      addonListEl.innerHTML = form.addonCatalog.map(function (ad, idx) {
        return (
          '<div data-addon-row="' + idx + '" style="display:flex;gap:6px;margin-bottom:8px;align-items:center;">' +
          '  <input class="form-input" style="flex:2;" maxlength="40" placeholder="加購名稱（如：剃腳底毛）" data-addon-name value="' + api.escapeHtml(ad.name) + '">' +
          '  <input class="form-input" style="flex:1;" maxlength="30" placeholder="金額" data-addon-price value="' + api.escapeHtml(ad.price) + '">' +
          '  <button type="button" class="btn btn-outline btn-sm" data-addon-del="' + idx + '">刪除</button>' +
          "</div>"
        );
      }).join("");
      addonListEl.querySelectorAll("[data-addon-del]").forEach(function (b) {
        b.addEventListener("click", function () {
          captureAddonInputs();
          form.addonCatalog.splice(Number(b.getAttribute("data-addon-del")), 1);
          renderAddonList();
        });
      });
    };

    renderBhList();
    renderSvcList();
    renderAddonList();

    document.getElementById("btnCopyBhAll").addEventListener("click", function () {
      captureBhInputs();
      let src = null;
      for (let i = 0; i < dayOrder.length; i++) {
        const w = form.businessHours[dayOrder[i].k];
        if (w && w.length) { src = w; break; }
      }
      if (!src) return api.showToast("目前沒有營業中的日期可套用");
      dayOrder.forEach(function (d) {
        if (form.businessHours[d.k] && form.businessHours[d.k].length) {
          form.businessHours[d.k] = src.map(function (w) { return [w[0], w[1]]; });
        }
      });
      renderBhList();
      api.showToast("已套用到所有營業日");
    });

    document.getElementById("btnAddSvc").addEventListener("click", function () {
      captureSvcInputs();
      if (form.serviceCatalog.length >= 30) return api.showToast("最多 30 個服務項目");
      form.serviceCatalog.push({ name: "", price: "" });
      renderSvcList();
    });
    document.getElementById("btnAddAddon").addEventListener("click", function () {
      captureAddonInputs();
      if (form.addonCatalog.length >= 40) return api.showToast("最多 40 個加購項目");
      form.addonCatalog.push({ name: "", price: "" });
      renderAddonList();
    });

    const stepInput = document.getElementById("bsStepMin");
    mainEl.querySelectorAll("[data-step-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const v = btn.getAttribute("data-step-preset");
        stepInput.value = v;
        mainEl.querySelectorAll("[data-step-preset]").forEach(function (b) {
          b.classList.toggle("selected", b.getAttribute("data-step-preset") === v);
        });
      });
    });

    document.getElementById("btnOpenSlotsEditorFromBs").addEventListener("click", function () {
      calMode = "slots_editor";
      slotsEditorDate = String((document.getElementById("bsRuleDate") && document.getElementById("bsRuleDate").value) || "").trim();
      loadSlotsEditor();
    });

    mainEl.querySelectorAll("[data-day-rule]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const dt = String(document.getElementById("bsRuleDate").value || "").trim();
        const tm = String((document.getElementById("bsRuleTime") && document.getElementById("bsRuleTime").value) || "").trim();
        const rule = btn.getAttribute("data-day-rule") || "";
        if (!dt) return api.showToast("請選擇日期");
        const res = await api.apiPost("staff_update_day_rule", { date: dt, time: tm, mode: rule === "full" ? "full" : "", petRule: rule === "full" ? "" : rule }, authCtx);
        if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
        const label = rule === "dog_only" ? "僅限狗" : (rule === "cat_only" ? "僅限貓" : (rule === "full" ? "設為滿約" : (rule === "closed" ? "關閉公休" : "貓狗皆可")));
        api.showToast("✅ 已設定 " + dt + (tm ? " " + tm + " 卡片" : " 整天") + "為「" + label + "」");
      });
    });

    mainEl.querySelectorAll("[data-bs-yn]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const name = btn.getAttribute("data-bs-yn");
        form[name] = btn.getAttribute("data-val") === "1";
        mainEl.querySelectorAll('[data-bs-yn="' + name + '"]').forEach(function (b) {
          b.classList.toggle("selected", (b.getAttribute("data-val") === "1") === form[name]);
        });
      });
    });
    document.getElementById("btnBsBack").addEventListener("click", function () { loadBookings(); });

    const saveBtn = document.getElementById("btnBsSave");
    saveBtn.addEventListener("click", async function () {
      captureBhInputs();
      captureSvcInputs();
      captureAddonInputs();
      const deposit = "0";
      const hours = "24";
      const bank = "";
      const stepMin = String(stepInput.value || "").trim();
      const capacity = String(document.getElementById("bsCapacity").value || "").trim();
      const daysAhead = String(document.getElementById("bsDaysAhead").value || "").trim();
      const minNotice = String(document.getElementById("bsMinNotice").value || "").trim();

      if (!/^\d+$/.test(stepMin) || Number(stepMin) < 15 || Number(stepMin) > 240) return api.showToast("時段間隔請填 15～240 分鐘");
      if (!/^\d+$/.test(capacity) || Number(capacity) < 1 || Number(capacity) > 20) return api.showToast("同時段名額請填 1～20 隻");
      if (!/^\d+$/.test(daysAhead) || Number(daysAhead) < 1 || Number(daysAhead) > 31) return api.showToast("開放預約天數請填 1～31 天");
      if (minNotice === "" || isNaN(Number(minNotice)) || Number(minNotice) < 0 || Number(minNotice) > 72) return api.showToast("最晚提前時數請填 0～72 小時");

      for (let i = 0; i < dayOrder.length; i++) {
        const d = dayOrder[i];
        const wins = form.businessHours[d.k] || [];
        for (let j = 0; j < wins.length; j++) {
          if (!wins[j][0] || !wins[j][1] || wins[j][1] <= wins[j][0]) {
            return api.showToast(d.label + " 的結束時間必須晚於開始時間");
          }
        }
      }
      const cleanServices = form.serviceCatalog.map(function (s) {
        return { name: String(s.name || "").trim(), price: String(s.price || "").trim() };
      }).filter(function (s) { return Boolean(s.name); });
      if (!cleanServices.length) return api.showToast("至少要有 1 個服務項目");
      const cleanAddons = form.addonCatalog.map(function (s) {
        return { name: String(s.name || "").trim(), price: String(s.price || "").trim() };
      }).filter(function (s) { return Boolean(s.name); });
      const splitTags = function (id) {
        return String(document.getElementById(id).value || "").split(/[,，、\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
      };
      const cleanGroomers = splitTags("bsGroomers");
      const cleanPayMethods = splitTags("bsPayMethods");

      const wishExpiredReplyText = String((document.getElementById("bsWishExpiredReplyText") && document.getElementById("bsWishExpiredReplyText").value) || "").replace(/\r\n?/g, "\n").trim();
      if (wishExpiredReplyText.length > 1000) return api.showToast("許願過期回覆文字太長了（最多 1000 字）");

      const closedLabels = dayOrder.filter(function (d) { return form.weeklyDefaults[d.k] === "closed" || !(form.businessHours[d.k] || []).length; }).map(function (d) { return d.label; });
      const bookedLabels = dayOrder.filter(function (d) { return form.weeklyDefaults[d.k] === "booked"; }).map(function (d) { return d.label; });
      const ok = await confirmSheet(
        "確認儲存全部設定",
        "預約模式：許願單（免訂金，確認後才鎖定時段）\n" +
        "時段間隔 " + Number(stepMin) + " 分、同時段名額 " + Number(capacity) + " 隻、開放 " + Number(daysAhead) + " 天\n" +
        "公休日：" + (closedLabels.length ? closedLabels.join("、") : "無") + "\n" +
        (bookedLabels.length ? ("預設已預約：" + bookedLabels.join("、") + "\n") : "") +
        "服務項目：共 " + cleanServices.length + " 項",
        { confirmText: "儲存" }
      );
      if (!ok) return;
      saveBtn.disabled = true;
      saveBtn.textContent = "儲存中…";
      const res = await api.apiPost("staff_booking_settings", {
        op: "save",
        settings: {
          deposit: deposit, deadlineHours: hours, bankAccount: bank,
          needShopConfirm: form.needShopConfirm, notifyStaff: form.notifyStaff,
          notifyCustomerOnWishExpire: form.notifyCustomerOnWishExpire,
          wishExpiredReplyText: wishExpiredReplyText,
          stepMin: Number(stepMin), capacity: Number(capacity),
          daysAhead: Number(daysAhead), minNoticeHours: Number(minNotice),
          businessHours: form.businessHours, weeklyDefaults: form.weeklyDefaults, serviceCatalog: cleanServices,
          addonCatalog: cleanAddons, groomers: cleanGroomers,
          paymentMethods: cleanPayMethods
        }
      }, authCtx);
      if (!res || !res.ok) {
        saveBtn.disabled = false;
        saveBtn.textContent = "儲存全部設定";
        api.showToast(api.errorText(res && res.error, res && res.message));
        return;
      }
      api.showToast("✅ 全部設定已儲存");
      renderBookingSettings(res.settings || {});
    });
  }

  // ---------- 今日客人 ----------
  async function loadToday() {
    subView = null;
    setNavActive("today");
    renderLoading();
    const res = await api.apiPost("staff_today", { date: todayDate }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      renderTodayError(res);
      return;
    }
    renderToday(res);
  }

  function renderToday(data) {
    const events = data.events || [];
    const html = [];
    html.push(
      '<div class="card">' +
      '  <div style="display:flex;gap:8px;align-items:center;">' +
      '    <button type="button" class="btn btn-secondary btn-sm" id="btnPrevDay">‹ 前一天</button>' +
      '    <input type="date" class="form-input" id="inTodayDate" style="min-height:38px;text-align:center;flex:1;" value="' + api.escapeHtml(todayDate) + '">' +
      '    <button type="button" class="btn btn-secondary btn-sm" id="btnNextDay">後一天 ›</button>' +
      "  </div>" +
      "</div>"
    );

    if (!data.calendarConfigured && !api.isMockMode()) {
      html.push('<div class="notice-banner">還沒有設定「預約寫入」日曆，目前無法讀取 Google 行事曆預約。請到「🗓️ 行事曆 → ⚙️ 日曆來源」新增，或在試算表「日曆來源」分頁填寫。</div>');
    } else if (events.length === 0) {
      html.push('<div class="card" style="text-align:center;padding:28px 12px;"><div style="font-size:32px;">☕</div><p class="muted" style="margin:6px 0 0;">這天日曆沒有預約行程</p></div>');
    } else {
      events.forEach(function (ev) {
        const c = ev.customer;
        const timeStr = ev.isAllDay ? "全天" : (ev.startTime + "–" + ev.endTime);
        const matchLabel =
          ev.matchType === "phone" ? '<span class="pill pill-green">已對上</span>' :
          ev.matchType === "fuzzy_single" ? '<span class="pill pill-amber">名字比對</span>' :
          ev.matchType === "fuzzy_multiple" ? '<span class="pill pill-amber">多位同名</span>' :
          '<span class="pill pill-red">未對應</span>';

        html.push('<div class="card">');
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">' +
          '  <strong>⏰ ' + api.escapeHtml(timeStr) + "｜" + api.escapeHtml(ev.title || "(無標題)") + "</strong>" +
          "  " + matchLabel +
          "</div>"
        );

        if (c) {
          if (c.alert) {
            html.push('<div class="alert-box" style="margin-bottom:8px;"><div class="alert-box-body">⚠️ ' + api.escapeHtml(c.alert) + "</div></div>");
          }
          if (c.hasPendingBind) {
            html.push('<div class="pill pill-red" style="margin-bottom:8px;">有待確認 LINE 綁定項目</div>');
          }
          html.push(
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
            '  <span>👤 <strong>' + api.escapeHtml(c.name) + '</strong>（<a href="tel:' + api.escapeHtml(c.phone) + '">' + api.escapeHtml(c.phone) + "</a>）</span>" +
            '  <button type="button" class="btn btn-outline btn-sm" data-open-cust="' + api.escapeHtml(c.phone) + '">顧客卡 ›</button>' +
            "</div>"
          );
          if (c.pets && c.pets.length) {
            html.push('<div class="chips-grid">');
            c.pets.forEach(function (p) {
              const hasNote = Boolean(p.groomingNote);
              html.push(
                '<button type="button" class="chip chip-sm" data-open-pet="' + api.escapeHtml(p.petId) + '" data-from-phone="' + api.escapeHtml(c.phone) + '">' +
                (hasNote ? "⚠️ " : "🐾 ") + api.escapeHtml(p.name) +
                "</button>"
              );
            });
            html.push("</div>");
          }
        } else {
          html.push(
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '  <span class="muted">找不到對應顧客資料</span>' +
            '  <button type="button" class="btn btn-primary btn-sm" data-link-event="' + api.escapeHtml(ev.eventId) + '" data-event-title="' + api.escapeHtml(ev.title) + '">指定顧客</button>' +
            "</div>"
          );
        }
        html.push("</div>");
      });
    }

    mainEl.innerHTML = html.join("");
    document.getElementById("btnPrevDay").addEventListener("click", function () {
      todayDate = shiftIsoDate(todayDate, -1);
      loadToday();
    });
    document.getElementById("btnNextDay").addEventListener("click", function () {
      todayDate = shiftIsoDate(todayDate, 1);
      loadToday();
    });
    document.getElementById("inTodayDate").addEventListener("change", function (e) {
      if (e.target.value) {
        todayDate = e.target.value;
        loadToday();
      }
    });

    mainEl.querySelectorAll("[data-open-cust]").forEach(function (btn) {
      btn.addEventListener("click", function () { openCustomerCard(btn.getAttribute("data-open-cust")); });
    });
    mainEl.querySelectorAll("[data-open-pet]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openPetPage(btn.getAttribute("data-open-pet"), btn.getAttribute("data-from-phone"));
      });
    });
    mainEl.querySelectorAll("[data-link-event]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const evId = btn.getAttribute("data-link-event");
        const evObj = events.find(function (x) { return x.eventId === evId; });
        openLinkEventModal(evObj || { eventId: evId, title: btn.getAttribute("data-event-title"), candidates: [] });
      });
    });
  }

  function openLinkEventModal(ev) {
    openSheetModal("將日曆行程指定給顧客", function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<p class="muted" style="margin:0 0 10px;">行程：<strong>' + api.escapeHtml(ev.title || "") + "</strong></p>" +
        (ev.candidates && ev.candidates.length
          ? '<div class="form-group"><label class="form-label">可能符合的顧客</label><div class="chips-grid" id="candChips">' +
            ev.candidates.map(function (c) {
              return '<button type="button" class="chip chip-sm" data-cand-phone="' + api.escapeHtml(c.phone) + '">' + api.escapeHtml(c.name) + "（" + api.escapeHtml(c.phone) + "）</button>";
            }).join("") +
            "</div></div>"
          : "") +
        '<div class="form-group">' +
        '  <label class="form-label">搜尋毛孩名字、LINE 名稱、飼主或手機末三碼</label>' +
        '  <div style="display:flex;gap:8px;">' +
        '    <input class="form-input" id="inLinkSearch" placeholder="輸入毛孩名、LINE 名稱或末三碼">' +
        '    <button type="button" class="btn btn-secondary" id="btnLinkSearch">查</button>' +
        "  </div>" +
        "</div>" +
        '<div id="linkSearchResults"></div>';

      async function assignPhone(phone) {
        const res = await api.apiPost("staff_link_event", { eventId: ev.eventId, phone: phone }, authCtx);
        if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
        api.showToast("已指定給 " + (res.customerName || phone));
        closeFn();
        loadToday();
      }

      bodyEl.querySelectorAll("[data-cand-phone]").forEach(function (b) {
        b.addEventListener("click", function () { assignPhone(b.getAttribute("data-cand-phone")); });
      });

      document.getElementById("btnLinkSearch").addEventListener("click", async function () {
        const kw = document.getElementById("inLinkSearch").value.trim();
        const res = await api.apiPost("staff_search", { keyword: kw }, authCtx);
        const box = document.getElementById("linkSearchResults");
        if (!res || !res.ok) {
          box.innerHTML = '<p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p>";
          return;
        }
        if (!res.customers || res.customers.length === 0) {
          box.innerHTML = '<p class="muted">找不到符合的顧客</p>';
          return;
        }
        box.innerHTML = res.customers.map(function (c) {
          const petNames = (c.pets || []).map(function (p) { return p.name; }).filter(Boolean).join("、");
          const linePill = formatLineDisplayPill(c);
          return (
            '<div class="card" style="padding:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '  <div>' +
            '    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><strong>' + api.escapeHtml(c.name) + "</strong>" + linePill + "</div>" +
            '    <div class="muted" style="font-size:13px;">📞 ' + formatPhoneLast3Html(c.phone) + (petNames ? ("｜🐾 " + api.escapeHtml(petNames)) : "") + "</div>" +
            "  </div>" +
            '  <button type="button" class="btn btn-primary btn-sm" data-assign-phone="' + api.escapeHtml(c.phone) + '">選擇</button>' +
            "</div>"
          );
        }).join("");
        box.querySelectorAll("[data-assign-phone]").forEach(function (b) {
          b.addEventListener("click", function () { assignPhone(b.getAttribute("data-assign-phone")); });
        });
      });
    });
  }

  // ---------- 搜尋 ----------
  async function loadSearch() {
    subView = null;
    setNavActive("search");
    renderSearchShell([]);
    await runSearch();
  }

  function renderSearchShell(customers, loading, total) {
    const html = [];
    html.push(
      '<div class="card">' +
      '  <div style="display:flex;gap:8px;margin-bottom:8px;">' +
      '    <input class="form-input" id="inStaffKeyword" placeholder="搜尋毛孩名字、LINE 名稱、飼主或手機末三碼" value="' + api.escapeHtml(searchKeyword) + '">' +
      '    <button type="button" class="btn btn-primary" id="btnDoSearch">搜尋</button>' +
      "  </div>" +
      '  <button type="button" class="btn btn-outline btn-sm btn-block" id="btnViewFamilies">👨‍👩‍👧‍👦 查看「家庭 ↔ 毛孩」雙向清單（B 版內部備註）</button>' +
      "</div>"
    );
    if (loading) {
      html.push('<div class="skeleton"></div>');
    } else if (!customers || customers.length === 0) {
      html.push('<div class="card" style="text-align:center;padding:24px 12px;"><p class="muted" style="margin:0;">找不到符合的顧客，請確認毛孩名字、LINE 名稱或手機末三碼喔！</p></div>');
    } else {
      if (total > customers.length) {
        html.push('<p class="muted" style="margin:0 0 8px;">僅顯示前 ' + customers.length + " 筆（共 " + total + " 筆），建議輸入更精確關鍵字。</p>");
      }
      const kwNorm = searchKeyword.trim().toLowerCase();
      customers.forEach(function (c) {
        const linePill = formatLineDisplayPill(c);
        html.push('<div class="card">');
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;">' +
          '  <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' + (c.hasAlert ? '<span class="pill pill-red">警示</span>' : "") + "<strong>" + api.escapeHtml(c.name) + "</strong>" + linePill + "</span>" +
          '  <button type="button" class="btn btn-outline btn-sm" data-open-cust="' + api.escapeHtml(c.phone) + '">顧客卡 ›</button>' +
          "</div>" +
          '<div class="muted" style="margin-bottom:8px;">📞 ' + formatPhoneLast3Html(c.phone) + "</div>"
        );
        if (c.pets && c.pets.length) {
          const sortedPets = kwNorm ? c.pets.slice().sort(function (a, b) {
            const ah = String(a.name || "").toLowerCase().includes(kwNorm) ? 0 : 1;
            const bh = String(b.name || "").toLowerCase().includes(kwNorm) ? 0 : 1;
            return ah - bh;
          }) : c.pets;
          html.push('<div class="chips-grid">');
          sortedPets.forEach(function (p) {
            const petHit = kwNorm && String(p.name || "").toLowerCase().includes(kwNorm);
            html.push(
              '<button type="button" class="chip chip-sm' + (petHit ? " selected" : "") + '" data-open-pet="' + api.escapeHtml(p.petId) + '" data-from-phone="' + api.escapeHtml(c.phone) + '">' +
              "🐾 " + api.escapeHtml(p.name) + (p.breed ? "（" + api.escapeHtml(p.breed) + "）" : "") +
              "</button>"
            );
          });
          html.push("</div>");
        }
        html.push("</div>");
      });
    }
    mainEl.innerHTML = html.join("");

    const kwIn = document.getElementById("inStaffKeyword");
    const doSearch = function () {
      searchKeyword = kwIn.value.trim();
      runSearch();
    };
    document.getElementById("btnDoSearch").addEventListener("click", doSearch);
    kwIn.addEventListener("keydown", function (e) {
      if (e.key === "Enter") doSearch();
    });
    mainEl.querySelectorAll("[data-open-cust]").forEach(function (b) {
      b.addEventListener("click", function () { openCustomerCard(b.getAttribute("data-open-cust")); });
    });
    mainEl.querySelectorAll("[data-open-pet]").forEach(function (b) {
      b.addEventListener("click", function () { openPetPage(b.getAttribute("data-open-pet"), b.getAttribute("data-from-phone")); });
    });
    const famBtn = document.getElementById("btnViewFamilies");
    if (famBtn) {
      famBtn.addEventListener("click", openFamilyDirectory);
    }
  }

  async function openFamilyDirectory() {
    renderLoading();
    const res = await api.apiPost("staff_family_list", {}, authCtx);
    if (!res || !res.ok) {
      api.showToast(api.errorText(res && res.error, res && res.message));
      return loadSearch();
    }
    const families = res.families || [];
    const html = [
      '<button type="button" class="btn btn-secondary btn-sm" id="btnFamBack" style="margin-bottom:10px;">‹ 返回顧客查詢</button>'
    ];
    families.forEach(function (f) {
      html.push('<div class="card">');
      html.push('<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><strong>👨‍👩‍👧‍👦 ' + api.escapeHtml(f.primaryOwner) + ' 家庭</strong><span class="pill">' + api.escapeHtml(f.familyId) + '</span></div>');
      html.push('<div class="muted" style="margin-bottom:6px;">📞 ' + api.escapeHtml(f.phone) + '｜已綁定帳號：' + api.escapeHtml((f.members || []).join("、")) + '</div>');
      (f.pets || []).forEach(function (p) {
        html.push(
          '<div class="pref-box" style="margin-top:6px;">' +
          '  <div style="display:flex;justify-content:space-between;"><strong>🐾 ' + api.escapeHtml(p.name) + '（' + api.escapeHtml(p.species) + '・' + api.escapeHtml(p.breed) + '）</strong><span class="pill pill-amber">內部評分 ' + api.escapeHtml(p.score || "—") + '</span></div>' +
          (p.internalNote ? '<div class="muted" style="font-size:13px;margin-top:4px;">內部備註：' + api.escapeHtml(p.internalNote) + '</div>' : '') +
          '</div>'
        );
      });
      html.push('</div>');
    });
    mainEl.innerHTML = html.join("");
    document.getElementById("btnFamBack").addEventListener("click", loadSearch);
  }

  async function runSearch() {
    renderSearchShell([], true, 0);
    const res = await api.apiPost("staff_search", { keyword: searchKeyword }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      api.showToast(api.errorText(res && res.error, res && res.message));
      renderSearchShell([], false, 0);
      return;
    }
    renderSearchShell(res.customers || [], false, res.total || 0);
  }

  // ---------- 顧客卡 ----------
  async function openCustomerCard(phone) {
    subView = { kind: "customer", phone: phone };
    setNavActive(activeTab);
    renderLoading();
    const res = await api.apiPost("staff_customer", { phone: phone }, authCtx);
    if (!res || !res.ok) {
      api.showToast(api.errorText(res && res.error, res && res.message));
      return loadToday();
    }
    renderCustomerCard(res);
  }

  function renderCustomerCard(data) {
    const c = data.customer || {};
    const pets = data.pets || [];
    const pendingItems = data.pendingItems || [];
    const html = [];

    html.push('<button type="button" class="btn btn-secondary btn-sm" id="btnCustBack" style="margin-bottom:10px;">← 返回</button>');

    // 置頂紅字注意事項
    if (c.alert) {
      html.push(
        '<div class="alert-box">' +
        '  <div class="alert-box-title"><span>🚨 顧客注意事項（不顯示於客人端）</span><span style="display:flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" data-edit-cust-note="注意事項">✏️ 編輯</button><button type="button" class="btn btn-danger btn-sm" data-add-cust-note="注意事項">＋新增</button></span></div>' +
        '  <div class="alert-box-body" style="white-space:pre-line;">' + api.escapeHtml(c.alert) + "</div>" +
        "</div>"
      );
    } else {
      html.push(
        '<div class="pref-box" style="display:flex;justify-content:space-between;align-items:center;">' +
        '  <span class="muted">尚無顧客注意事項</span>' +
        '  <button type="button" class="btn btn-outline btn-sm" data-add-cust-note="注意事項">＋ 新增注意事項</button>' +
        "</div>"
      );
    }

    html.push('<div class="card">');
    html.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '  <h2 class="card-title" style="margin:0;">👤 ' + api.escapeHtml(c.name) + "</h2>" +
      '  <a class="btn btn-green btn-sm" href="tel:' + api.escapeHtml(c.phone) + '">📞 一鍵撥號</a>' +
      "</div>"
    );
    html.push(
      '<div class="summary-row"><span class="summary-k">電話</span><span class="summary-v">' + formatPhoneLast3Html(c.phone) + "</span></div>" +
      (c.lineDisplayName ? '<div class="summary-row"><span class="summary-k">LINE 顯示名稱</span><span class="summary-v">' + api.escapeHtml(c.lineDisplayName) + "</span></div>" : "") +
      '<div class="summary-row"><span class="summary-k">LINE 綁定</span><span class="summary-v">' + (c.lineUserId ? '<span class="pill pill-green">已綁定</span>' : '<span class="pill pill-amber">未綁定</span>') + "</span></div>" +
      '<div class="summary-row"><span class="summary-k">偏好</span><span class="summary-v" style="white-space:pre-line;">' + api.escapeHtml(c.preference || "無") + "</span></div>" +
      '<div class="summary-row"><span class="summary-k">飼主備註</span><span class="summary-v" style="white-space:pre-line;">' + api.escapeHtml(c.note || "無") + "</span></div>" +
      '<div class="summary-row"><span class="summary-k">管理者備註</span><span class="summary-v" style="white-space:pre-line;">' + api.escapeHtml(c.staffNote || "無") + "</span></div>"
    );
    html.push(
      '<div class="btn-row" style="margin-top:10px;flex-wrap:wrap;">' +
      '  <button type="button" class="btn btn-secondary btn-sm" data-add-cust-note="偏好">＋ 偏好</button>' +
      (c.preference ? '  <button type="button" class="btn btn-outline btn-sm" data-edit-cust-note="偏好">✏️ 編輯偏好</button>' : "") +
      '  <button type="button" class="btn btn-secondary btn-sm" data-add-cust-note="管理者備註">＋ 管理者備註</button>' +
      (c.staffNote ? '  <button type="button" class="btn btn-outline btn-sm" data-edit-cust-note="管理者備註">✏️ 編輯管理者備註</button>' : "") +
      "</div>"
    );
    html.push("</div>");

    if (pendingItems.length > 0) {
      html.push('<div class="notice-banner">⚠️ 這位顧客目前有 ' + pendingItems.length + ' 筆待確認對應，請至「待確認」分頁處理。</div>');
    }

    html.push('<div class="card"><h3 class="card-title">🐾 名下毛孩（' + pets.length + "）</h3>");
    if (pets.length === 0) {
      html.push('<p class="muted" style="margin:0;">尚無寵物資料</p>');
    } else {
      pets.forEach(function (p) {
        html.push(
          '<div class="card" style="cursor:pointer;margin-bottom:8px;" data-open-pet="' + api.escapeHtml(p.petId) + '">' +
          '  <div style="display:flex;justify-content:space-between;align-items:center;">' +
          '    <strong>' + (p.groomingNote ? "⚠️ " : "🐾 ") + api.escapeHtml(p.name) + "</strong>" +
          '    <span class="pill">' + api.escapeHtml(p.species || "") + (p.breed ? "・" + api.escapeHtml(p.breed) : "") + "</span>" +
          "  </div>" +
          '  <div class="muted" style="margin-top:4px;">來店 ' + api.escapeHtml(p.visitCount || 0) + " 次" + (p.lastVisitDate ? ("｜上次 " + api.escapeHtml(p.lastVisitDate)) : "") + "</div>" +
          "</div>"
        );
      });
    }
    html.push("</div>");

    mainEl.innerHTML = html.join("");
    document.getElementById("btnCustBack").addEventListener("click", function () {
      if (activeTab === "search") loadSearch();
      else if (activeTab === "pending") loadPending();
      else if (activeTab === "bookings") loadBookings();
      else if (activeTab === "calendar") loadCalendar();
      else loadToday();
    });
    mainEl.querySelectorAll("[data-add-cust-note]").forEach(function (b) {
      b.addEventListener("click", function () {
        openAddNoteModal("顧客" + b.getAttribute("data-add-cust-note"), function (text) {
          return api.apiPost("staff_add_customer_note", { phone: c.phone, field: b.getAttribute("data-add-cust-note"), note: text }, authCtx);
        }, function () { openCustomerCard(c.phone); });
      });
    });
    mainEl.querySelectorAll("[data-edit-cust-note]").forEach(function (b) {
      b.addEventListener("click", function () {
        const fld = b.getAttribute("data-edit-cust-note");
        const curVal = fld === "注意事項" ? (c.alert || "") : (fld === "偏好" ? (c.preference || "") : (c.staffNote || ""));
        openEditNoteModal("顧客" + fld, curVal, function (val) {
          return api.apiPost("staff_set_customer_note", { phone: c.phone, field: fld, value: val }, authCtx);
        }, function () { openCustomerCard(c.phone); });
      });
    });
    mainEl.querySelectorAll("[data-open-pet]").forEach(function (card) {
      card.addEventListener("click", function () {
        openPetPage(card.getAttribute("data-open-pet"), c.phone);
      });
    });
  }

  // ---------- 寵物頁 ----------
  async function openPetPage(petId, backPhone) {
    subView = { kind: "pet", petId: petId, backPhone: backPhone };
    setNavActive(activeTab);
    renderLoading();
    const res = await api.apiPost("staff_pet", { petId: petId }, authCtx);
    if (!res || !res.ok) {
      api.showToast(api.errorText(res && res.error, res && res.message));
      return loadToday();
    }
    renderPetPage(res, backPhone);
  }

  function renderPetPage(data, backPhone) {
    const pet = data.pet || {};
    const cust = data.customer || {};
    const stats = data.stats || {};
    const records = data.records || [];
    const html = [];

    html.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
      '  <button type="button" class="btn btn-secondary btn-sm" id="btnPetBack">← 返回</button>' +
      (cust.phone ? '<button type="button" class="btn btn-outline btn-sm" id="btnPetToCust">👤 ' + api.escapeHtml(cust.name || "顧客卡") + "</button>" : "") +
      "</div>"
    );

    if (pet.groomingNote) {
      html.push(
        '<div class="alert-box">' +
        '  <div class="alert-box-title"><span>🚨 美容筆記（內部警示）</span><span style="display:flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" id="btnEditPetNote">✏️ 編輯</button><button type="button" class="btn btn-danger btn-sm" id="btnAddPetNote">＋新增</button></span></div>' +
        '  <div class="alert-box-body" style="white-space:pre-line;">' + api.escapeHtml(pet.groomingNote) + "</div>" +
        "</div>"
      );
    } else {
      html.push(
        '<div class="pref-box" style="display:flex;justify-content:space-between;align-items:center;">' +
        '  <span class="muted">尚無美容筆記</span>' +
        '  <button type="button" class="btn btn-outline btn-sm" id="btnAddPetNote">＋ 新增美容筆記</button>' +
        "</div>"
      );
    }

    html.push('<div class="card">');
    html.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '  <h2 class="card-title" style="margin:0;">🐾 ' + api.escapeHtml(pet.name) + "</h2>" +
      '  <span class="pill">' + api.escapeHtml(pet.species || "") + (pet.breed ? "・" + api.escapeHtml(pet.breed) : "") + "</span>" +
      "</div>" +
      '<div class="muted" style="margin-bottom:10px;">' +
      [pet.size, pet.weight ? (pet.weight + " kg") : "", pet.age].filter(Boolean).join("｜") +
      "</div>" +
      (pet.personality ? '<div style="font-size:13.5px;margin-bottom:4px;"><strong>個性：</strong>' + api.escapeHtml(pet.personality) + "</div>" : "") +
      (pet.healthNote ? '<div style="font-size:13.5px;"><strong>健康：</strong>' + api.escapeHtml(pet.healthNote) + "</div>" : "")
    );
    html.push("</div>");

    html.push('<div class="stats-grid">');
    html.push(statTile("來店次數", (stats.visitCount || 0) + " 次"));
    html.push(statTile("上次來店", stats.lastVisitDate || "—"));
    html.push(statTile("平均間隔", stats.avgIntervalDays ? (stats.avgIntervalDays + " 天") : "—"));
    html.push(statTile("累計消費", "NT$ " + Number(stats.totalSpent || 0).toLocaleString("en-US")));
    html.push("</div>");
    html.push('<div class="notice-banner" style="display:flex;justify-content:space-between;"><span>建議下次預約日期</span><strong>' + api.escapeHtml(stats.nextSuggestedDate || "—") + "</strong></div>");

    const medList = data.medicalRecords || [];
    html.push('<div class="card" style="margin-top:10px;">');
    html.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '  <h2 class="card-title" style="margin:0;">🩺 毛孩病歷紀錄（' + medList.length + '）</h2>' +
      '  <button type="button" class="btn btn-secondary btn-sm" id="btnAddMedical">＋ 新增病歷／補登</button>' +
      "</div>"
    );
    if (!medList.length) {
      html.push('<p class="muted" style="margin:0;">尚無病歷紀錄，到店服務時可隨時新增或補登舊紀錄。</p>');
    } else {
      medList.forEach(function (m) {
        html.push(
          '<div style="border-left:3px solid var(--brown);padding:6px 10px;margin-bottom:8px;background:#faf7f2;border-radius:0 8px 8px 0;">' +
          '  <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;margin-bottom:4px;">' +
          '    <span><strong>' + api.escapeHtml(m.eventDate || "") + '</strong> <span class="pill" style="font-size:11px;">' + api.escapeHtml(m.tag || "其他") + "</span></span>" +
          '    <span class="muted">' + api.escapeHtml(m.recorder || "") + (m.source === "補登舊紀錄" ? "（補登）" : "") + "</span>" +
          "  </div>" +
          '  <div style="font-size:14px;">' + api.escapeHtml(m.content || "") + "</div>" +
          "</div>"
        );
      });
    }
    html.push("</div>");

    html.push('<button type="button" class="btn btn-primary btn-block" id="btnNewRecord" style="margin-bottom:12px;">＋ 新增本次美容紀錄</button>');

    if (records.length === 0) {
      html.push('<div class="card"><p class="muted" style="text-align:center;margin:0;">尚無美容紀錄</p></div>');
    } else {
      records.forEach(function (rec) {
        const recTitle = rec.date
          ? ("📅 " + api.escapeHtml(rec.date) + (rec.time ? " " + api.escapeHtml(rec.time) : ""))
          : "📝 顧客資料建檔";
        html.push('<div class="card">');
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
          "  <strong>" + recTitle + "</strong>" +
          '  <button type="button" class="btn btn-secondary btn-sm" data-edit-rec="' + api.escapeHtml(rec.recordId) + '">編輯</button>' +
          "</div>" +
          '<div style="font-size:14px;">' +
          "  <div><strong>服務：</strong>" + api.escapeHtml(rec.service || "—") + "</div>" +
          (rec.groomingStyle ? "  <div><strong>造型：</strong>" + api.escapeHtml(rec.groomingStyle) + "</div>" : "") +
          (rec.blade ? "  <div><strong>刀頭：</strong>" + api.escapeHtml(rec.blade) + "</div>" : "") +
          (rec.behavior ? "  <div><strong>行為：</strong>" + api.escapeHtml(rec.behavior) + "</div>" : "") +
          (rec.staffNote ? "  <div><strong>店家備註：</strong>" + api.escapeHtml(rec.staffNote) + "</div>" : "") +
          "  <div><strong>金額／狀態：</strong>" + (rec.amount !== null ? ("NT$ " + rec.amount) : "—") + "（" + api.escapeHtml(rec.paymentStatus || "未收款") + "）</div>" +
          "</div>" +
          '<div class="btn-row" style="margin-top:8px;">' +
          (rec.customerSheetId ? '<button type="button" class="btn btn-outline btn-sm" data-staff-doc="customer_sheet" data-doc-id="' + api.escapeHtml(rec.customerSheetId) + '">📄 顧客單</button>' : "") +
          (rec.receiptNo ? '<button type="button" class="btn btn-outline btn-sm" data-staff-doc="receipt" data-doc-id="' + api.escapeHtml(rec.receiptNo) + '">🧾 收據</button>' : "") +
          "</div>"
        );
        html.push("</div>");
      });
    }

    mainEl.innerHTML = html.join("");
    document.getElementById("btnPetBack").addEventListener("click", function () {
      if (backPhone || cust.phone) openCustomerCard(backPhone || cust.phone);
      else loadToday();
    });
    const toCust = document.getElementById("btnPetToCust");
    if (toCust) toCust.addEventListener("click", function () { openCustomerCard(cust.phone); });

    const editPetNoteBtn = document.getElementById("btnEditPetNote");
    if (editPetNoteBtn) {
      editPetNoteBtn.addEventListener("click", function () {
        openEditNoteModal("寵物美容筆記", pet.groomingNote || "", function (val) {
          return api.apiPost("staff_set_pet_note", { petId: pet.petId, value: val }, authCtx);
        }, function () { openPetPage(pet.petId, backPhone); });
      });
    }

    document.getElementById("btnAddPetNote").addEventListener("click", function () {
      openAddNoteModal("寵物美容筆記（置頂紅字）", function (text) {
        return api.apiPost("staff_add_pet_note", { petId: pet.petId, note: text }, authCtx);
      }, function () { openPetPage(pet.petId, backPhone); });
    });

    document.getElementById("btnAddMedical").addEventListener("click", function () {
      openAddMedicalModal(pet, data.medicalTags || ["皮膚/耳道", "情緒/咬人", "過敏/禁藥", "特殊照護", "其他"], data.groomers || ["沙沙", "史丹利"], function () {
        openPetPage(pet.petId, backPhone);
      });
    });

    document.getElementById("btnNewRecord").addEventListener("click", function () {
      openEditRecordModal(pet.petId, null, function () { openPetPage(pet.petId, backPhone); });
    });

    mainEl.querySelectorAll("[data-edit-rec]").forEach(function (b) {
      b.addEventListener("click", function () {
        const recId = b.getAttribute("data-edit-rec");
        const found = records.find(function (r) { return r.recordId === recId; });
        openEditRecordModal(pet.petId, found, function () { openPetPage(pet.petId, backPhone); });
      });
    });

    mainEl.querySelectorAll("[data-staff-doc]").forEach(function (b) {
      b.addEventListener("click", async function () {
        const type = b.getAttribute("data-staff-doc");
        const id = b.getAttribute("data-doc-id");
        const res = await api.apiPost("get_document", { type: type, id: id }, authCtx);
        if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
        viewer.openPdfModal({ title: id, filename: res.filename || (id + ".pdf"), base64: res.base64 });
      });
    });
  }

  function statTile(label, value) {
    return '<div class="stat-tile"><div class="stat-label">' + api.escapeHtml(label) + '</div><div class="stat-value">' + api.escapeHtml(value) + "</div></div>";
  }

  function openAddNoteModal(title, submitFn, onDone) {
    openSheetModal("新增" + title, function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<div class="form-group">' +
        '  <textarea class="form-textarea" id="inNoteContent" placeholder="輸入注意事項或紀錄（將自動附上日期與您的名字）…"></textarea>' +
        "</div>" +
        '<button type="button" class="btn btn-primary btn-block" id="btnSaveNote">儲存</button>';
      let saving = false;
      const saveBtn = document.getElementById("btnSaveNote");
      saveBtn.addEventListener("click", async function () {
        if (saving) return;
        const txt = document.getElementById("inNoteContent").value.trim();
        if (!txt) return api.showToast("請輸入內容");
        saving = true;
        saveBtn.disabled = true;
        saveBtn.textContent = "儲存中…";
        const res = await submitFn(txt);
        if (!res || !res.ok) {
          saving = false;
          saveBtn.disabled = false;
          saveBtn.textContent = "儲存";
          return api.showToast(api.errorText(res && res.error, res && res.message));
        }
        api.showToast("已新增");
        closeFn();
        onDone();
      });
    });
  }

  function openEditNoteModal(title, currentVal, submitFn, onDone) {
    openSheetModal("編輯" + title, function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<div class="form-group">' +
        '  <textarea class="form-textarea" id="inEditNoteContent" style="min-height:140px;">' + api.escapeHtml(currentVal || "") + "</textarea>" +
        "</div>" +
        '<div class="btn-row">' +
        '  <button type="button" class="btn btn-outline" id="btnClearNote">清空</button>' +
        '  <button type="button" class="btn btn-primary" style="flex:2;" id="btnSaveEditNote">儲存變更</button>' +
        "</div>";
      let saving = false;
      document.getElementById("btnClearNote").addEventListener("click", function () {
        document.getElementById("inEditNoteContent").value = "";
      });
      const saveBtn = document.getElementById("btnSaveEditNote");
      saveBtn.addEventListener("click", async function () {
        if (saving) return;
        saving = true;
        saveBtn.disabled = true;
        saveBtn.textContent = "儲存中…";
        const txt = document.getElementById("inEditNoteContent").value.trim();
        const res = await submitFn(txt);
        if (!res || !res.ok) {
          saving = false;
          saveBtn.disabled = false;
          saveBtn.textContent = "儲存變更";
          return api.showToast(api.errorText(res && res.error, res && res.message));
        }
        api.showToast("已更新");
        closeFn();
        onDone();
      });
    });
  }

  function openEditRecordModal(petId, rec, onDone) {
    const isEdit = Boolean(rec);
    openSheetModal(isEdit ? ("編輯紀錄 " + rec.recordId) : "新增美容紀錄", function (bodyEl, closeFn) {
      const r = rec || {
        date: api.todayIsoTaipei(0),
        time: "14:00",
        service: "",
        groomingStyle: "",
        blade: "",
        behavior: "",
        amount: "",
        photoLinks: "",
        staffNote: "",
        paymentStatus: "未收款",
        paymentMethod: "",
        signedBack: false
      };
      bodyEl.innerHTML =
        '<div class="form-group"><label class="form-label">日期</label><input class="form-input" id="rDate" type="date" value="' + api.escapeHtml(r.date || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">時段</label><input class="form-input" id="rTime" placeholder="14:00" value="' + api.escapeHtml(r.time || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">服務項目</label><input class="form-input" id="rService" value="' + api.escapeHtml(r.service || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">本次造型（客人看得到）</label><input class="form-input" id="rStyle" placeholder="例如：泰迪頭、全身留 1cm" value="' + api.escapeHtml(r.groomingStyle || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">刀頭（內部）</label><input class="form-input" id="rBlade" placeholder="例如：身體 #4F" value="' + api.escapeHtml(r.blade || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">本次行為（內部）</label><input class="form-input" id="rBehav" placeholder="例如：乖巧配合、剪指甲稍微緊張" value="' + api.escapeHtml(r.behavior || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">金額（元）</label><input class="form-input" id="rAmount" type="number" inputmode="numeric" value="' + api.escapeHtml(r.amount === null || r.amount === undefined ? "" : r.amount) + '"></div>' +
        '<div class="form-group"><label class="form-label">收款狀態</label>' +
        '  <select class="form-select" id="rPayStatus">' +
        ["未收款", "已收款", "已作廢"].map(function (st) {
          return '<option value="' + st + '"' + (r.paymentStatus === st ? " selected" : "") + ">" + st + "</option>";
        }).join("") +
        "  </select></div>" +
        '<div class="form-group"><label class="form-label">付款方式</label><input class="form-input" id="rPayMethod" placeholder="現金 / 轉帳" value="' + api.escapeHtml(r.paymentMethod || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">照片雲端連結（選填）</label><input class="form-input" id="rPhotos" placeholder="Google 雲端硬碟資料夾或照片網址" value="' + api.escapeHtml(r.photoLinks || "") + '"></div>' +
        '<div class="form-group"><label class="form-label">店家備註（內部）</label><textarea class="form-textarea" id="rStaffNote">' + api.escapeHtml(r.staffNote || "") + "</textarea></div>" +
        '<label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;"><input type="checkbox" id="rSigned" ' + (r.signedBack ? "checked" : "") + ' style="width:20px;height:20px;"><span>顧客單已簽回歸檔</span></label>' +
        '<button type="button" class="btn btn-primary btn-block" id="btnSaveRec">儲存紀錄</button>';

      let savingRec = false;
      const saveRecBtn = document.getElementById("btnSaveRec");
      saveRecBtn.addEventListener("click", async function () {
        if (savingRec) return;
        savingRec = true;
        saveRecBtn.disabled = true;
        saveRecBtn.textContent = "儲存中…";
        const params = {
          petId: petId,
          fields: {
            "日期": document.getElementById("rDate").value,
            "時段": document.getElementById("rTime").value.trim(),
            "服務": document.getElementById("rService").value.trim(),
            "本次造型": document.getElementById("rStyle").value.trim(),
            "刀頭": document.getElementById("rBlade").value.trim(),
            "本次行為": document.getElementById("rBehav").value.trim(),
            "金額": document.getElementById("rAmount").value.trim(),
            "收款狀態": document.getElementById("rPayStatus").value,
            "付款方式": document.getElementById("rPayMethod").value.trim(),
            "照片連結": document.getElementById("rPhotos").value.trim(),
            "店家備註": document.getElementById("rStaffNote").value.trim(),
            "已簽回": document.getElementById("rSigned").checked
          }
        };
        if (isEdit) {
          params.recordId = rec.recordId;
          params.expectedVersion = rec.version;
        }
        const res = await api.apiPost("staff_save_record", params, authCtx);
        if (!res || !res.ok) {
          savingRec = false;
          saveRecBtn.disabled = false;
          saveRecBtn.textContent = "儲存紀錄";
          api.showToast(api.errorText(res && res.error, res && res.message));
          if (res && res.error === "stale") {
            closeFn();
            onDone();
          }
          return;
        }
        api.showToast("已儲存");
        closeFn();
        onDone();
      });
    });
  }

  // ---------- 待確認對應 ----------
  async function loadPending() {
    subView = null;
    setNavActive("pending");
    renderLoading();
    const res = await api.apiPost("staff_pending_list", { status: pendingFilter }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      mainEl.innerHTML = '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p></div>";
      return;
    }
    const openCount = (res.items || []).filter(function (i) { return i.status === "待處理"; }).length;
    if (pendingFilter === "待處理") updatePendingBadge(openCount);
    renderPending(res.items || []);
  }

  function renderPending(items) {
    const html = [];
    html.push(
      '<div class="chips-grid" style="margin-bottom:12px;">' +
      '  <button type="button" class="chip chip-sm ' + (pendingFilter === "待處理" ? "selected" : "") + '" data-pf="待處理">待處理</button>' +
      '  <button type="button" class="chip chip-sm ' + (pendingFilter === "ALL" ? "selected" : "") + '" data-pf="ALL">全部紀錄</button>' +
      "</div>"
    );

    if (items.length === 0) {
      html.push('<div class="card" style="text-align:center;padding:28px 12px;"><div style="font-size:32px;">✅</div><p class="muted" style="margin:6px 0 0;">目前沒有待確認項目</p></div>');
    } else {
      items.forEach(function (it) {
        const isPending = it.status === "待處理";
        const isBind = it.reason === "首次綁定待確認" || it.reason === "同電話不同 LINE 帳號";
        const ex = it.existingCustomer;
        html.push('<div class="card">');
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
          '  <strong>' + api.escapeHtml(it.pendingId) + "｜" + api.escapeHtml(it.reason) + "</strong>" +
          '  <span class="pill ' + (isPending ? "pill-red" : "pill-green") + '">' + api.escapeHtml(it.status) + "</span>" +
          "</div>" +
          '<div style="font-size:14px;">' +
          "  <div>表單電話：" + formatPhoneLast3Html(it.formPhone) + "</div>" +
          "  <div>飼主／毛孩：" + api.escapeHtml(it.formOwnerName || "—") + " ／ " + api.escapeHtml(it.formPetName || "—") + (it.formBreed ? "（" + api.escapeHtml(it.formBreed) + "）" : "") + "</div>" +
          (it.sourceLineDisplayName ? ('  <div>來源 LINE 名稱：<span class="pill" style="background:#e8f5e9;color:#1b5e20;font-size:11.5px;">' + api.escapeHtml(it.sourceLineDisplayName) + "</span></div>") : "") +
          (it.recordId ? '<div class="muted">關聯紀錄：' + api.escapeHtml(it.recordId) + "</div>" : "") +
          (ex ? ('<div class="pref-box" style="margin-top:6px;font-size:12.5px;"><strong>系統內同電話顧客：</strong>' + api.escapeHtml(ex.name || "—") +
            (ex.lineDisplayName ? "（LINE：" + api.escapeHtml(ex.lineDisplayName) + "）" : "") +
            (ex.pets && ex.pets.length ? "｜🐾 " + api.escapeHtml(ex.pets.map(function (p) { return p.name; }).filter(Boolean).join("、")) : "") +
            "</div>") : "") +
          "</div>"
        );
        if (isPending) {
          html.push('<div class="btn-row" style="margin-top:10px;">');
          if (isBind && it.sourceLineId) {
            html.push('<button type="button" class="btn btn-primary btn-sm" data-resolve="confirm_bind" data-pid="' + api.escapeHtml(it.pendingId) + '">確認綁定</button>');
          }
          html.push('<button type="button" class="btn btn-secondary btn-sm" data-resolve="merge" data-pid="' + api.escapeHtml(it.pendingId) + '">合併</button>');
          html.push('<button type="button" class="btn btn-outline btn-sm" data-resolve="create_new" data-pid="' + api.escapeHtml(it.pendingId) + '">建新資料</button>');
          html.push('<button type="button" class="btn btn-outline btn-sm" data-resolve="skip" data-pid="' + api.escapeHtml(it.pendingId) + '">略過</button>');
          html.push("</div>");
        }
        html.push("</div>");
      });
    }

    mainEl.innerHTML = html.join("");
    mainEl.querySelectorAll("[data-pf]").forEach(function (b) {
      b.addEventListener("click", function () {
        pendingFilter = b.getAttribute("data-pf");
        loadPending();
      });
    });

    mainEl.querySelectorAll("[data-resolve]").forEach(function (b) {
      b.addEventListener("click", async function () {
        const pid = b.getAttribute("data-pid");
        const mode = b.getAttribute("data-resolve");
        const item = items.find(function (x) { return x.pendingId === pid; });
        if (mode === "skip") {
          const res = await api.apiPost("staff_pending_resolve", { pendingId: pid, resolution: "skip" }, authCtx);
          if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
          api.showToast("已標記略過");
          await refreshPendingCount();
          return loadPending();
        }
        openResolveModal(item, mode);
      });
    });
  }

  function openResolveModal(item, mode) {
    const labelMap = { confirm_bind: "確認綁定 LINE", merge: "合併到既有顧客", create_new: "建立新顧客與毛孩" };
    openSheetModal((labelMap[mode] || "處理待確認") + "（" + item.pendingId + "）", function (bodyEl, closeFn) {
      const ex = item.existingCustomer;
      const defaultSearchKw = item.formPetName || item.sourceLineDisplayName || item.formPhone || "";
      bodyEl.innerHTML =
        '<div class="pref-box" style="margin-bottom:10px;font-size:13px;">' +
        '  <div><strong>表單送出：</strong>' + api.escapeHtml(item.formOwnerName || "—") + " ／ 🐾 " + api.escapeHtml(item.formPetName || "—") + (item.formBreed ? "（" + api.escapeHtml(item.formBreed) + "）" : "") + "</div>" +
        (item.sourceLineDisplayName ? '  <div style="margin-top:2px;"><strong>來源 LINE 名稱：</strong>' + api.escapeHtml(item.sourceLineDisplayName) + "</div>" : "") +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">搜尋既有顧客（毛孩名字／LINE 名稱／手機末三碼）</label>' +
        '  <div style="display:flex;gap:6px;">' +
        '    <input class="form-input" id="inResSearch" type="text" value="' + api.escapeHtml(defaultSearchKw) + '" placeholder="輸入毛孩名、LINE 名稱或末三碼">' +
        '    <button type="button" class="btn btn-secondary btn-sm" id="btnResSearch">尋找</button>' +
        "  </div>" +
        '  <div id="resSearchResults" style="margin-top:8px;"></div>' +
        "</div>" +
        '<div id="resCollisionWarn"></div>' +
        '<div class="form-group">' +
        '  <label class="form-label">目標顧客電話</label>' +
        '  <input class="form-input" id="inResPhone" type="tel" value="' + api.escapeHtml(item.formPhone || "") + '">' +
        "</div>" +
        (mode === "create_new"
          ? '<div class="form-group"><label class="form-label">飼主稱呼</label><input class="form-input" id="inResName" value="' + api.escapeHtml(item.formOwnerName || "") + '"></div>'
          : '<div class="form-group"><label class="form-label">指定既有寵物（可點上方顧客帶出，留空則自動處理）</label><div id="resPetPicker" style="margin-bottom:6px;"></div><input class="form-input" id="inResPetId" placeholder="例如：P-0001（選填）"></div>') +
        '<button type="button" class="btn btn-primary btn-block" id="btnConfirmResolve">送出處理</button>';

      const phoneInput = document.getElementById("inResPhone");
      const warnEl = document.getElementById("resCollisionWarn");
      const resultsEl = document.getElementById("resSearchResults");
      const petPickerEl = document.getElementById("resPetPicker");
      const petIdInput = document.getElementById("inResPetId");

      const updateCollisionWarn = function (matchedCust) {
        if (mode !== "create_new") return;
        const val = String(phoneInput.value || "").trim();
        const hit = matchedCust || (ex && ex.phone === val ? ex : null);
        if (hit && hit.phone === val) {
          warnEl.innerHTML =
            '<div class="notice-banner" style="margin-bottom:10px;font-size:12.5px;">' +
            "⚠️ 電話 " + api.escapeHtml(val) + " 已有顧客「<strong>" + api.escapeHtml(hit.name || "—") + "</strong>」" +
            (hit.lineDisplayName ? "（LINE：" + api.escapeHtml(hit.lineDisplayName) + "）" : "") +
            "，若要建立另一位新顧客請改填對方手機；若為同一人請關閉改按「合併」或「確認綁定」。" +
            "</div>";
        } else {
          warnEl.innerHTML = "";
        }
      };

      const renderPetChipsForCust = function (cust) {
        if (!petPickerEl || !petIdInput || !cust) return;
        const pets = cust.pets || [];
        if (!pets.length) {
          petPickerEl.innerHTML = '<span class="muted" style="font-size:12.5px;">這位顧客目前沒有既有毛孩</span>';
          return;
        }
        const curPid = String(petIdInput.value || "").trim();
        petPickerEl.innerHTML =
          '<div class="chips-grid">' +
          '<button type="button" class="chip chip-sm' + (!curPid ? " selected" : "") + '" data-pick-pid="">自動依規則處理</button>' +
          pets.map(function (p) {
            return '<button type="button" class="chip chip-sm' + (curPid === p.petId ? " selected" : "") + '" data-pick-pid="' + api.escapeHtml(p.petId) + '">🐾 ' + api.escapeHtml(p.name) + "（" + api.escapeHtml(p.petId) + "）</button>";
          }).join("") +
          "</div>";
        petPickerEl.querySelectorAll("[data-pick-pid]").forEach(function (b) {
          b.addEventListener("click", function () {
            petIdInput.value = b.getAttribute("data-pick-pid") || "";
            renderPetChipsForCust(cust);
          });
        });
      };

      if (ex) {
        updateCollisionWarn(ex);
        if (mode !== "create_new") renderPetChipsForCust(ex);
      }
      phoneInput.addEventListener("input", function () { updateCollisionWarn(null); });

      const runModalSearch = async function () {
        const kw = String(document.getElementById("inResSearch").value || "").trim();
        if (!kw) {
          resultsEl.innerHTML = '<p class="muted" style="margin:0;font-size:12.5px;">請輸入毛孩名字、LINE 名稱或手機末三碼</p>';
          return;
        }
        resultsEl.innerHTML = '<p class="muted" style="margin:0;font-size:12.5px;">搜尋中…</p>';
        const res = await api.apiPost("staff_search", { keyword: kw }, authCtx);
        const list = (res && res.ok && Array.isArray(res.customers)) ? res.customers : [];
        if (!list.length) {
          resultsEl.innerHTML = '<p class="muted" style="margin:0;font-size:12.5px;">找不到符合「' + api.escapeHtml(kw) + '」的既有顧客</p>';
          return;
        }
        resultsEl.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:6px;max-height:190px;overflow-y:auto;">' +
          list.slice(0, 8).map(function (c, idx) {
            const petNames = (c.pets || []).map(function (p) { return p.name; }).filter(Boolean).join("、");
            const linePill = formatLineDisplayPill(c);
            return (
              '<button type="button" class="btn btn-outline btn-sm" style="justify-content:space-between;text-align:left;gap:8px;flex-wrap:wrap;" data-res-cust="' + idx + '">' +
              '  <span style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;"><strong>' + api.escapeHtml(c.name || "飼主") + "</strong>" + linePill + "・" + formatPhoneLast3Html(c.phone) + "</span>" +
              '  <span class="muted" style="font-size:12px;">🐾 ' + api.escapeHtml(petNames || "無毛孩") + "</span>" +
              "</button>"
            );
          }).join("") +
          "</div>";
        resultsEl.querySelectorAll("[data-res-cust]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const c = list[Number(btn.getAttribute("data-res-cust"))];
            if (!c) return;
            phoneInput.value = c.phone || "";
            updateCollisionWarn(c);
            if (mode !== "create_new") renderPetChipsForCust(c);
            api.showToast("已帶入「" + (c.name || c.phone) + "」");
          });
        });
      };

      document.getElementById("btnResSearch").addEventListener("click", runModalSearch);
      document.getElementById("inResSearch").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          runModalSearch();
        }
      });
      if (mode !== "create_new" && defaultSearchKw) runModalSearch();

      document.getElementById("btnConfirmResolve").addEventListener("click", async function () {
        const params = {
          pendingId: item.pendingId,
          resolution: mode,
          targetPhone: phoneInput.value.trim()
        };
        const nameEl = document.getElementById("inResName");
        if (nameEl) params.newName = nameEl.value.trim();
        if (petIdInput && petIdInput.value.trim()) params.targetPetId = petIdInput.value.trim();

        const res = await api.apiPost("staff_pending_resolve", params, authCtx);
        if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
        api.showToast("處理完成：" + res.status);
        closeFn();
        await refreshPendingCount();
        loadPending();
      });
    });
  }

  function openSheetModal(title, renderBodyFn, onClose) {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    const sheet = document.createElement("div");
    sheet.className = "modal-sheet";
    const header = document.createElement("div");
    header.className = "modal-header";
    const h3 = document.createElement("h3");
    h3.className = "modal-title";
    h3.textContent = title;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline btn-sm";
    closeBtn.textContent = "關閉";
    let closed = false;
    const closeFn = function () {
      if (closed) return;
      closed = true;
      backdrop.remove();
      if (typeof onClose === "function") onClose();
    };
    closeBtn.addEventListener("click", closeFn);
    header.appendChild(h3);
    header.appendChild(closeBtn);
    const body = document.createElement("div");
    sheet.appendChild(header);
    sheet.appendChild(body);
    backdrop.appendChild(sheet);
    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop) closeFn();
    });
    document.body.appendChild(backdrop);
    renderBodyFn(body, closeFn);
  }

  function confirmSheet(title, message, options) {
    const opts = options || {};
    return new Promise(function (resolve) {
      let settled = false;
      function finish(val, closeFn) {
        if (settled) return;
        settled = true;
        if (closeFn) closeFn();
        resolve(val);
      }
      openSheetModal(title, function (bodyEl, closeFn) {
        bodyEl.innerHTML =
          '<p style="margin:0 0 14px;font-size:15px;line-height:1.5;white-space:pre-line;">' + api.escapeHtml(message) + "</p>" +
          '<div class="btn-row">' +
          '  <button type="button" class="btn btn-secondary" id="btnSheetCancel">取消</button>' +
          '  <button type="button" class="btn ' + api.escapeHtml(opts.confirmClass || "btn-primary") + '" id="btnSheetOk">' + api.escapeHtml(opts.confirmText || "確定") + "</button>" +
          "</div>";
        bodyEl.querySelector("#btnSheetCancel").addEventListener("click", function () {
          finish(false, closeFn);
        });
        bodyEl.querySelector("#btnSheetOk").addEventListener("click", function () {
          finish(true, closeFn);
        });
      }, function () {
        finish(false, null);
      });
    });
  }

  function promptSheet(title, message, options) {
    const opts = options || {};
    return new Promise(function (resolve) {
      let settled = false;
      function finish(val, closeFn) {
        if (settled) return;
        settled = true;
        if (closeFn) closeFn();
        resolve(val);
      }
      openSheetModal(title, function (bodyEl, closeFn) {
        bodyEl.innerHTML =
          '<p style="margin:0 0 10px;font-size:15px;line-height:1.5;">' + api.escapeHtml(message) + "</p>" +
          '<div class="form-group">' +
          '  <input class="form-input" id="inSheetPrompt" placeholder="' + api.escapeHtml(opts.placeholder || "") + '" value="' + api.escapeHtml(opts.defaultValue || "") + '">' +
          "</div>" +
          '<div class="btn-row">' +
          '  <button type="button" class="btn btn-secondary" id="btnSheetCancel">取消</button>' +
          '  <button type="button" class="btn ' + api.escapeHtml(opts.confirmClass || "btn-primary") + '" id="btnSheetOk">' + api.escapeHtml(opts.confirmText || "確定") + "</button>" +
          "</div>";
        const inputEl = bodyEl.querySelector("#inSheetPrompt");
        bodyEl.querySelector("#btnSheetCancel").addEventListener("click", function () {
          finish(null, closeFn);
        });
        bodyEl.querySelector("#btnSheetOk").addEventListener("click", function () {
          finish(inputEl.value, closeFn);
        });
      }, function () {
        finish(null, null);
      });
    });
  }

  // ---------- 模擬客人選單（不切換身分） ----------
  function loadCustomerMenu() {
    subView = null;
    setNavActive("customer_menu");
    const pages = cfg.PAGES || {};
    const isMock = api.isMockMode();
    const linkSlots = isMock ? "../pet-slots/?mock=1" : (pages.SLOTS || "../pet-slots/");
    const linkForm = isMock ? "../pet-form/?mock=1" : (pages.FORM_LIFF || "../pet-form/");
    const linkRecords = isMock ? "../pet-records/?mock=1" : (pages.RECORDS_LIFF || "../pet-records/");
    const linkInfo = isMock ? "../../info/?mock=1" : (pages.INFO || "../../info/");

    const html = [];
    html.push(
      '<div class="notice-banner">' +
      '  <strong style="color:var(--primary-dark);">👀 模擬客人選單（不切換身分）</strong><br>' +
      "  可直接從這裡點開客人端的 4 個功能畫面檢查排版或實測填單，<strong>不會改動或切換您的管理者權限</strong>。" +
      "</div>"
    );

    html.push('<div class="card">');
    html.push('<h2 class="card-title">📱 客人看到的 4 格圖文選單</h2>');
    html.push('<div class="slots-grid" style="grid-template-columns:repeat(2,1fr);gap:10px;">');
    html.push(
      '<a class="btn btn-outline" style="flex-direction:column;min-height:84px;padding:12px;" href="' + api.escapeHtml(linkSlots) + '">' +
      '  <span style="font-size:22px;">📅</span>' +
      '  <span>查空檔</span>' +
      '  <span class="muted" style="font-size:11.5px;">看可預約時段</span>' +
      "</a>" +
      '<a class="btn btn-primary" style="flex-direction:column;min-height:84px;padding:12px;" href="' + api.escapeHtml(linkForm) + '">' +
      '  <span style="font-size:22px;">📝</span>' +
      '  <span>填顧客單</span>' +
      '  <span class="muted" style="font-size:11.5px;color:rgba(255,255,255,0.88);">新客／帶入舊資料</span>' +
      "</a>" +
      '<a class="btn btn-outline" style="flex-direction:column;min-height:84px;padding:12px;" href="' + api.escapeHtml(linkRecords) + '">' +
      '  <span style="font-size:22px;">📖</span>' +
      '  <span>我的紀錄</span>' +
      '  <span class="muted" style="font-size:11.5px;">看顧客單與收據</span>' +
      "</a>" +
      '<a class="btn btn-outline" style="flex-direction:column;min-height:84px;padding:12px;" href="' + api.escapeHtml(linkInfo) + '">' +
      '  <span style="font-size:22px;">📍</span>' +
      '  <span>聯絡店家</span>' +
      '  <span class="muted" style="font-size:11.5px;">地址・電話・須知</span>' +
      "</a>"
    );
    html.push("</div>");
    html.push("</div>");

    html.push('<div class="card">');
    html.push('<h2 class="card-title">🧪 測試「帶預約時間」開顧客單</h2>');
    html.push(
      '<p class="muted" style="margin:0 0 10px;">模擬發給客人的確認預約連結，預先帶入日期、時段與毛孩名字：</p>' +
      '<div class="form-group"><label class="form-label" for="simDate">日期</label><input class="form-input" id="simDate" type="date" value="' + api.escapeHtml(todayDate) + '"></div>' +
      '<div class="form-group"><label class="form-label" for="simTime">時段</label><input class="form-input" id="simTime" type="time" value="14:00"></div>' +
      '<div class="form-group"><label class="form-label" for="simPet">寵物名（選填）</label><input class="form-input" id="simPet" placeholder="例如：奶茶"></div>' +
      '<button type="button" class="btn btn-secondary btn-block" id="btnOpenSimForm">開啟預填顧客單測試</button>'
    );
    html.push("</div>");

    mainEl.innerHTML = html.join("");
    document.getElementById("btnOpenSimForm").addEventListener("click", function () {
      const d = document.getElementById("simDate").value || todayDate;
      const t = document.getElementById("simTime").value || "14:00";
      const p = document.getElementById("simPet").value.trim();
      const base = linkForm;
      const sep = base.indexOf("?") !== -1 ? "&" : "?";
      let url = base + sep + "date=" + encodeURIComponent(d) + "&time=" + encodeURIComponent(t);
      if (p) url += "&pet=" + encodeURIComponent(p);
      window.location.href = url;
    });
  }

  // ---------- 行事曆與日曆來源 ----------
  function safeColor(color, fallback) {
    return /^#[0-9a-fA-F]{3,8}$/.test(String(color || "").trim()) ? String(color).trim() : (fallback || "#8B5E3C");
  }

  function getWeekRange(iso) {
    const ms = Date.parse(iso + "T00:00:00+08:00") + 8 * 3600000;
    const wd = new Date(ms).getUTCDay();
    const diffToMon = wd === 0 ? -6 : 1 - wd;
    const from = shiftIsoDate(iso, diffToMon);
    const to = shiftIsoDate(from, 6);
    return { from: from, to: to };
  }

  function parseTimeMin(hhmm) {
    const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (h < 0 || h > 24 || min < 0 || min >= 60) return null;
    return h * 60 + min;
  }

  function layoutDayEvents(timedItems) {
    const sorted = timedItems.slice().sort(function (a, b) {
      return a.startMin - b.startMin || a.endMin - b.endMin;
    });
    const clusters = [];
    let currentCluster = [];
    let clusterEnd = -1;

    sorted.forEach(function (item) {
      if (currentCluster.length === 0 || item.startMin < clusterEnd) {
        currentCluster.push(item);
        clusterEnd = Math.max(clusterEnd, item.visualEndMin);
      } else {
        clusters.push(currentCluster);
        currentCluster = [item];
        clusterEnd = item.visualEndMin;
      }
    });
    if (currentCluster.length) clusters.push(currentCluster);

    const laidOut = [];
    clusters.forEach(function (cluster) {
      const colEnds = [];
      cluster.forEach(function (item) {
        let placedCol = -1;
        for (let c = 0; c < colEnds.length; c++) {
          if (colEnds[c] <= item.startMin) {
            placedCol = c;
            colEnds[c] = item.visualEndMin;
            break;
          }
        }
        if (placedCol === -1) {
          placedCol = colEnds.length;
          colEnds.push(item.visualEndMin);
        }
        item.col = placedCol;
      });
      const totalCols = colEnds.length || 1;
      cluster.forEach(function (item) {
        item.totalCols = totalCols;
        laidOut.push(item);
      });
    });
    return laidOut;
  }

  function formatEventDateTimeLabel(ev) {
    const d1 = (ev.date || "").replace(/-/g, "/");
    const d2 = (ev.endDate || ev.date || "").replace(/-/g, "/");
    if (ev.allDay) {
      return (d2 && d2 !== d1 ? (d1 + "–" + d2) : d1) + " 全天";
    }
    const timeStr = (ev.startTime || "") + (ev.endTime ? ("–" + ev.endTime) : "");
    return d1 + (timeStr ? (" " + timeStr) : "");
  }

  function openCalendarEventModal(ev, srcName) {
    openSheetModal(ev.title || "(無標題)", function (bodyEl) {
      bodyEl.innerHTML =
        '<div class="summary-row"><span class="summary-k">標題</span><span class="summary-v">' + api.escapeHtml(ev.title || "(無標題)") + "</span></div>" +
        '<div class="summary-row"><span class="summary-k">日期時間</span><span class="summary-v">' + api.escapeHtml(formatEventDateTimeLabel(ev)) + "</span></div>" +
        '<div class="summary-row"><span class="summary-k">來源</span><span class="summary-v">' + api.escapeHtml(srcName || "日曆") + "</span></div>" +
        (ev.location ? '<div class="summary-row"><span class="summary-k">地點</span><span class="summary-v">' + api.escapeHtml(ev.location) + "</span></div>" : "") +
        (ev.description
          ? '<div style="margin-top:10px;"><div class="muted" style="margin-bottom:4px;">說明</div><div class="pref-box" style="margin:0;white-space:pre-wrap;">' + api.escapeHtml(ev.description) + "</div></div>"
          : "");
    });
  }

  function openCalendarBookingModal(ev) {
    const b = ev.booking || {};
    const title = (b.petName || "毛孩") + "・" + (b.service || "預約");
    const canHandle = b.status === "許願待確認" || b.status === "待店家確認" || b.status === "待確認收款" || b.status === "待付訂金";
    const statusPillClass = b.status === "已確認" ? "pill-green" : (b.status === "許願待確認" || b.status === "待確認收款" || b.status === "待店家確認" ? "pill-amber" : "pill-red");
    openSheetModal("系統預約", function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<div class="summary-row"><span class="summary-k">寵物／服務</span><span class="summary-v">' + api.escapeHtml(title) + "</span></div>" +
        '<div class="summary-row"><span class="summary-k">時間</span><span class="summary-v">' + api.escapeHtml(formatEventDateTimeLabel(ev)) + "</span></div>" +
        '<div class="summary-row"><span class="summary-k">飼主</span><span class="summary-v">' + api.escapeHtml(b.ownerName || "—") +
        (b.phone ? '（<a href="tel:' + api.escapeHtml(b.phone) + '">' + api.escapeHtml(b.phone) + "</a>）" : "") + "</span></div>" +
        '<div class="summary-row"><span class="summary-k">狀態</span><span class="summary-v"><span class="pill ' + statusPillClass + '">' + api.escapeHtml(b.status || "—") + "</span></span></div>" +
        (b.deposit > 0 ? ('<div class="summary-row"><span class="summary-k">訂金</span><span class="summary-v">NT$ ' + api.escapeHtml(String(b.deposit)) + "</span></div>") : "") +
        (b.last5 ? '<div class="summary-row"><span class="summary-k">末五碼</span><span class="summary-v">' + api.escapeHtml(b.last5) + "</span></div>" : "") +
        '<div class="btn-row" style="margin-top:14px;">' +
        (canHandle && b.recordId ? '<button type="button" class="btn btn-primary" id="btnCalGoBooking">前往處理</button>' : "") +
        (b.phone ? '<button type="button" class="btn btn-outline" id="btnCalOpenCust">開啟顧客卡</button>' : "") +
        "</div>";

      const goBtn = document.getElementById("btnCalGoBooking");
      if (goBtn) {
        goBtn.addEventListener("click", function () {
          closeFn();
          loadBookings({ focusRecordId: b.recordId });
        });
      }
      const custBtn = document.getElementById("btnCalOpenCust");
      if (custBtn) {
        custBtn.addEventListener("click", function () {
          closeFn();
          openCustomerCard(b.phone);
        });
      }
    });
  }

  function getMonthGridRange(iso) {
    const m = String(iso || todayDate).match(/^(\d{4})-(\d{2})-/);
    const year = m ? parseInt(m[1], 10) : 2026;
    const month = m ? parseInt(m[2], 10) : 12;
    const ym = String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0");
    const firstDay = ym + "-01";
    const lastDayNum = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const lastDay = ym + "-" + String(lastDayNum).padStart(2, "0");
    const firstWd = new Date(Date.parse(firstDay + "T00:00:00+08:00") + 8 * 3600000).getUTCDay();
    const diffToMon = firstWd === 0 ? -6 : 1 - firstWd;
    const gridFrom = shiftIsoDate(firstDay, diffToMon);
    const lastWd = new Date(Date.parse(lastDay + "T00:00:00+08:00") + 8 * 3600000).getUTCDay();
    const diffToSun = lastWd === 0 ? 0 : 7 - lastWd;
    const gridTo = shiftIsoDate(lastDay, diffToSun);
    return { year: year, month: month, ym: ym, firstDay: firstDay, lastDay: lastDay, from: gridFrom, to: gridTo, title: year + " 年 " + month + " 月" };
  }

  function shiftIsoMonth(iso, deltaMonths) {
    const m = String(iso || todayDate).match(/^(\d{4})-(\d{2})-/);
    const y = m ? parseInt(m[1], 10) : 2026;
    const mo = m ? parseInt(m[2], 10) - 1 : 11;
    const d = new Date(Date.UTC(y, mo + deltaMonths, 1));
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-01";
  }

  function renderCalModeTabsHtml() {
    return (
      '<div class="cal-mode-tabs">' +
      '  <button type="button" class="cal-mode-tab ' + (calMode === "calendar" ? "active" : "") + '" id="btnCalModeOverview">🗓️ 行程總覽（月／週／日）</button>' +
      '  <button type="button" class="cal-mode-tab ' + (calMode === "slots_editor" ? "active" : "") + '" id="btnCalModeSlots">🎛️ 編輯客人空檔</button>' +
      "</div>"
    );
  }

  function bindCalModeTabs() {
    const b1 = document.getElementById("btnCalModeOverview");
    const b2 = document.getElementById("btnCalModeSlots");
    if (b1) b1.addEventListener("click", function () {
      if (calMode === "calendar") return;
      calMode = "calendar";
      loadCalendar();
    });
    if (b2) b2.addEventListener("click", function () {
      if (calMode === "slots_editor") return;
      calMode = "slots_editor";
      loadSlotsEditor();
    });
  }

  async function loadCalendar() {
    subView = null;
    setNavActive("calendar");
    if (calMode === "slots_editor") {
      return loadSlotsEditor();
    }
    renderLoading();
    let range;
    if (calView === "month") {
      const mg = getMonthGridRange(calAnchor);
      range = { from: mg.from, to: mg.to };
    } else if (calView === "week") {
      range = getWeekRange(calAnchor);
    } else {
      range = { from: calAnchor, to: calAnchor };
    }
    const res = await api.apiPost("staff_calendar", { from: range.from, to: range.to }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      mainEl.innerHTML = renderCalModeTabsHtml() + '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p></div>";
      bindCalModeTabs();
      return;
    }
    renderCalendar(res);
  }

  function renderCalendar(data) {
    const sources = data.sources || [];
    const events = data.events || [];
    const warnings = data.warnings || [];
    const from = data.from || calAnchor;
    const to = data.to || calAnchor;
    const todayIso = api.todayIsoTaipei(0);

    const sourceMap = {};
    sources.forEach(function (s) {
      sourceMap[s.sourceId] = s;
    });

    let rangeTitle = "";
    const monthMeta = calView === "month" ? getMonthGridRange(calAnchor) : null;
    if (calView === "month") {
      rangeTitle = monthMeta.title;
      if (!calMonthSelectedDate || calMonthSelectedDate.slice(0, 7) !== monthMeta.ym) {
        calMonthSelectedDate = todayIso.slice(0, 7) === monthMeta.ym ? todayIso : monthMeta.firstDay;
      }
    } else if (calView === "week") {
      rangeTitle = api.formatMmDdWeekday(from).label + "–" + api.formatMmDdWeekday(to).label;
    } else {
      const info = api.formatMmDdWeekday(calAnchor);
      rangeTitle = info.label + "（" + info.weekdayLabel + "）";
    }

    const html = [];
    html.push(renderCalModeTabsHtml());
    html.push(
      '<div class="cal-toolbar">' +
      '  <div class="cal-toolbar-row">' +
      '    <div class="cal-toolbar-nav">' +
      '      <button type="button" class="btn btn-secondary btn-sm" id="btnCalPrev" aria-label="上一區間">‹</button>' +
      '      <button type="button" class="btn btn-outline btn-sm" id="btnCalToday">今天</button>' +
      '      <button type="button" class="btn btn-secondary btn-sm" id="btnCalNext" aria-label="下一區間">›</button>' +
      "    </div>" +
      '    <div class="cal-range-title">' + api.escapeHtml(rangeTitle) + "</div>" +
      "  </div>" +
      '  <div class="cal-toolbar-row">' +
      '    <div class="cal-seg" role="group" aria-label="行事曆檢視模式">' +
      '      <button type="button" class="cal-seg-btn ' + (calView === "month" ? "active" : "") + '" data-cal-view="month">月</button>' +
      '      <button type="button" class="cal-seg-btn ' + (calView === "week" ? "active" : "") + '" data-cal-view="week">週</button>' +
      '      <button type="button" class="cal-seg-btn ' + (calView === "day" ? "active" : "") + '" data-cal-view="day">日</button>' +
      "    </div>" +
      '    <button type="button" class="btn btn-secondary btn-sm" id="btnCalSources">⚙️ 日曆來源</button>' +
      "  </div>" +
      "</div>"
    );

    if (warnings.length > 0) {
      const warnText = warnings.map(function (w) {
        return api.escapeHtml(w.name || "") + "（" + api.escapeHtml(w.message || "") + "）";
      }).join("、");
      html.push(
        '<div class="notice-banner" style="background:var(--amber-bg);border-color:#F3C87B;">' +
        "以下日曆暫時讀不到：" + warnText + "，其他行程照常顯示" +
        "</div>"
      );
    }

    if (sources.length > 0) {
      html.push('<div class="cal-sources-bar">');
      sources.forEach(function (s) {
        const isHidden = calHidden.has(s.sourceId);
        const dotColor = safeColor(s.color);
        html.push(
          '<button type="button" class="cal-chip' + (isHidden ? " off" : "") + '" data-cal-src="' + api.escapeHtml(s.sourceId) + '">' +
          '  <span class="cal-chip-dot" style="background:' + api.escapeHtml(dotColor) + ';"></span>' +
          "  <span>" + api.escapeHtml(s.name || "") + (s.ok === false ? " ⚠️" : "") + "</span>" +
          "</button>"
        );
      });
      html.push("</div>");
    }

    const visibleEvents = events.filter(function (ev) {
      return !calHidden.has(ev.sourceId);
    });

    if (calView === "month") {
      html.push('<div class="cal-month">');
      html.push('<div class="cal-month-head"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>');
      html.push('<div class="cal-month-grid">');
      let curIso = monthMeta.from;
      let guard = 0;
      while (curIso <= monthMeta.to && guard < 42) {
        guard++;
        const inMonth = curIso.slice(0, 7) === monthMeta.ym;
        const isToday = curIso === todayIso;
        const isSel = curIso === calMonthSelectedDate;
        const dayNum = parseInt(curIso.slice(8, 10), 10);
        const cellEvents = visibleEvents.filter(function (ev) {
          const endD = ev.endDate || ev.date;
          return curIso >= ev.date && curIso <= endD;
        });
        cellEvents.sort(function (a, b) {
          if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1;
          return String(a.startTime || "").localeCompare(String(b.startTime || ""));
        });
        const cls = ["cal-month-cell"];
        if (!inMonth) cls.push("other");
        if (isToday) cls.push("today");
        if (isSel) cls.push("selected");
        html.push('<button type="button" class="' + cls.join(" ") + '" data-cal-month-day="' + api.escapeHtml(curIso) + '">');
        html.push('  <span class="cal-month-num">' + dayNum + "</span>");
        cellEvents.slice(0, 2).forEach(function (ev) {
          const evColor = safeColor(ev.color || (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].color));
          const shortTitle = ev.kind === "booking" && ev.booking && ev.booking.petName
            ? ((ev.startTime ? ev.startTime.slice(0, 5) + " " : "") + ev.booking.petName)
            : ((ev.startTime && !ev.allDay ? ev.startTime.slice(0, 5) + " " : "") + (ev.title || ""));
          html.push('<div class="cal-month-ev" style="border-left-color:' + api.escapeHtml(evColor) + ';">' + api.escapeHtml(shortTitle) + "</div>");
        });
        if (cellEvents.length > 2) {
          html.push('<div class="cal-month-more">+' + (cellEvents.length - 2) + " 筆</div>");
        }
        html.push("</button>");
        curIso = shiftIsoDate(curIso, 1);
      }
      html.push("</div></div>");

      const selInfo = api.formatMmDdWeekday(calMonthSelectedDate);
      const selEvents = visibleEvents.filter(function (ev) {
        const endD = ev.endDate || ev.date;
        return calMonthSelectedDate >= ev.date && calMonthSelectedDate <= endD;
      });
      selEvents.sort(function (a, b) {
        if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1;
        return String(a.startTime || "").localeCompare(String(b.startTime || ""));
      });
      html.push('<div class="cal-day">');
      html.push(
        '<div class="cal-day-header" style="flex-wrap:wrap;">' +
        "  <span>" + api.escapeHtml(selInfo.label + "（" + selInfo.weekdayLabel + "）") + (calMonthSelectedDate === todayIso ? "・今天" : "") + "（" + selEvents.length + " 筆）</span>" +
        '  <span style="display:flex;gap:6px;">' +
        '    <button type="button" class="btn btn-outline btn-sm" id="btnMonthGoDay">時間軸 ›</button>' +
        '    <button type="button" class="btn btn-secondary btn-sm" id="btnMonthEditSlots">🎛️ 空檔開關</button>' +
        "  </span>" +
        "</div>"
      );
      if (selEvents.length === 0) {
        html.push('<div class="muted" style="padding:4px 2px;">這天沒有行程</div>');
      } else {
        selEvents.forEach(function (ev) {
          const evColor = safeColor(ev.color || (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].color));
          const srcName = (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].name) || "";
          const timeLabel = ev.allDay ? "全天" : ((ev.startTime || "") + (ev.endTime ? ("–" + ev.endTime) : ""));
          html.push(
            '<button type="button" class="cal-event" style="border-left-color:' + api.escapeHtml(evColor) + ';" data-cal-ev="' + api.escapeHtml(ev.id) + '">' +
            '  <div class="cal-event-title">' + api.escapeHtml((timeLabel ? timeLabel + " " : "") + (ev.title || "(無標題)")) + "</div>" +
            (srcName ? '  <div class="cal-event-sub">' + api.escapeHtml(srcName) + "</div>" : "") +
            "</button>"
          );
        });
      }
      html.push("</div>");
    } else if (calView === "week") {
      for (let d = 0; d < 7; d++) {
        const dayIso = shiftIsoDate(from, d);
        const info = api.formatMmDdWeekday(dayIso);
        const isToday = dayIso === todayIso;
        const dayEvents = visibleEvents.filter(function (ev) {
          const endD = ev.endDate || ev.date;
          return dayIso >= ev.date && dayIso <= endD;
        });
        dayEvents.sort(function (a, b) {
          if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1;
          return String(a.startTime || "").localeCompare(String(b.startTime || ""));
        });

        html.push('<div class="cal-day">');
        html.push(
          '<div class="cal-day-header">' +
          "  <span>" + api.escapeHtml(info.label + "（" + info.weekdayLabel + "）") + "</span>" +
          (isToday ? '<span class="pill pill-green">今天</span>' : "") +
          "</div>"
        );
        if (dayEvents.length === 0) {
          html.push('<div class="muted" style="padding:4px 2px;">沒有行程</div>');
        } else {
          dayEvents.forEach(function (ev) {
            const evColor = safeColor(ev.color || (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].color));
            const srcName = (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].name) || "";
            const timeLabel = ev.allDay ? "全天" : ((ev.startTime || "") + (ev.endTime ? ("–" + ev.endTime) : ""));
            html.push(
              '<button type="button" class="cal-event" style="border-left-color:' + api.escapeHtml(evColor) + ';" data-cal-ev="' + api.escapeHtml(ev.id) + '">' +
              '  <div class="cal-event-title">' + api.escapeHtml((timeLabel ? timeLabel + " " : "") + (ev.title || "(無標題)")) + "</div>" +
              (srcName ? '  <div class="cal-event-sub">' + api.escapeHtml(srcName) + "</div>" : "") +
              "</button>"
            );
          });
        }
        html.push("</div>");
      }
    } else {
      const dayEvents = visibleEvents.filter(function (ev) {
        const endD = ev.endDate || ev.date;
        return calAnchor >= ev.date && calAnchor <= endD;
      });
      const allDayEvents = dayEvents.filter(function (ev) { return Boolean(ev.allDay); });
      const timedRaw = dayEvents.filter(function (ev) { return !ev.allDay; });

      const HOUR_PX = 52;
      let minStartMin = 8 * 60;
      let maxEndMin = 21 * 60;

      const timedItems = timedRaw.map(function (ev) {
        const endD = ev.endDate || ev.date;
        let sMin = ev.date < calAnchor ? 0 : parseTimeMin(ev.startTime);
        if (sMin === null) sMin = 8 * 60;
        let eMin = endD > calAnchor ? 24 * 60 : parseTimeMin(ev.endTime);
        if (eMin === null || eMin <= sMin) eMin = Math.min(24 * 60, sMin + 60);
        minStartMin = Math.min(minStartMin, sMin);
        maxEndMin = Math.max(maxEndMin, eMin);
        const visualEndMin = Math.max(eMin, sMin + Math.ceil((28 / HOUR_PX) * 60));
        return { ev: ev, startMin: sMin, endMin: eMin, visualEndMin: visualEndMin, col: 0, totalCols: 1 };
      });

      const minHour = Math.min(8, Math.floor(minStartMin / 60));
      const maxHour = Math.max(22, Math.ceil(maxEndMin / 60));
      const laidOut = layoutDayEvents(timedItems);

      html.push('<div class="cal-dayview">');
      if (allDayEvents.length > 0) {
        html.push('<div class="cal-dayview-allday">');
        allDayEvents.forEach(function (ev) {
          const evColor = safeColor(ev.color || (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].color));
          html.push(
            '<button type="button" class="cal-event" style="border-left-color:' + api.escapeHtml(evColor) + ';" data-cal-ev="' + api.escapeHtml(ev.id) + '">' +
            '  <div class="cal-event-title">全天 ' + api.escapeHtml(ev.title || "(無標題)") + "</div>" +
            "</button>"
          );
        });
        html.push("</div>");
      }

      html.push('<div class="cal-dayview-grid" style="height:' + ((maxHour - minHour) * HOUR_PX) + 'px;">');
      for (let h = minHour; h < maxHour; h++) {
        const hh = String(h).padStart(2, "0") + ":00";
        html.push(
          '<div class="cal-hour" style="height:' + HOUR_PX + 'px;">' +
          '  <div class="cal-hour-label">' + api.escapeHtml(hh) + "</div>" +
          "</div>"
        );
      }

      html.push('<div class="cal-dayview-events">');
      laidOut.forEach(function (item) {
        const ev = item.ev;
        const evColor = safeColor(ev.color || (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].color));
        const topPx = ((item.startMin - minHour * 60) / 60) * HOUR_PX;
        const heightPx = Math.max(28, ((item.endMin - item.startMin) / 60) * HOUR_PX);
        const leftPct = (item.col / item.totalCols) * 100;
        const widthPct = (1 / item.totalCols) * 100;
        const timeStr = (ev.startTime || "") + (ev.endTime ? ("–" + ev.endTime) : "");
        html.push(
          '<button type="button" class="cal-dayview-event" style="top:' + topPx.toFixed(1) + "px;height:" + heightPx.toFixed(1) + "px;left:calc(" + leftPct.toFixed(2) + "% + 2px);width:calc(" + widthPct.toFixed(2) + "% - 4px);border-left-color:" + api.escapeHtml(evColor) + ';" data-cal-ev="' + api.escapeHtml(ev.id) + '">' +
          '  <div class="cal-event-title">' + api.escapeHtml((timeStr ? timeStr + " " : "") + (ev.title || "(無標題)")) + "</div>" +
          "</button>"
        );
      });
      html.push("</div></div></div>");
    }

    mainEl.innerHTML = html.join("");
    bindCalModeTabs();

    document.getElementById("btnCalPrev").addEventListener("click", function () {
      calAnchor = calView === "month" ? shiftIsoMonth(calAnchor, -1) : shiftIsoDate(calAnchor, calView === "week" ? -7 : -1);
      loadCalendar();
    });
    document.getElementById("btnCalToday").addEventListener("click", function () {
      calAnchor = api.todayIsoTaipei(0);
      calMonthSelectedDate = calAnchor;
      loadCalendar();
    });
    document.getElementById("btnCalNext").addEventListener("click", function () {
      calAnchor = calView === "month" ? shiftIsoMonth(calAnchor, 1) : shiftIsoDate(calAnchor, calView === "week" ? 7 : 1);
      loadCalendar();
    });
    mainEl.querySelectorAll("[data-cal-view]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const nextView = btn.getAttribute("data-cal-view");
        if (nextView && nextView !== calView) {
          calView = nextView;
          loadCalendar();
        }
      });
    });
    document.getElementById("btnCalSources").addEventListener("click", openCalendarSources);

    mainEl.querySelectorAll("[data-cal-month-day]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        calMonthSelectedDate = btn.getAttribute("data-cal-month-day");
        renderCalendar(data);
      });
    });
    const goDayBtn = document.getElementById("btnMonthGoDay");
    if (goDayBtn) {
      goDayBtn.addEventListener("click", function () {
        calAnchor = calMonthSelectedDate;
        calView = "day";
        loadCalendar();
      });
    }
    const goEditSlotsBtn = document.getElementById("btnMonthEditSlots");
    if (goEditSlotsBtn) {
      goEditSlotsBtn.addEventListener("click", function () {
        calMode = "slots_editor";
        slotsEditorDate = calMonthSelectedDate;
        loadSlotsEditor();
      });
    }

    mainEl.querySelectorAll("[data-cal-src]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const sid = btn.getAttribute("data-cal-src");
        if (calHidden.has(sid)) calHidden.delete(sid);
        else calHidden.add(sid);
        saveCalHidden(calHidden);
        renderCalendar(data);
      });
    });

    mainEl.querySelectorAll("[data-cal-ev]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const evId = btn.getAttribute("data-cal-ev");
        const ev = visibleEvents.find(function (x) { return x.id === evId; });
        if (!ev) return;
        const srcName = (sourceMap[ev.sourceId] && sourceMap[ev.sourceId].name) || "";
        if (ev.kind === "booking") {
          openCalendarBookingModal(ev);
        } else {
          openCalendarEventModal(ev, srcName);
        }
      });
    });
  }

  // ---------- 店家手動編輯客人空檔（與客人查空檔同介面＋直接編輯） ----------
  async function loadSlotsEditor() {
    subView = null;
    setNavActive("calendar");
    calMode = "slots_editor";
    renderLoading();
    const pair = await Promise.all([
      api.apiGetSlots({ fresh: true }),
      api.apiPost("staff_booking_settings", { op: "get" }, authCtx)
    ]);
    const slotsRes = pair[0];
    const bsRes = pair[1];
    if (bsRes && bsRes.error === "not_admin") return renderNotAdmin(bsRes.message);
    if (!slotsRes || !slotsRes.ok) {
      mainEl.innerHTML = renderCalModeTabsHtml() + '<div class="card"><p class="muted">' + api.escapeHtml((slotsRes && slotsRes.message) || "無法讀取空檔資料") + '</p><button type="button" class="btn btn-primary btn-sm" id="btnSlotsRetry">重新讀取</button></div>';
      bindCalModeTabs();
      const rb = document.getElementById("btnSlotsRetry");
      if (rb) rb.addEventListener("click", loadSlotsEditor);
      return;
    }
    slotsEditorData = slotsRes;
    slotsEditorRules = (bsRes && bsRes.ok && bsRes.settings && bsRes.settings.daySlotRules) || {};
    renderSlotsEditor();
  }

  function editorPetRuleBadge(rule) {
    if (rule === "dog_only") return '<span class="pill" style="white-space:nowrap;background:#DBEAFE;color:#1E40AF;border:1px solid #93C5FD;">🐶 僅限狗</span>';
    if (rule === "cat_only") return '<span class="pill" style="white-space:nowrap;background:#FCE7F3;color:#9D174D;border:1px solid #F9A8D4;">🐱 僅限貓</span>';
    return '<span class="pill" style="white-space:nowrap;background:#F3F4F6;color:#4B5563;border:1px solid #E5E7EB;">🐾 貓狗都可以</span>';
  }

  function editorSlotPetNote(rule) {
    if (rule === "dog_only") return '<span style="font-size:11.5px;font-weight:700;color:#1E40AF;white-space:nowrap;">🐶 僅限狗</span>';
    if (rule === "cat_only") return '<span style="font-size:11.5px;font-weight:700;color:#9D174D;white-space:nowrap;">🐱 僅限貓</span>';
    return '<span style="font-size:11.5px;font-weight:600;color:#6B7280;white-space:nowrap;">🐾 貓狗都可以</span>';
  }

  async function saveEditorRule(params, toastMsg) {
    const res = await api.apiPost("staff_update_day_rule", params, authCtx);
    if (!res || !res.ok) {
      api.showToast(api.errorText(res && res.error, res && res.message));
      return false;
    }
    if (res.daySlotRules) slotsEditorRules = res.daySlotRules;
    api.showToast(toastMsg || "✅ 已更新客人空檔");
    const freshSlots = await api.apiGetSlots({ fresh: true });
    if (freshSlots && freshSlots.ok) slotsEditorData = freshSlots;
    renderSlotsEditor();
    return true;
  }

  function openSlotRuleModal(dayObj, slotObj) {
    const dateStr = dayObj.date;
    const timeStr = slotObj.time;
    const sKey = dateStr + "_" + timeStr;
    const sRule = slotsEditorRules[sKey] || {};
    const dRule = slotsEditorRules[dateStr] || {};
    const isExtra = Array.isArray(dRule.extraSlots) && dRule.extraSlots.indexOf(timeStr) !== -1;
    const hasManual = Boolean(sRule.closed || sRule.full || sRule.open || sRule.petRule !== undefined);
    const effRule = slotObj.petRule !== undefined ? slotObj.petRule : dayObj.petRule;
    const statusLabel = slotObj.status === "available" ? "可預約" : (slotObj.status === "full" ? "已滿" : "不開放");
    const petLabel = effRule === "dog_only" ? "🐶 僅限狗" : (effRule === "cat_only" ? "🐱 僅限貓" : "🐾 貓狗皆可");
    const manualHint = sRule.closed
      ? "（手動關閉）"
      : (sRule.full
        ? "（手動設為已滿）"
        : (sRule.open
          ? "（手動開放）"
          : (dayObj.defaultFull ? "（依整天滿約設定）" : "（依行事曆自動）")));

    openSheetModal("編輯空檔｜" + dayObj.label + "（週" + dayObj.weekdayLabel + "）" + timeStr, function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<div class="notice-banner" style="margin-bottom:12px;">' +
        '  目前客人看到：<strong>' + statusLabel + "</strong>・" + petLabel + " " + manualHint +
        "</div>" +
        '<div style="display:flex;flex-direction:column;gap:8px;">' +
        '  <button type="button" class="btn btn-green" data-ed-act="open_both">✅ 開放預約（貓狗皆可）</button>' +
        '  <button type="button" class="btn btn-outline" data-ed-act="open_dog">🐶 開放預約（僅限狗）</button>' +
        '  <button type="button" class="btn btn-outline" data-ed-act="open_cat">🐱 開放預約（僅限貓）</button>' +
        '  <button type="button" class="btn btn-secondary" data-ed-act="full">🚫 標記為「已滿」</button>' +
        '  <button type="button" class="btn btn-danger" data-ed-act="closed">🔒 手動關閉（不開放）</button>' +
        (hasManual ? '  <button type="button" class="btn btn-outline" data-ed-act="auto">🔄 恢復系統自動（依行事曆）</button>' : "") +
        (isExtra ? '  <button type="button" class="btn btn-danger" data-ed-act="remove_extra">🗑️ 移除此加開時段</button>' : "") +
        "</div>";

      bodyEl.querySelectorAll("[data-ed-act]").forEach(function (btn) {
        btn.addEventListener("click", async function () {
          const act = btn.getAttribute("data-ed-act");
          bodyEl.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
          let payload = { date: dateStr, time: timeStr };
          let msg = "✅ 已更新 " + dayObj.label + " " + timeStr;
          if (act === "open_both") {
            payload.mode = "open"; payload.petRule = "";
            msg = "✅ " + dayObj.label + " " + timeStr + " 已開放（貓狗皆可）";
          } else if (act === "open_dog") {
            payload.mode = "open"; payload.petRule = "dog_only";
            msg = "✅ " + dayObj.label + " " + timeStr + " 設為「僅限狗」";
          } else if (act === "open_cat") {
            payload.mode = "open"; payload.petRule = "cat_only";
            msg = "✅ " + dayObj.label + " " + timeStr + " 設為「僅限貓」";
          } else if (act === "full") {
            payload.mode = "full";
            msg = "🚫 " + dayObj.label + " " + timeStr + " 已設為「已滿」";
          } else if (act === "closed") {
            payload.mode = "closed";
            msg = "🔒 " + dayObj.label + " " + timeStr + " 已手動關閉";
          } else if (act === "auto") {
            payload.mode = "auto";
            msg = "🔄 " + dayObj.label + " " + timeStr + " 已恢復系統自動";
          } else if (act === "remove_extra") {
            payload.mode = "remove_extra_slot";
            msg = "🗑️ 已移除加開時段 " + timeStr;
          }
          closeFn();
          await saveEditorRule(payload, msg);
        });
      });
    });
  }

  function renderSlotsEditor() {
    const data = slotsEditorData || {};
    const days = data.days || [];
    if (!days.length) {
      mainEl.innerHTML = renderCalModeTabsHtml() + '<div class="card"><p class="muted">目前沒有開放日期</p></div>';
      bindCalModeTabs();
      return;
    }
    if (!slotsEditorDate || !days.some(function (d) { return d.date === slotsEditorDate; })) {
      slotsEditorDate = days[0].date;
    }
    const activeDay = days.find(function (d) { return d.date === slotsEditorDate; }) || days[0];
    const dayRule = slotsEditorRules[activeDay.date] || {};
    const hasSlotManual = Object.keys(slotsEditorRules).some(function (k) { return k.indexOf(activeDay.date + "_") === 0; });
    const hasDayManual = Boolean(dayRule.closed || dayRule.open || dayRule.full || dayRule.petRule || hasSlotManual);

    const html = [];
    html.push(renderCalModeTabsHtml());
    html.push(
      '<div class="notice-banner" style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;">' +
      '  <span>與客人「查空檔」同介面，點日期或時段格子就能直接編輯開關。</span>' +
      '  <button type="button" class="btn btn-outline btn-sm" id="btnEdRefresh" style="flex-shrink:0;">重整</button>' +
      "</div>"
    );

    html.push('<div class="date-strip" id="edDateStrip">');
    days.forEach(function (d) {
      const cls = ["date-pill"];
      if (d.date === activeDay.date) cls.push("active");
      if (d.closed) cls.push("closed");
      const dotClass = d.closed || !d.hasAvailable ? "dot-indicator dot-closed" : "dot-indicator dot-avail";
      const ruleShort = d.petRule === "dog_only" ? "🐶限狗" : (d.petRule === "cat_only" ? "🐱限貓" : "");
      const dRuleObj = slotsEditorRules[d.date] || {};
      const hasAnyRule = Boolean(dRuleObj.closed || dRuleObj.open || dRuleObj.full || dRuleObj.petRule || (dRuleObj.extraSlots && dRuleObj.extraSlots.length) || Object.keys(slotsEditorRules).some(function (k) { return k.indexOf(d.date + "_") === 0; }));
      const subText = (d.closed ? (d.closedReason || "公休") : (ruleShort || (d.defaultFull && !d.hasAvailable ? "已滿" : ("(" + d.weekdayLabel + ")")))) + (hasAnyRule ? "✎" : "");
      html.push(
        '<button type="button" class="' + cls.join(" ") + '" data-ed-date="' + api.escapeHtml(d.date) + '">' +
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
      '  <span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' + editorPetRuleBadge(activeDay.petRule) +
      (activeDay.defaultFull && !activeDay.closed ? '  <span class="pill" style="background:#FEF3C7;color:#92400E;border:1px solid #FCD34D;">預設滿約</span>' : "") +
      (activeDay.closed ? '  <span class="pill">公休中</span>' : "") + "</span>" +
      "</h2>"
    );

    const isFullSelected = !activeDay.closed && Boolean(activeDay.defaultFull);
    const isBothSelected = !activeDay.closed && !activeDay.defaultFull && !activeDay.petRule;
    const isDogSelected = !activeDay.closed && !activeDay.defaultFull && activeDay.petRule === "dog_only";
    const isCatSelected = !activeDay.closed && !activeDay.defaultFull && activeDay.petRule === "cat_only";
    const isClosedSelected = Boolean(activeDay.closed);

    html.push(
      '<div style="margin-bottom:12px;">' +
      '  <div class="field-hint" style="margin:0 0 6px;">整天快速開關（對這天所有格子生效）：</div>' +
      '  <div class="chips-grid">' +
      '    <button type="button" class="chip chip-sm ' + (isBothSelected ? "selected" : "") + '" data-ed-day="open_both">🐾 開放・貓狗皆可</button>' +
      '    <button type="button" class="chip chip-sm ' + (isDogSelected ? "selected" : "") + '" data-ed-day="dog_only">🐶 整天僅限狗</button>' +
      '    <button type="button" class="chip chip-sm ' + (isCatSelected ? "selected" : "") + '" data-ed-day="cat_only">🐱 整天僅限貓</button>' +
      '    <button type="button" class="chip chip-sm ' + (isFullSelected ? "selected" : "") + '" data-ed-day="full">🚫 全選滿約</button>' +
      '    <button type="button" class="chip chip-sm ' + (isClosedSelected ? "selected" : "") + '" data-ed-day="closed">🛌 整天公休</button>' +
      (hasDayManual ? '<button type="button" class="chip chip-sm" data-ed-day="auto">🔄 恢復週設定</button>' : "") +
      "  </div>" +
      "</div>"
    );

    if (activeDay.closed) {
      html.push(
        '<div style="text-align:center;padding:18px 8px;background:var(--surface-soft);border-radius:12px;">' +
        '  <div style="font-size:32px;margin-bottom:6px;">🛌</div>' +
        '  <div style="font-weight:700;margin-bottom:4px;">這天目前對客人顯示為「' + api.escapeHtml(activeDay.closedReason || "公休") + "」</div>" +
        '  <div class="muted" style="margin-bottom:12px;">想臨時接單的話，點上方或下方按鈕即可立即開放！</div>' +
        '  <button type="button" class="btn btn-green btn-sm" id="btnEdForceOpenDay">✅ 臨時開放這天接單</button>' +
        "</div>"
      );
    } else if (!activeDay.slots || activeDay.slots.length === 0) {
      html.push('<p class="muted" style="text-align:center;padding:16px 0;">這天沒有時段，可點下方加開臨時時段</p>');
    } else {
      html.push('<div class="field-hint" style="margin:0 0 8px;">點擊任一時段卡片即可單格開關／設已滿／限狗限貓：</div>');
      html.push('<div class="slots-grid">');
      activeDay.slots.forEach(function (slot) {
        const sKey = activeDay.date + "_" + slot.time;
        const sRule = slotsEditorRules[sKey] || {};
        const isManual = Boolean(sRule.closed || sRule.full || sRule.open || sRule.petRule !== undefined);
        const slotRule = slot.petRule !== undefined ? slot.petRule : activeDay.petRule;
        const cardCls = slot.status === "available" ? "slot-available" : (slot.status === "full" ? "slot-full" : "slot-unavailable");
        const statusText = slot.status === "available" ? "可選 ✎" : (slot.status === "full" ? "已滿 ✎" : "不開放 ✎");
        html.push(
          '<button type="button" class="slot-card ' + cardCls + (isManual ? " is-manual" : "") + '" data-ed-slot="' + api.escapeHtml(slot.time) + '">' +
          '  <span style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;">' +
          '    <span class="slot-time">' + api.escapeHtml(slot.time) + "</span>" +
          (slot.status === "available" ? ("    " + editorSlotPetNote(slotRule)) : (isManual ? '<span class="slot-edit-tag">手動設定</span>' : "")) +
          "  </span>" +
          '  <span class="slot-badge" style="white-space:nowrap;flex-shrink:0;">' + statusText + "</span>" +
          "</button>"
        );
      });
      html.push("</div>");
    }

    html.push(
      '<div class="btn-row" style="margin-top:12px;">' +
      '  <button type="button" class="btn btn-outline btn-sm" id="btnEdAddExtra">＋ 加開臨時時段</button>' +
      '  <button type="button" class="btn btn-secondary btn-sm" id="btnEdGoWeeklySettings">⚙️ 每週公休／營業時間</button>' +
      "</div>"
    );
    html.push("</div>");
    mainEl.innerHTML = html.join("");
    bindCalModeTabs();

    const refBtn = document.getElementById("btnEdRefresh");
    if (refBtn) refBtn.addEventListener("click", loadSlotsEditor);

    const strip = document.getElementById("edDateStrip");
    if (strip) {
      strip.querySelectorAll("[data-ed-date]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          slotsEditorDate = btn.getAttribute("data-ed-date");
          renderSlotsEditor();
        });
      });
      const activePill = strip.querySelector(".date-pill.active");
      if (activePill && typeof activePill.scrollIntoView === "function") {
        activePill.scrollIntoView({ inline: "center", block: "nearest" });
      }
    }

    mainEl.querySelectorAll("[data-ed-day]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const act = btn.getAttribute("data-ed-day");
        mainEl.querySelectorAll("[data-ed-day]").forEach(function (b) { b.disabled = true; });
        let payload = { date: activeDay.date, time: "" };
        let msg = "";
        if (act === "open_both") {
          payload.mode = "open"; payload.petRule = "";
          msg = "✅ " + activeDay.label + " 已設為「開放・貓狗皆可」";
        } else if (act === "dog_only") {
          payload.mode = "open"; payload.petRule = "dog_only";
          msg = "🐶 " + activeDay.label + " 已設為「整天僅限狗」";
        } else if (act === "cat_only") {
          payload.mode = "open"; payload.petRule = "cat_only";
          msg = "🐱 " + activeDay.label + " 已設為「整天僅限貓」";
        } else if (act === "full") {
          payload.mode = "full";
          msg = "🚫 " + activeDay.label + " 已設為「全選滿約」（點單格可個別開放）";
        } else if (act === "closed") {
          payload.mode = "closed";
          msg = "🛌 " + activeDay.label + " 已設為「整天公休」";
        } else if (act === "auto") {
          payload.mode = "auto";
          msg = "🔄 " + activeDay.label + " 已恢復每週營業設定";
        }
        await saveEditorRule(payload, msg);
      });
    });

    const forceOpenBtn = document.getElementById("btnEdForceOpenDay");
    if (forceOpenBtn) {
      forceOpenBtn.addEventListener("click", async function () {
        forceOpenBtn.disabled = true;
        await saveEditorRule({ date: activeDay.date, time: "", mode: "open", petRule: "" }, "✅ " + activeDay.label + " 已臨時開放接單");
      });
    }

    mainEl.querySelectorAll("[data-ed-slot]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const tm = btn.getAttribute("data-ed-slot");
        const slotObj = (activeDay.slots || []).find(function (s) { return s.time === tm; });
        if (slotObj) openSlotRuleModal(activeDay, slotObj);
      });
    });

    document.getElementById("btnEdAddExtra").addEventListener("click", async function () {
      const hm = await promptSheet(
        "加開臨時時段｜" + activeDay.label,
        "請輸入要加開的時段（24 小時制 HH:mm，例如 09:00 或 20:00）：",
        { placeholder: "例如 20:00", defaultValue: "20:00", confirmText: "加開時段", confirmClass: "btn-green" }
      );
      if (!hm) return;
      const cleanHm = hm.trim().replace("：", ":");
      if (!/^\d{1,2}:\d{2}$/.test(cleanHm)) {
        return api.showToast("時間格式請填 HH:mm（例如 20:00）");
      }
      const normHm = cleanHm.split(":")[0].padStart(2, "0") + ":" + cleanHm.split(":")[1];
      await saveEditorRule({ date: activeDay.date, time: normHm, mode: "add_extra_slot" }, "✅ 已加開 " + activeDay.label + " " + normHm);
    });

    document.getElementById("btnEdGoWeeklySettings").addEventListener("click", openBookingSettings);
  }

  async function openCalendarSources() {
    subView = { kind: "calendar_sources" };
    setNavActive("calendar");
    renderLoading();
    const res = await api.apiPost("staff_calendar_sources", { op: "list" }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      mainEl.innerHTML =
        '<button type="button" class="btn btn-secondary btn-sm" id="btnCalSrcBackErr" style="margin-bottom:10px;">‹ 返回行事曆</button>' +
        '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p></div>";
      document.getElementById("btnCalSrcBackErr").addEventListener("click", loadCalendar);
      return;
    }
    renderCalendarSources(res);
  }

  function renderCalendarSources(data) {
    const sources = data.sources || [];
    const sheetReady = Boolean(data.sheetReady);
    const html = [];

    html.push(
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;">' +
      '  <button type="button" class="btn btn-secondary btn-sm" id="btnCalSrcBack">‹ 返回行事曆</button>' +
      '  <button type="button" class="btn btn-primary btn-sm" id="btnCalSrcAdd"' + (sheetReady ? "" : " disabled") + ">＋ 新增日曆</button>" +
      "</div>"
    );

    if (!sheetReady) {
      html.push(
        '<div class="alert-box">' +
        '  <div class="alert-box-body">試算表還沒有『日曆來源』分頁，請先在試算表執行選單『初始化試算表結構』</div>' +
        "</div>"
      );
    }

    html.push(
      '<div class="notice-banner">' +
      "Google 日曆要分享給 n8n 使用的 Google 帳號；『預約寫入』要有『變更活動』權限，只能有一個。訂閱網址（iCloud、Outlook 的 .ics）是機密，存好後畫面只顯示網域。" +
      "</div>"
    );

    if (sources.length === 0) {
      html.push('<div class="card" style="text-align:center;"><p class="muted" style="margin:0;">尚未設定任何日曆來源</p></div>');
    } else {
      sources.forEach(function (src) {
        const dotColor = safeColor(src.color, "#4285F4");
        const typeLabel = src.type === "ics" ? "訂閱網址" : "Google";
        const valText = src.type === "ics" ? (src.valueMasked || "") : (src.value || src.valueMasked || "");
        html.push('<div class="card">');
        html.push(
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">' +
          '  <div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
          '    <span class="cal-chip-dot" style="background:' + api.escapeHtml(dotColor) + ';"></span>' +
          '    <strong style="word-break:break-word;">' + api.escapeHtml(src.name || "") + "</strong>" +
          "  </div>" +
          '  <span class="pill ' + (src.enabled ? "pill-green" : "pill-amber") + '">' + (src.enabled ? "啟用" : "停用") + "</span>" +
          "</div>" +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;">' +
          '  <span class="pill">' + api.escapeHtml(typeLabel) + "</span>" +
          '  <span class="pill">' + api.escapeHtml(src.purpose || "只顯示") + "</span>" +
          "</div>" +
          (valText ? '<div class="muted" style="font-size:12px;word-break:break-all;margin-bottom:4px;">' + api.escapeHtml(valText) + "</div>" : "") +
          (src.legacy ? '<div class="field-hint" style="margin-bottom:6px;">（從舊設定 calendar_id 帶入）</div>' : "") +
          '<div class="btn-row" style="margin-top:8px;">' +
          '  <button type="button" class="btn btn-outline btn-sm" data-src-edit="' + api.escapeHtml(src.sourceId) + '">編輯</button>' +
          '  <button type="button" class="btn btn-secondary btn-sm" data-src-test="' + api.escapeHtml(src.sourceId) + '">測試連線</button>' +
          (src.legacy ? "" : '  <button type="button" class="btn btn-danger btn-sm" data-src-del="' + api.escapeHtml(src.sourceId) + '">刪除</button>') +
          "</div>"
        );
        html.push("</div>");
      });
    }

    mainEl.innerHTML = html.join("");

    document.getElementById("btnCalSrcBack").addEventListener("click", loadCalendar);
    document.getElementById("btnCalSrcAdd").addEventListener("click", function () {
      openCalendarSourceModal(null);
    });

    mainEl.querySelectorAll("[data-src-edit]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const sid = btn.getAttribute("data-src-edit");
        const found = sources.find(function (s) { return s.sourceId === sid; });
        if (found) openCalendarSourceModal(found);
      });
    });

    mainEl.querySelectorAll("[data-src-test]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const sid = btn.getAttribute("data-src-test");
        const found = sources.find(function (s) { return s.sourceId === sid; });
        if (!found) return;
        btn.disabled = true;
        const res = await api.apiPost("staff_calendar_sources", {
          op: "test",
          source: { sourceId: found.sourceId, type: found.type, value: found.value || "" }
        }, authCtx);
        btn.disabled = false;
        if (res && res.ok && res.test) {
          if (res.test.ok) {
            const countSuffix = typeof res.test.eventCount === "number" ? "（" + res.test.eventCount + " 筆行程）" : "";
            api.showToast("✅ 讀得到：" + (res.test.calendarName || "") + countSuffix);
          } else {
            api.showToast("❌ " + (res.test.message || "連線失敗"));
          }
        } else {
          api.showToast("❌ " + api.errorText(res && res.error, res && res.message));
        }
      });
    });

    mainEl.querySelectorAll("[data-src-del]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const sid = btn.getAttribute("data-src-del");
        const found = sources.find(function (s) { return s.sourceId === sid; });
        if (!found) return;
        const confirmed = await confirmSheet(
          "刪除日曆來源",
          "確定要刪除「" + (found.name || sid) + "」嗎？",
          { confirmText: "確定刪除", confirmClass: "btn-danger" }
        );
        if (!confirmed) return;
        btn.disabled = true;
        const res = await api.apiPost("staff_calendar_sources", { op: "delete", sourceId: sid }, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          return api.showToast(api.errorText(res && res.error, res && res.message));
        }
        api.showToast("已刪除");
        openCalendarSources();
      });
    });
  }

  function openCalendarSourceModal(src) {
    const isEdit = Boolean(src && src.sourceId);
    const cur = src || {
      name: "",
      type: "google",
      value: "",
      purpose: "只顯示",
      color: "#4285F4",
      enabled: true
    };
    openSheetModal(isEdit ? "編輯日曆來源" : "新增日曆來源", function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<div class="form-group">' +
        '  <label class="form-label">名稱<span class="req-star">*</span></label>' +
        '  <input class="form-input" id="csName" placeholder="例如：美容預約" value="' + api.escapeHtml(cur.name || "") + '">' +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">類型</label>' +
        '  <select class="form-select" id="csType">' +
        '    <option value="google"' + (cur.type !== "ics" ? " selected" : "") + ">Google 日曆</option>" +
        '    <option value="ics"' + (cur.type === "ics" ? " selected" : "") + ">訂閱網址 .ics</option>" +
        "  </select>" +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">日曆ID或網址</label>' +
        '  <input class="form-input" id="csValue" value="' + api.escapeHtml(cur.type === "ics" ? "" : (cur.value || "")) + '">' +
        '  <div class="field-hint" id="csValueHint"></div>' +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">用途</label>' +
        '  <select class="form-select" id="csPurpose">' +
        ["預約寫入", "算忙碌", "只顯示"].map(function (p) {
          return '<option value="' + p + '"' + (cur.purpose === p ? " selected" : "") + ">" + p + "</option>";
        }).join("") +
        "  </select>" +
        '  <div class="field-hint">預約寫入＝線上預約寫進這個日曆，只能一個；算忙碌＝行程會擋住客人的空檔；只顯示＝只在這裡看，不擋空檔</div>' +
        "</div>" +
        '<div class="form-group" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">' +
        '  <label class="form-label" style="margin:0;">顏色</label>' +
        '  <input type="color" id="csColor" value="' + api.escapeHtml(safeColor(cur.color, "#4285F4")) + '" style="width:56px;height:38px;border:1px solid var(--border);border-radius:8px;background:#FFF;cursor:pointer;">' +
        "</div>" +
        '<label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;">' +
        '  <input type="checkbox" id="csEnabled"' + (cur.enabled !== false ? " checked" : "") + ' style="width:20px;height:20px;">' +
        "  <span>啟用此日曆來源</span>" +
        "</label>" +
        '<div id="csFeedback" class="field-hint" style="margin-bottom:10px;"></div>' +
        '<div class="btn-row">' +
        '  <button type="button" class="btn btn-secondary" id="btnCsTest">測試連線</button>' +
        '  <button type="button" class="btn btn-primary" id="btnCsSave">儲存</button>' +
        "</div>";

      const typeEl = document.getElementById("csType");
      const valEl = document.getElementById("csValue");
      const hintEl = document.getElementById("csValueHint");
      const purposeEl = document.getElementById("csPurpose");
      const fbEl = document.getElementById("csFeedback");

      function syncTypeUi() {
        const t = typeEl.value;
        if (t === "ics") {
          valEl.placeholder = "webcal:// 或 https://…ics";
          hintEl.textContent = (isEdit && cur.type === "ics") ? "留空＝沿用原本的網址" : "";
        } else {
          valEl.placeholder = "xxxx@group.calendar.google.com 或 primary";
          hintEl.textContent = "";
        }
      }
      syncTypeUi();
      typeEl.addEventListener("change", syncTypeUi);

      document.getElementById("btnCsTest").addEventListener("click", async function () {
        const t = typeEl.value;
        const v = valEl.value.trim();
        fbEl.textContent = "測試中…";
        fbEl.style.color = "var(--muted)";
        const res = await api.apiPost("staff_calendar_sources", {
          op: "test",
          source: { sourceId: isEdit ? cur.sourceId : undefined, type: t, value: v }
        }, authCtx);
        if (res && res.ok && res.test) {
          if (res.test.ok) {
            const countSuffix = typeof res.test.eventCount === "number" ? "（" + res.test.eventCount + " 筆行程）" : "";
            fbEl.textContent = "✅ 讀得到：" + (res.test.calendarName || "") + countSuffix;
            fbEl.style.color = "var(--green)";
          } else {
            fbEl.textContent = "❌ " + (res.test.message || "連線失敗");
            fbEl.style.color = "var(--red)";
          }
        } else {
          fbEl.textContent = "❌ " + api.errorText(res && res.error, res && res.message);
          fbEl.style.color = "var(--red)";
        }
      });

      document.getElementById("btnCsSave").addEventListener("click", async function () {
        const name = document.getElementById("csName").value.trim();
        const type = typeEl.value;
        const value = valEl.value.trim();
        const purpose = purposeEl.value;
        const color = document.getElementById("csColor").value;
        const enabled = document.getElementById("csEnabled").checked;

        if (!name) {
          fbEl.textContent = "請輸入名稱";
          fbEl.style.color = "var(--red)";
          return api.showToast("請輸入名稱");
        }
        if (type === "ics" && purpose === "預約寫入") {
          fbEl.textContent = "訂閱網址（.ics）為唯讀，用途不能選「預約寫入」";
          fbEl.style.color = "var(--red)";
          return api.showToast("訂閱網址不能設為預約寫入");
        }

        const payload = {
          name: name,
          type: type,
          value: value,
          purpose: purpose,
          color: color,
          enabled: enabled
        };
        if (isEdit) payload.sourceId = cur.sourceId;

        const res = await api.apiPost("staff_calendar_sources", { op: "save", source: payload }, authCtx);
        if (!res || !res.ok) {
          const msg = (res && res.message) || api.errorText(res && res.error, res && res.message);
          fbEl.textContent = msg;
          fbEl.style.color = "var(--red)";
          return api.showToast(msg);
        }
        api.showToast("已儲存");
        closeFn();
        openCalendarSources();
      });
    });
  }

  // ---------- 第二波功能：毛孩病歷、快速補單、MOZE 結帳記帳、B 版營收統計 ----------
  function openAddMedicalModal(pet, tags, groomers, onDone) {
    openSheetModal("新增病歷紀錄｜" + (pet.name || ""), function (bodyEl, closeFn) {
      const tagChips = tags.map(function (t, i) {
        return '<button type="button" class="chip chip-sm ' + (i === 0 ? "selected" : "") + '" data-med-tag="' + api.escapeHtml(t) + '">' + api.escapeHtml(t) + "</button>";
      }).join("");
      const groomerOpts = groomers.map(function (g) {
        return '<option value="' + api.escapeHtml(g) + '">' + api.escapeHtml(g) + "</option>";
      }).join("");
      bodyEl.innerHTML =
        '<div class="form-group">' +
        '  <label class="form-label">事件日期（可選過去日期補登）</label>' +
        '  <input class="form-input" id="medDate" type="date" value="' + api.escapeHtml(api.todayIsoTaipei(0)) + '">' +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">分類標籤</label>' +
        '  <div class="chips-grid" id="medTagGrid">' + tagChips + "</div>" +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">記錄者（美容師）</label>' +
        '  <select class="form-input" id="medRecorder">' + groomerOpts + "</select>" +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">紀錄來源</label>' +
        '  <select class="form-input" id="medSource"><option value="現場紀錄">現場紀錄</option><option value="補登舊紀錄">補登舊紀錄</option></select>' +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">事件內容</label>' +
        '  <textarea class="form-textarea" id="medContent" placeholder="例如：右耳輕微發紅、吹風機對臉會緊張…"></textarea>' +
        "</div>" +
        '<div class="btn-row">' +
        '  <button type="button" class="btn btn-secondary" id="medCancel">取消</button>' +
        '  <button type="button" class="btn btn-primary" id="medSave">儲存病歷</button>' +
        "</div>";

      let selectedTag = tags[0] || "其他";
      bodyEl.querySelectorAll("[data-med-tag]").forEach(function (b) {
        b.addEventListener("click", function () {
          selectedTag = b.getAttribute("data-med-tag");
          bodyEl.querySelectorAll("[data-med-tag]").forEach(function (x) {
            x.classList.toggle("selected", x === b);
          });
        });
      });
      document.getElementById("medCancel").addEventListener("click", closeFn);
      document.getElementById("medSave").addEventListener("click", async function () {
        const content = String(document.getElementById("medContent").value || "").trim();
        if (!content) return api.showToast("請填寫事件內容");
        const btn = document.getElementById("medSave");
        btn.disabled = true;
        btn.textContent = "儲存中…";
        const res = await api.apiPost("staff_medical_add", {
          petId: pet.petId,
          eventDate: document.getElementById("medDate").value,
          tag: selectedTag,
          recorder: document.getElementById("medRecorder").value,
          source: document.getElementById("medSource").value,
          content: content
        }, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          btn.textContent = "儲存病歷";
          return api.showToast(api.errorText(res && res.error, res && res.message));
        }
        api.showToast("✅ 病歷已儲存");
        closeFn();
        if (onDone) onDone();
      });
    });
  }

  function buildRepeatDates(baseDate, mode, count) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDate || "")) return [];
    const n = Math.max(1, Math.min(24, Number(count) || 1));
    if (mode === "none" || n === 1) return [baseDate];
    const parts = baseDate.split("-").map(Number);
    const y = parts[0], m = parts[1], d = parts[2];
    const out = [];
    for (let i = 0; i < n; i++) {
      if (mode === "weekly") {
        out.push(shiftIsoDate(baseDate, i * 7));
      } else if (mode === "biweekly") {
        out.push(shiftIsoDate(baseDate, i * 14));
      } else if (mode === "monthly") {
        const tmIdx = (m - 1) + i;
        const ty = y + Math.floor(tmIdx / 12);
        const tm = (tmIdx % 12) + 1;
        const maxDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
        const td = Math.min(d, maxDay);
        out.push(String(ty) + "-" + String(tm).padStart(2, "0") + "-" + String(td).padStart(2, "0"));
      }
    }
    return out;
  }

  function weekdayZh(iso) {
    const ms = Date.parse(iso + "T12:00:00Z");
    if (isNaN(ms)) return "";
    return ["日", "一", "二", "三", "四", "五", "六"][new Date(ms).getUTCDay()];
  }

  function openQuickBookingModal(data, preset) {
    const pre = preset || {};
    const services = Array.isArray(data && data.serviceCatalog) && data.serviceCatalog.length
      ? data.serviceCatalog : [{ name: "基礎洗澡" }, { name: "日常洗護" }, { name: "全身造型大美容" }];
    const groomers = Array.isArray(data && data.groomers) && data.groomers.length ? data.groomers : ["沙沙", "史丹利"];
    const initDate = pre.date || api.todayIsoTaipei(0);
    const initTime = pre.time || "14:00";
    const initVisitType = pre.visitType === "包月" ? "包月" : "單次";
    openSheetModal("＋ 快速補單（對話轉工作卡）", function (bodyEl, closeFn) {
      bodyEl.innerHTML =
        '<div class="form-group">' +
        '  <label class="form-label">貼上 LINE 對話文字（選填，自動解析手機與時間）</label>' +
        '  <div style="display:flex;gap:6px;">' +
        '    <textarea class="form-textarea" id="qbParseText" style="min-height:56px;flex:1;" placeholder="貼上客人對話，例如：0912345678 12/18 14:00 奶茶洗澡"></textarea>' +
        '    <button type="button" class="btn btn-outline btn-sm" id="qbParseBtn" style="align-self:flex-start;">自動解析</button>' +
        "  </div>" +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">搜尋毛孩名字、LINE 名稱、飼主或手機末三碼</label>' +
        '  <div style="display:flex;gap:6px;">' +
        '    <input class="form-input" id="qbSearch" type="text" value="' + api.escapeHtml(pre.phone || "") + '" placeholder="輸入毛孩名字、LINE 名稱或末三碼">' +
        '    <button type="button" class="btn btn-secondary btn-sm" id="qbLookupBtn">帶出毛孩</button>' +
        "  </div>" +
        "</div>" +
        '<div class="form-group" id="qbPetWrap"></div>' +
        '<div style="display:flex;gap:8px;margin-bottom:10px;">' +
        '  <div style="flex:1;"><label class="form-label">日期</label><input class="form-input" id="qbDate" type="date" value="' + api.escapeHtml(initDate) + '"></div>' +
        '  <div style="flex:1;"><label class="form-label">時段</label><input class="form-input" id="qbTime" type="time" value="' + api.escapeHtml(initTime) + '"></div>' +
        "</div>" +
        '<div style="display:flex;gap:8px;margin-bottom:10px;">' +
        '  <div style="flex:1;"><label class="form-label">服務項目</label><select class="form-input" id="qbService">' + services.map(function (s) {
          return '<option value="' + api.escapeHtml(s.name) + '"' + (pre.service === s.name ? " selected" : "") + ">" + api.escapeHtml(s.name) + "</option>";
        }).join("") + "</select></div>" +
        '  <div style="flex:1;"><label class="form-label">美容師</label><select class="form-input" id="qbGroomer">' + groomers.map(function (g) {
          return '<option value="' + api.escapeHtml(g) + '"' + (pre.groomer === g ? " selected" : "") + ">" + api.escapeHtml(g) + "</option>";
        }).join("") + "</select></div>" +
        "</div>" +
        '<div style="display:flex;gap:8px;margin-bottom:8px;">' +
        '  <div style="flex:1;"><label class="form-label">消費型態</label><select class="form-input" id="qbVisitType"><option value="單次"' + (initVisitType !== "包月" ? " selected" : "") + '>單次</option><option value="包月"' + (initVisitType === "包月" ? " selected" : "") + ">包月</option></select></div>" +
        '  <div style="flex:1;"><label class="form-label">重複補單（包月適用）</label><select class="form-input" id="qbRepeatMode"><option value="none">不重複（單筆）</option><option value="weekly">每週一次（+7天）</option><option value="biweekly">每兩週（+14天）</option><option value="monthly">每月一次（同日）</option></select></div>' +
        "</div>" +
        '<div id="qbRepeatHintWrap" style="margin-bottom:8px;"></div>' +
        '<div class="form-group" id="qbRepeatWrap" style="display:none;background:#faf7f2;border:1px solid var(--border);border-radius:10px;padding:10px;">' +
        '  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
        '    <label class="form-label" style="margin:0;">重複次數</label>' +
        '    <select class="form-input" id="qbRepeatCount" style="width:auto;min-width:110px;padding:6px 10px;">' +
        [2, 3, 4, 6, 8, 12].map(function (n) {
          return '<option value="' + n + '"' + (n === 4 ? " selected" : "") + ">共 " + n + " 次</option>";
        }).join("") +
        "    </select>" +
        "  </div>" +
        '  <div class="field-hint" style="margin:0 0 6px;">可取消勾選公休或不需要的日期：</div>' +
        '  <div class="chips-grid" id="qbRepeatDates"></div>' +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">備註</label>' +
        '  <input class="form-input" id="qbNote" type="text" value="' + api.escapeHtml(pre.note || "") + '" placeholder="對話約定事項…">' +
        "</div>" +
        '<label style="display:flex;align-items:center;gap:8px;margin-bottom:12px;font-size:14px;">' +
        '  <input type="checkbox" id="qbSyncCal" checked> 建立時同步寫入 Google 行事曆' +
        "</label>" +
        '<div class="btn-row">' +
        '  <button type="button" class="btn btn-secondary" id="qbCancel">取消</button>' +
        '  <button type="button" class="btn btn-primary" id="qbSubmit">建立工作卡</button>' +
        "</div>";

      let selectedPhone = "";
      let matchedCustomers = [];
      let lastKeyword = "";

      const updateSubmitLabel = function () {
        const submitBtn = document.getElementById("qbSubmit");
        if (!submitBtn || submitBtn.disabled) return;
        const mode = document.getElementById("qbRepeatMode").value;
        if (mode === "none") {
          submitBtn.textContent = "建立工作卡";
          return;
        }
        const checkedCount = bodyEl.querySelectorAll("[data-qb-rdate]:checked").length;
        submitBtn.textContent = checkedCount > 1 ? ("一次建立 " + checkedCount + " 筆工作卡") : "建立工作卡";
      };

      const renderRepeatPreview = function () {
        const mode = document.getElementById("qbRepeatMode").value;
        const visitType = document.getElementById("qbVisitType").value;
        const hintWrap = document.getElementById("qbRepeatHintWrap");
        const repeatWrap = document.getElementById("qbRepeatWrap");
        if (visitType === "包月" && mode === "none") {
          hintWrap.innerHTML = '<button type="button" class="chip chip-sm" id="qbPresetMonthly">💡 套用包月固定週期（每週 × 4 次）</button>';
          const presetBtn = document.getElementById("qbPresetMonthly");
          if (presetBtn) {
            presetBtn.addEventListener("click", function () {
              document.getElementById("qbRepeatMode").value = "weekly";
              document.getElementById("qbRepeatCount").value = "4";
              renderRepeatPreview();
            });
          }
        } else {
          hintWrap.innerHTML = "";
        }
        if (mode === "none") {
          repeatWrap.style.display = "none";
          updateSubmitLabel();
          return;
        }
        repeatWrap.style.display = "block";
        const baseDate = document.getElementById("qbDate").value || api.todayIsoTaipei(0);
        const count = Number(document.getElementById("qbRepeatCount").value || 4);
        const dates = buildRepeatDates(baseDate, mode, count);
        const datesEl = document.getElementById("qbRepeatDates");
        datesEl.innerHTML = dates.map(function (d) {
          const shortD = d.slice(5).replace("-", "/");
          const wd = weekdayZh(d);
          return '<label class="chip chip-sm" style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" data-qb-rdate="' + api.escapeHtml(d) + '" checked> ' + api.escapeHtml(shortD + " (" + wd + ")") + "</label>";
        }).join("");
        datesEl.querySelectorAll("[data-qb-rdate]").forEach(function (cb) {
          cb.addEventListener("change", updateSubmitLabel);
        });
        updateSubmitLabel();
      };

      document.getElementById("qbVisitType").addEventListener("change", renderRepeatPreview);
      document.getElementById("qbRepeatMode").addEventListener("change", renderRepeatPreview);
      document.getElementById("qbRepeatCount").addEventListener("change", renderRepeatPreview);
      document.getElementById("qbDate").addEventListener("change", renderRepeatPreview);
      renderRepeatPreview();

      const selectCustomer = function (cust, kw, allowBackToList) {
        selectedPhone = cust.phone || "";
        const wrap = document.getElementById("qbPetWrap");
        const activePets = (cust.pets || []).filter(function (p) { return p.status !== "已封存"; });
        const petsList = activePets.length ? activePets : (cust.pets || []);
        if (!petsList.length) {
          wrap.innerHTML = '<p class="muted" style="margin:0;color:var(--red);">此飼主目前沒有毛孩檔案，請先建立顧客單</p>';
          return;
        }
        const kwLower = String(kw || "").trim().toLowerCase();
        const prePetLower = String(pre.petName || "").trim().toLowerCase();
        const hasPetHit = kwLower && petsList.some(function (p) {
          return String(p.name || "").toLowerCase().includes(kwLower);
        });
        const hasPresetHit = prePetLower && petsList.some(function (p) {
          return prePetLower.includes(String(p.name || "").toLowerCase()) && String(p.name || "").trim();
        });
        wrap.innerHTML =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;flex-wrap:wrap;">' +
          '  <span style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;"><span class="pill" style="background:#f0fdf4;color:#166534;">✅ ' + api.escapeHtml(cust.name || "飼主") + "（" + formatPhoneLast3Html(selectedPhone) + "）</span>" + formatLineDisplayPill(cust) + "</span>" +
          (allowBackToList ? '<button type="button" class="btn btn-outline btn-sm" id="qbBackToCustList">重選飼主</button>' : "") +
          "</div>" +
          '<label class="form-label">選擇毛孩（可複選）</label>' +
          '<div class="chips-grid">' +
          petsList.map(function (p, i) {
            const pLower = String(p.name || "").toLowerCase();
            let checked = false;
            if (hasPetHit) checked = pLower.includes(kwLower);
            else if (hasPresetHit) checked = Boolean(pLower && prePetLower.includes(pLower));
            else checked = (i === 0);
            return '<label class="chip chip-sm" style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" data-qb-pet="' + api.escapeHtml(p.petId) + '"' + (checked ? " checked" : "") + "> " + api.escapeHtml(p.name) + (p.breed ? "（" + api.escapeHtml(p.breed) + "）" : "") + "</label>";
          }).join("") +
          "</div>";
        const backBtn = document.getElementById("qbBackToCustList");
        if (backBtn) {
          backBtn.addEventListener("click", function () { renderCustomerChoices(matchedCustomers, kw); });
        }
      };

      const renderCustomerChoices = function (customers, kw) {
        selectedPhone = "";
        const wrap = document.getElementById("qbPetWrap");
        wrap.innerHTML =
          '<label class="form-label">找到 ' + customers.length + ' 筆符合，請先點選飼主：</label>' +
          '<div style="display:flex;flex-direction:column;gap:6px;">' +
          customers.map(function (c, idx) {
            const petNames = (c.pets || []).map(function (p) { return p.name; }).filter(Boolean).join("、");
            const linePill = formatLineDisplayPill(c);
            return (
              '<button type="button" class="btn btn-outline btn-sm" style="justify-content:space-between;text-align:left;gap:8px;flex-wrap:wrap;" data-qb-cust-idx="' + idx + '">' +
              '  <span style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;"><strong>' + api.escapeHtml(c.name || "飼主") + "</strong>" + linePill + "・" + formatPhoneLast3Html(c.phone) + "</span>" +
              '  <span class="muted">🐾 ' + api.escapeHtml(petNames || "無毛孩") + "</span>" +
              "</button>"
            );
          }).join("") +
          "</div>";
        wrap.querySelectorAll("[data-qb-cust-idx]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const idx = Number(btn.getAttribute("data-qb-cust-idx"));
            if (customers[idx]) selectCustomer(customers[idx], kw, true);
          });
        });
      };

      const lookupPets = async function () {
        const kw = String(document.getElementById("qbSearch").value || "").trim();
        if (!kw) return api.showToast("請先輸入毛孩名字、飼主或手機／後三碼");
        lastKeyword = kw;
        selectedPhone = "";
        const wrap = document.getElementById("qbPetWrap");
        wrap.innerHTML = '<p class="muted" style="margin:0;">查詢中…</p>';
        const res = await api.apiPost("staff_search", { keyword: kw }, authCtx);
        const customers = (res && res.ok && Array.isArray(res.customers)) ? res.customers : [];
        matchedCustomers = customers;
        if (!customers.length) {
          wrap.innerHTML = '<p class="muted" style="margin:0;color:var(--red);">找不到符合「' + api.escapeHtml(kw) + '」的毛孩或飼主，請確認名字或手機後三碼</p>';
          return;
        }
        if (customers.length === 1) {
          selectCustomer(customers[0], kw, false);
        } else {
          renderCustomerChoices(customers, kw);
        }
      };

      document.getElementById("qbLookupBtn").addEventListener("click", lookupPets);
      document.getElementById("qbSearch").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          lookupPets();
        }
      });
      if (pre.phone) lookupPets();

      document.getElementById("qbParseBtn").addEventListener("click", function () {
        const txt = String(document.getElementById("qbParseText").value || "");
        const pm = txt.match(/09\d{8}/);
        if (pm) document.getElementById("qbSearch").value = pm[0];
        const dm = txt.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/) || txt.match(/(\d{1,2})[-/](\d{1,2})/);
        if (dm) {
          const yr = dm.length === 4 ? dm[1] : String(new Date().getFullYear());
          const mo = (dm.length === 4 ? dm[2] : dm[1]).padStart(2, "0");
          const dy = (dm.length === 4 ? dm[3] : dm[2]).padStart(2, "0");
          document.getElementById("qbDate").value = yr + "-" + mo + "-" + dy;
        }
        const tm = txt.match(/(\d{1,2}):(\d{2})/);
        if (tm) document.getElementById("qbTime").value = tm[1].padStart(2, "0") + ":" + tm[2];
        document.getElementById("qbNote").value = txt.replace(/\s+/g, " ").trim().slice(0, 120);
        renderRepeatPreview();
        if (pm) lookupPets();
        api.showToast("已自動解析對話欄位");
      });
      document.getElementById("qbCancel").addEventListener("click", closeFn);
      document.getElementById("qbSubmit").addEventListener("click", async function () {
        const petIds = [];
        bodyEl.querySelectorAll("[data-qb-pet]:checked").forEach(function (cb) {
          petIds.push(cb.getAttribute("data-qb-pet"));
        });
        if (!selectedPhone || !petIds.length) return api.showToast("請先帶出並勾選至少一隻毛孩");
        const mode = document.getElementById("qbRepeatMode").value;
        let dates = [document.getElementById("qbDate").value];
        if (mode !== "none") {
          dates = [];
          bodyEl.querySelectorAll("[data-qb-rdate]:checked").forEach(function (cb) {
            dates.push(cb.getAttribute("data-qb-rdate"));
          });
        }
        if (!dates.length) return api.showToast("請至少勾選 1 個預約日期");
        const btn = document.getElementById("qbSubmit");
        btn.disabled = true;
        btn.textContent = "建立中…";
        const res = await api.apiPost("staff_quick_booking", {
          phone: selectedPhone,
          petIds: petIds,
          date: dates[0],
          dates: dates,
          time: document.getElementById("qbTime").value,
          service: document.getElementById("qbService").value,
          groomer: document.getElementById("qbGroomer").value,
          visitType: document.getElementById("qbVisitType").value,
          note: document.getElementById("qbNote").value,
          syncCalendar: document.getElementById("qbSyncCal").checked
        }, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          updateSubmitLabel();
          return api.showToast(api.errorText(res && res.error, res && res.message));
        }
        const createdCount = res.count || (Array.isArray(res.bookings) ? res.bookings.length : 1);
        api.showToast(createdCount > 1 ? ("✅ 已一次建立 " + createdCount + " 筆工作卡！") : "✅ 工作卡已建立！");
        closeFn();
        loadBookings();
      });
    });
  }

  function openCheckoutModal(bk, data) {
    const services = Array.isArray(data && data.serviceCatalog) && data.serviceCatalog.length
      ? data.serviceCatalog : [{ name: bk.service || "基礎洗澡", price: "" }];
    const addons = Array.isArray(data && data.addonCatalog) && data.addonCatalog.length
      ? data.addonCatalog : [{ name: "剃腳底毛", price: "100" }, { name: "拆結", price: "200" }, { name: "藥浴", price: "250" }];
    const groomers = Array.isArray(data && data.groomers) && data.groomers.length ? data.groomers : ["沙沙", "史丹利"];
    const payMethods = Array.isArray(data && data.paymentMethods) && data.paymentMethods.length ? data.paymentMethods : ["現金", "轉帳", "LINE 轉帳"];

    openSheetModal("💳 結帳記帳｜" + (bk.petName || ""), function (bodyEl, closeFn) {
      const preAddons = String(bk.addons || "").split("、").filter(Boolean);
      bodyEl.innerHTML =
        '<div style="display:flex;gap:8px;margin-bottom:10px;">' +
        '  <div style="flex:1;"><label class="form-label">主服務項目</label><select class="form-input" id="ckService">' +
        services.map(function (s) {
          const sel = s.name === bk.service ? " selected" : "";
          const p = s.price ? ("（$" + s.price + "）") : "";
          return '<option value="' + api.escapeHtml(s.name) + '" data-price="' + api.escapeHtml(String(s.price || "").replace(/[^\d]/g, "")) + '"' + sel + ">" + api.escapeHtml(s.name + p) + "</option>";
        }).join("") +
        "  </select></div>" +
        '  <div style="flex:1;"><label class="form-label">美容師</label><select class="form-input" id="ckGroomer">' +
        groomers.map(function (g) {
          return '<option value="' + api.escapeHtml(g) + '"' + (g === bk.groomer ? " selected" : "") + ">" + api.escapeHtml(g) + "</option>";
        }).join("") +
        "  </select></div>" +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">加購子項目（勾選自動加總參考價）</label>' +
        '  <div class="chips-grid">' +
        addons.map(function (a) {
          const checked = preAddons.indexOf(a.name) !== -1 ? " checked" : "";
          const p = a.price ? (" +$" + a.price) : "";
          return '<label class="chip chip-sm" style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" data-ck-addon="' + api.escapeHtml(a.name) + '" data-price="' + api.escapeHtml(String(a.price || "").replace(/[^\d]/g, "")) + '"' + checked + "> " + api.escapeHtml(a.name + p) + "</label>";
        }).join("") +
        "  </div>" +
        "</div>" +
        '<div style="display:flex;gap:8px;margin-bottom:10px;">' +
        '  <div style="flex:1;"><label class="form-label">消費型態</label><select class="form-input" id="ckVisitType"><option value="單次"' + (bk.visitType !== "包月" ? " selected" : "") + '>單次</option><option value="包月"' + (bk.visitType === "包月" ? " selected" : "") + ">包月</option></select></div>" +
        '  <div style="flex:1;"><label class="form-label">收款方式</label><select class="form-input" id="ckPayMethod">' +
        payMethods.map(function (m) {
          return '<option value="' + api.escapeHtml(m) + '"' + (m === bk.paymentMethod ? " selected" : "") + ">" + api.escapeHtml(m) + "</option>";
        }).join("") +
        "  </select></div>" +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">實收金額（NT$）</label>' +
        '  <input class="form-input" id="ckAmount" type="number" inputmode="numeric" value="' + api.escapeHtml(bk.amount !== null && bk.amount !== undefined ? String(bk.amount) : "") + '" placeholder="輸入實收金額">' +
        "</div>" +
        '<div class="form-group">' +
        '  <label class="form-label">結帳備註（內部）</label>' +
        '  <input class="form-input" id="ckNote" type="text" value="' + api.escapeHtml(bk.checkoutNote || "") + '" placeholder="例如：下次建議修腳底毛">' +
        "</div>" +
        '<div class="btn-row">' +
        '  <button type="button" class="btn btn-secondary" id="ckCancel">取消</button>' +
        '  <button type="button" class="btn btn-primary" id="ckSubmit">確認結帳</button>' +
        "</div>";

      const recalc = function () {
        const svcOpt = document.getElementById("ckService").selectedOptions[0];
        let sum = Number((svcOpt && svcOpt.getAttribute("data-price")) || 0);
        bodyEl.querySelectorAll("[data-ck-addon]:checked").forEach(function (cb) {
          sum += Number(cb.getAttribute("data-price") || 0);
        });
        if (sum > 0 && !document.getElementById("ckAmount").dataset.manual) {
          document.getElementById("ckAmount").value = String(sum);
        }
      };
      document.getElementById("ckAmount").addEventListener("input", function () {
        this.dataset.manual = "1";
      });
      document.getElementById("ckService").addEventListener("change", recalc);
      bodyEl.querySelectorAll("[data-ck-addon]").forEach(function (cb) { cb.addEventListener("change", recalc); });
      if (bk.amount === null || bk.amount === undefined) recalc();

      document.getElementById("ckCancel").addEventListener("click", closeFn);
      document.getElementById("ckSubmit").addEventListener("click", async function () {
        const amt = String(document.getElementById("ckAmount").value || "").trim();
        if (amt === "" || isNaN(Number(amt)) || Number(amt) < 0) return api.showToast("請輸入實收金額");
        const selectedAddons = [];
        bodyEl.querySelectorAll("[data-ck-addon]:checked").forEach(function (cb) {
          selectedAddons.push(cb.getAttribute("data-ck-addon"));
        });
        const btn = document.getElementById("ckSubmit");
        btn.disabled = true;
        btn.textContent = "儲存中…";
        const res = await api.apiPost("staff_checkout_booking", {
          recordId: bk.recordId,
          service: document.getElementById("ckService").value,
          addons: selectedAddons,
          groomer: document.getElementById("ckGroomer").value,
          visitType: document.getElementById("ckVisitType").value,
          paymentMethod: document.getElementById("ckPayMethod").value,
          amount: Number(amt),
          checkoutNote: document.getElementById("ckNote").value
        }, authCtx);
        if (!res || !res.ok) {
          btn.disabled = false;
          btn.textContent = "確認結帳";
          return api.showToast(api.errorText(res && res.error, res && res.message));
        }
        closeFn();
        if (res.copyText && navigator.clipboard && navigator.clipboard.writeText) {
          try { await navigator.clipboard.writeText(res.copyText); api.showToast("✅ 已結帳並複製明細文字！"); }
          catch (e) { api.showToast("✅ 結帳完成！"); }
        } else {
          api.showToast("✅ 結帳完成！");
        }
        loadBookings();
      });
    });
  }

  let currentStatsMonth = api.todayIsoTaipei(0).slice(0, 7);
  async function loadRevenueStats(month) {
    if (month) currentStatsMonth = month;
    subView = "revenue";
    setNavActive("bookings");
    renderLoading();
    const res = await api.apiPost("staff_revenue_stats", { month: currentStatsMonth }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_admin") return renderNotAdmin(res.message);
      mainEl.innerHTML = '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(res && res.error, res && res.message)) + "</p></div>";
      return;
    }
    renderRevenueStats(res);
  }

  function renderRevenueStats(data) {
    const sum = data.summary || { totalRevenue: 0, totalCount: 0, avgTicket: 0 };
    const renderKvList = function (obj) {
      const entries = Object.entries(obj || {});
      if (!entries.length) return '<p class="muted" style="margin:0;">本月尚無資料</p>';
      return entries.map(function (kv) {
        return '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border);font-size:14px;">' +
          "<span>" + api.escapeHtml(kv[0]) + "（" + (kv[1].count || 0) + " 筆）</span>" +
          "<strong>NT$ " + Number(kv[1].amount || 0).toLocaleString("en-US") + "</strong>" +
          "</div>";
      }).join("");
    };
    const topPetsHtml = (data.topPets || []).map(function (p, i) {
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);font-size:14px;cursor:pointer;" data-stat-pet="' + api.escapeHtml(p.petId) + '">' +
        "<span>" + (i + 1) + ". 🐾 <strong>" + api.escapeHtml(p.petName) + "</strong>（" + api.escapeHtml(p.species) + "・" + p.visitCount + " 次）</span>" +
        "<strong>NT$ " + Number(p.totalSpent || 0).toLocaleString("en-US") + " ›</strong>" +
        "</div>";
    }).join("") || '<p class="muted" style="margin:0;">尚無消費排行資料</p>';

    mainEl.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;">' +
      '  <button type="button" class="btn btn-secondary btn-sm" id="btnRevBack">‹ 返回工作卡</button>' +
      '  <input class="form-input" id="revMonthInput" type="month" style="max-width:160px;" value="' + api.escapeHtml(currentStatsMonth) + '">' +
      "</div>" +
      '<div class="stats-grid">' +
      statTile("本月總營收", "NT$ " + Number(sum.totalRevenue || 0).toLocaleString("en-US")) +
      statTile("服務筆數", (sum.totalCount || 0) + " 筆") +
      statTile("平均客單價", "NT$ " + Number(sum.avgTicket || 0).toLocaleString("en-US")) +
      "</div>" +
      '<div class="card"><h2 class="card-title">💳 收款方式統計</h2>' + renderKvList(data.byPayment) + "</div>" +
      '<div class="card"><h2 class="card-title">🐾 犬／貓分類統計</h2>' + renderKvList(data.bySpecies) + "</div>" +
      '<div class="card"><h2 class="card-title">✂️ 美容師業績</h2>' + renderKvList(data.byGroomer) + "</div>" +
      '<div class="card"><h2 class="card-title">🏆 毛孩大客消費排行（全期累計）</h2>' + topPetsHtml + "</div>";

    document.getElementById("btnRevBack").addEventListener("click", function () { loadBookings(); });
    document.getElementById("revMonthInput").addEventListener("change", function () {
      if (this.value) loadRevenueStats(this.value);
    });
    mainEl.querySelectorAll("[data-stat-pet]").forEach(function (el) {
      el.addEventListener("click", function () {
        openPetPage(el.getAttribute("data-stat-pet"), "");
      });
    });
  }

  // ---------- 網址 ?tab= 直接進指定分頁（店家圖文選單用） ----------
  const TAB_LOADERS = {
    today: loadToday,
    calendar: function () { calMode = "calendar"; loadCalendar(); },
    slots_editor: function () { calMode = "slots_editor"; loadSlotsEditor(); },
    bookings: loadBookings,
    search: loadSearch,
    pending: loadPending,
    settings: openBookingSettings,
    revenue: loadRevenueStats,
    customer_menu: loadCustomerMenu
  };

  function getTabLoader(tab) {
    return Object.prototype.hasOwnProperty.call(TAB_LOADERS, tab) ? TAB_LOADERS[tab] : null;
  }

  // 從 liff.line.me 進來時，參數可能還包在 liff.state 裡
  function requestedTab() {
    let tab = api.getParam("tab");
    if (!tab) {
      const state = api.getParam("liff.state");
      const q = state.indexOf("?");
      if (q !== -1) tab = new URLSearchParams(state.slice(q)).get("tab") || "";
    }
    return getTabLoader(tab) ? tab : "today";
  }

  async function initPage() {
    renderLoading();
    authCtx = await api.initLiffAuth((cfg.LIFF_IDS && cfg.LIFF_IDS.STAFF) || "");
    if (!authCtx.ok) {
      if (!authCtx.redirecting) renderNotAdmin(authCtx.message);
      return;
    }

    if (navEl) {
      navEl.querySelectorAll("[data-tab]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const load = getTabLoader(btn.getAttribute("data-tab"));
          if (load) load();
        });
      });
    }

    const tab = requestedTab();
    // 客人選單這一頁自己不打後端，先確認是店家人員才顯示
    if (tab === "customer_menu") {
      const check = await api.apiPost("staff_booking_list", {}, authCtx);
      if (!check || !check.ok) {
        if (check && check.error === "not_admin") {
          renderNotAdmin(check.message);
          return;
        }
        mainEl.innerHTML = '<div class="card"><p class="muted">' + api.escapeHtml(api.errorText(check && check.error, check && check.message)) + "</p></div>";
        setNavActive(tab);
        return;
      }
    }
    await (getTabLoader(tab) || loadToday)();
    if (navEl && navEl.classList.contains("hidden")) return; // 不是店家人員，畫面已經擋下
    refreshPendingCount();
    refreshBookingCount();
  }

  initPage();
})();
