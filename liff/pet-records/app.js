/**
 * 08｜我的紀錄 LIFF（客人本人看毛孩清單、歷次紀錄、私有顧客單／收據 PDF 與美容照片）
 */
(function () {
  const cfg = window.PWC_CONFIG || {};
  const api = window.PwcApi;
  const viewer = window.PwcViewer;

  const mainEl = document.getElementById("recordsMain");
  const mockBadge = document.getElementById("mockBadge");
  const subTitle = document.getElementById("recordsSubtitle");

  if (api.isMockMode() && mockBadge) {
    mockBadge.classList.remove("hidden");
  }

  let authCtx = null;

  function renderLoading() {
    if (subTitle) subTitle.textContent = "正在幫您翻找毛孩的美容紀錄…";
    mainEl.innerHTML =
      '<div class="skeleton"></div>' +
      '<div class="skeleton"></div>';
  }

  function renderFamilyBindForm(backFn) {
    if (subTitle) subTitle.textContent = "綁定家人共用的毛孩檔案";
    mainEl.innerHTML =
      '<div class="card">' +
      '  <h2 class="card-title">🔗 家庭成員綁定</h2>' +
      '  <p class="muted" style="margin:0 0 12px;">如果家裡已經有人填過顧客單，不用重填資料！請輸入第一位主人的手機與毛孩名字，店家審核後就會把毛孩檔案同步給您。</p>' +
      '  <div class="form-group"><label class="form-label" for="fbPhone">第一位主人的手機號碼<span class="req-star">*</span></label>' +
      '  <input class="form-input" id="fbPhone" inputmode="tel" placeholder="例如 0912345678"></div>' +
      '  <div class="form-group"><label class="form-label" for="fbPetName">毛孩名字<span class="req-star">*</span></label>' +
      '  <input class="form-input" id="fbPetName" placeholder="例如 奶茶"></div>' +
      '  <div class="form-group"><label class="form-label" for="fbSpecies">犬／貓<span class="req-star">*</span></label>' +
      '  <select class="form-input" id="fbSpecies"><option value="犬">🐶 犬</option><option value="貓">🐱 貓</option></select></div>' +
      '  <div class="form-group"><label class="form-label" for="fbMemberName">您的稱呼（選填）</label>' +
      '  <input class="form-input" id="fbMemberName" placeholder="例如 奶茶爸爸 / 姐姐"></div>' +
      '  <div class="btn-row" style="margin-top:12px;">' +
      '    <button type="button" class="btn btn-secondary" id="btnFbBack">返回</button>' +
      '    <button type="button" class="btn btn-primary" style="flex:2;" id="btnFbSubmit">送出綁定申請</button>' +
      '  </div>' +
      '</div>';
    document.getElementById("btnFbBack").addEventListener("click", backFn);
    document.getElementById("btnFbSubmit").addEventListener("click", async function () {
      const phone = String(document.getElementById("fbPhone").value || "").trim();
      const petName = String(document.getElementById("fbPetName").value || "").trim();
      const species = String(document.getElementById("fbSpecies").value || "犬");
      const memberName = String(document.getElementById("fbMemberName").value || "").trim();
      if (!/^09\d{8}$/.test(phone.replace(/[-\s]/g, ""))) return api.showToast("請填寫正確的 10 碼手機號碼");
      if (!petName) return api.showToast("請填寫毛孩名字");
      const btn = document.getElementById("btnFbSubmit");
      btn.disabled = true; btn.textContent = "送出中…";
      const res = await api.apiPost("request_family_bind", { phone: phone, petName: petName, species: species, memberName: memberName }, authCtx);
      btn.disabled = false; btn.textContent = "送出綁定申請";
      if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
      api.showToast(res.message || "已送出綁定申請！");
      backFn();
    });
  }

  function renderEditProfileForm(pet, owner, backFn) {
    if (subTitle) subTitle.textContent = "編修「" + (pet.name || "毛孩") + "」與飼主資料";
    mainEl.innerHTML =
      '<div class="card">' +
      '  <h2 class="card-title">✏️ 編修毛孩／聯絡資料</h2>' +
      '  <p class="muted" style="margin:0 0 12px;">您可以隨時更新毛孩的絕育狀態、體重、健康注意事項或聯絡方式，送出後即同步給美容師。</p>' +
      '  <div class="form-group"><label class="form-label" for="epNeutered">絕育狀態</label>' +
      '  <select class="form-input" id="epNeutered">' +
      '    <option value="是"' + (pet.neutered === "是" ? " selected" : "") + '>是（已絕育）</option>' +
      '    <option value="否"' + (pet.neutered === "否" ? " selected" : "") + '>否（未絕育）</option>' +
      '    <option value="尚未"' + (pet.neutered === "尚未" ? " selected" : "") + '>尚未</option>' +
      '  </select></div>' +
      '  <div class="form-group"><label class="form-label" for="epWeight">體重（kg）</label>' +
      '  <input class="form-input" id="epWeight" inputmode="decimal" value="' + api.escapeHtml(pet.weight !== undefined ? String(pet.weight) : "") + '"></div>' +
      '  <div class="form-group"><label class="form-label" for="epHealth">病史與健康注意事項</label>' +
      '  <textarea class="form-textarea" id="epHealth" rows="2">' + api.escapeHtml(pet.healthNote || "") + '</textarea></div>' +
      '  <div class="form-group"><label class="form-label" for="epEmergency">緊急聯絡人／電話／關係</label>' +
      '  <input class="form-input" id="epEmergency" value="' + api.escapeHtml((owner && owner.emergencyContact) || "") + '"></div>' +
      '  <div class="btn-row" style="margin-top:12px;">' +
      '    <button type="button" class="btn btn-secondary" id="btnEpBack">取消</button>' +
      '    <button type="button" class="btn btn-primary" style="flex:2;" id="btnEpSave">儲存更新</button>' +
      '  </div>' +
      '</div>';
    document.getElementById("btnEpBack").addEventListener("click", backFn);
    document.getElementById("btnEpSave").addEventListener("click", async function () {
      const btn = document.getElementById("btnEpSave");
      btn.disabled = true; btn.textContent = "儲存中…";
      const res = await api.apiPost("update_my_profile", {
        owner: { emergencyContact: String(document.getElementById("epEmergency").value || "").trim() },
        pet: {
          petId: pet.petId,
          neutered: String(document.getElementById("epNeutered").value || ""),
          weight: String(document.getElementById("epWeight").value || "").trim(),
          healthNote: String(document.getElementById("epHealth").value || "").trim()
        }
      }, authCtx);
      btn.disabled = false; btn.textContent = "儲存更新";
      if (!res || !res.ok) return api.showToast(api.errorText(res && res.error, res && res.message));
      api.showToast("已更新毛孩資料！");
      loadPetList();
    });
  }

  function renderNotBound() {
    if (subTitle) subTitle.textContent = "尚未連結毛孩資料";
    const formUrl = (cfg.PAGES && cfg.PAGES.FORM_LIFF) || "../pet-form/";
    mainEl.innerHTML =
      '<div class="fullscreen-state">' +
      '  <div class="state-emoji">🐾</div>' +
      '  <h2 style="margin:0 0 8px;font-size:19px;color:var(--primary-dark);">還沒有連上您的毛孩紀錄喔</h2>' +
      '  <p class="muted" style="margin:0 0 18px;max-width:320px;">新客人請先填寫「顧客單」；如果是幫家人代約，點下方「家庭成員綁定」就不用重填！</p>' +
      '  <div style="display:flex;flex-direction:column;gap:8px;width:100%;max-width:300px;">' +
      '    <a class="btn btn-primary" href="' + api.escapeHtml(formUrl) + '">📝 我是新客人，填寫顧客單</a>' +
      '    <button type="button" class="btn btn-outline" id="btnOpenFamilyBind">🔗 家人已填過，申請家庭綁定</button>' +
      '  </div>' +
      "</div>";
    document.getElementById("btnOpenFamilyBind").addEventListener("click", function () {
      renderFamilyBindForm(renderNotBound);
    });
  }

  function renderError(msg, retryFn) {
    mainEl.innerHTML =
      '<div class="fullscreen-state">' +
      '  <div class="state-emoji">😿</div>' +
      '  <p class="muted" style="margin:0 0 16px;">' + api.escapeHtml(msg) + "</p>" +
      '  <button type="button" class="btn btn-primary" id="btnRecRetry">重新載入</button>' +
      "</div>";
    document.getElementById("btnRecRetry").addEventListener("click", retryFn || loadPetList);
  }

  function formatMmDd(iso) {
    const m = String(iso || "").match(/^\d{4}-(\d{2})-(\d{2})$/);
    return m ? (m[1] + "/" + m[2]) : (iso || "");
  }

  function renderPetList(data) {
    const custName = (data.customer && data.customer.name) || "";
    const pets = data.pets || [];
    if (subTitle) {
      subTitle.textContent = custName ? (custName + " 您好，以下是毛孩的紀錄") : "毛孩歷次紀錄與單據";
    }

    if (pets.length === 0) {
      const formUrl = (cfg.PAGES && cfg.PAGES.FORM_LIFF) || "../pet-form/";
      mainEl.innerHTML =
        '<div class="fullscreen-state">' +
        '  <div class="state-emoji">🐶</div>' +
        '  <p class="muted" style="margin:0 0 16px;">目前還沒有看到毛孩資料耶，歡迎先填寫顧客單，讓美容師幫毛孩建檔喔！</p>' +
        '  <a class="btn btn-primary" href="' + api.escapeHtml(formUrl) + '">📝 去填寫顧客單</a>' +
        "</div>";
      return;
    }

    const html = [];
    const bookings = data.bookings || [];
    const slotsUrl = (cfg.PAGES && cfg.PAGES.SLOTS) || "../pet-slots/";
    const formUrl = (cfg.PAGES && cfg.PAGES.FORM_LIFF) || "../pet-form/";
    const newPetUrl = formUrl + (formUrl.indexOf("?") === -1 ? "?" : "&") + "newPet=1";
    if (bookings.length) {
      html.push('<h2 class="card-title" style="margin:4px 2px 8px;">🗓️ 我的預約</h2>');
      bookings.forEach(function (b, idx) {
        html.push('<div data-booking-idx="' + idx + '"></div>');
      });
      html.push('<h2 class="card-title" style="margin:14px 2px 8px;">🐾 毛孩紀錄</h2>');
    } else {
      html.push(
        '<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">' +
        '  <div><strong>🗓️ 還沒有近期預約</strong><div class="muted" style="font-size:13px;">看看最近還有哪些空檔吧～</div></div>' +
        '  <a class="btn btn-primary btn-sm" href="' + api.escapeHtml(slotsUrl) + '">立即預約 ›</a>' +
        "</div>"
      );
    }
    pets.forEach(function (pet) {
      const emoji = pet.species === "貓" ? "🐱" : "🐶";
      const lastStr = pet.lastVisitDate
        ? (api.escapeHtml(pet.name) + " 最近一次來玩是 " + api.escapeHtml(formatMmDd(pet.lastVisitDate)) + " 喔")
        : "還沒來溫莎城堡玩過喔";
      html.push(
        '<div class="card" data-open-pet="' + api.escapeHtml(pet.petId) + '">' +
        '  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;cursor:pointer;">' +
        '    <strong style="font-size:18px;">' + emoji + " " + api.escapeHtml(pet.name) + "</strong>" +
        '    <span class="pill">' + api.escapeHtml(pet.species || "") + (pet.breed ? "・" + api.escapeHtml(pet.breed) : "") + "</span>" +
        "  </div>" +
        '  <div class="muted" style="margin-bottom:10px;">' + lastStr + "</div>" +
        '  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
        '    <span class="pill pill-green">累計來玩 ' + api.escapeHtml(pet.visitCount || 0) + " 次</span>" +
        '    <div style="display:flex;gap:6px;">' +
        '      <button type="button" class="btn btn-outline btn-sm" data-edit-pet="' + api.escapeHtml(pet.petId) + '">✏️ 編修資料</button>' +
        '      <button type="button" class="btn btn-secondary btn-sm" data-view-pet="' + api.escapeHtml(pet.petId) + '">看紀錄 ›</button>' +
        '    </div>' +
        "  </div>" +
        "</div>"
      );
    });
    html.push(
      '<div style="margin-top:14px;display:flex;flex-direction:column;gap:8px;">' +
      '  <a class="btn btn-primary btn-block" href="' + api.escapeHtml(slotsUrl) + '">📅 立即預約許願單／查看空檔</a>' +
      '  <a class="btn btn-outline btn-block" href="' + api.escapeHtml(newPetUrl) + '">＋ 新增毛孩資料</a>' +
      '  <button type="button" class="btn btn-outline btn-block" id="btnListFamilyBind">🔗 綁定家人毛孩檔案</button>' +
      "</div>"
    );

    mainEl.innerHTML = html.join("");
    mainEl.querySelectorAll("[data-booking-idx]").forEach(function (box) {
      const b = bookings[Number(box.getAttribute("data-booking-idx"))];
      window.PwcBookingPay.render(box, { booking: b });
    });
    mainEl.querySelectorAll("[data-view-pet]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        loadPetTimeline(btn.getAttribute("data-view-pet"));
      });
    });
    mainEl.querySelectorAll("[data-edit-pet]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        const pid = btn.getAttribute("data-edit-pet");
        const petsDetail = Array.isArray(data.petsDetail) ? data.petsDetail : pets;
        const found = petsDetail.find(function (p) { return p.petId === pid; }) || { petId: pid, name: "" };
        renderEditProfileForm(found, data.owner || {}, function () { renderPetList(data); });
      });
    });
    const bindBtn = document.getElementById("btnListFamilyBind");
    if (bindBtn) {
      bindBtn.addEventListener("click", function () {
        renderFamilyBindForm(function () { renderPetList(data); });
      });
    }
  }

  function renderPetTimeline(data) {
    const pet = data.pet || {};
    const records = data.records || [];
    const emoji = pet.species === "貓" ? "🐱" : "🐶";
    if (subTitle) {
      subTitle.textContent = emoji + " " + (pet.name || "毛孩") + " 的美容紀錄（共 " + (pet.visitCount || 0) + " 次）";
    }

    const html = [];
    html.push(
      '<button type="button" class="btn btn-secondary btn-sm" id="btnBackPets" style="margin-bottom:12px;">← 返回毛孩清單</button>'
    );

    if (records.length === 0) {
      html.push(
        '<div class="card" style="text-align:center;padding:24px 12px;">' +
        "  <p class=\"muted\" style=\"margin:0;\">" + api.escapeHtml(pet.name) + " 目前還沒有完成的美容紀錄喔！下次來玩完就會出現在這裡～</p>" +
        "</div>"
      );
      mainEl.innerHTML = html.join("");
      document.getElementById("btnBackPets").addEventListener("click", loadPetList);
      return;
    }

    records.forEach(function (rec) {
      html.push('<div class="card">');
      html.push(
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
        '  <strong style="font-size:16px;">📅 ' + api.escapeHtml((rec.date || "").replace(/-/g, "/")) + (rec.time ? " " + api.escapeHtml(rec.time) : "") + "</strong>" +
        '  <span class="pill pill-green">已完成</span>' +
        "</div>"
      );
      html.push('<div style="margin-bottom:4px;"><strong>項目：</strong>' + api.escapeHtml(rec.service || "—") + "</div>");
      if (rec.groomingStyle) {
        html.push('<div style="margin-bottom:6px;"><strong>本次造型：</strong>' + api.escapeHtml(rec.groomingStyle) + "</div>");
      }

      if (rec.hasPhoto) {
        html.push(
          '<div style="margin-top:8px;">' +
          '  <button type="button" class="btn btn-secondary btn-block btn-sm" data-view-photo="' + api.escapeHtml(rec.recordId) + '">📷 查看本次美容照片</button>' +
          "</div>"
        );
      }

      html.push('<div class="btn-row" style="margin-top:10px;">');
      if (rec.customerSheetId) {
        html.push(
          '<button type="button" class="btn btn-outline btn-sm" data-doc-type="customer_sheet" data-doc-id="' + api.escapeHtml(rec.customerSheetId) + '">📄 顧客單</button>'
        );
      } else {
        html.push('<button type="button" class="btn btn-outline btn-sm" disabled>📄 還沒產生</button>');
      }
      html.push("</div>");
      html.push("</div>");
    });

    mainEl.innerHTML = html.join("");
    document.getElementById("btnBackPets").addEventListener("click", loadPetList);

    mainEl.querySelectorAll("[data-doc-id]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const type = btn.getAttribute("data-doc-type");
        const id = btn.getAttribute("data-doc-id");
        const oldText = btn.textContent;
        btn.disabled = true;
        btn.textContent = "開啟中…";
        const res = await api.apiPost("get_document", { type: type, id: id }, authCtx);
        btn.disabled = false;
        btn.textContent = oldText;

        if (!res || !res.ok) {
          api.showToast(api.errorText(res && res.error, res && res.message));
          return;
        }
        viewer.openPdfModal({
          title: type === "receipt" ? ("服務收據 " + id) : ("A4 顧客單 " + id),
          filename: res.filename || (id + ".pdf"),
          base64: res.base64
        });
      });
    });

    mainEl.querySelectorAll("[data-view-photo]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const recId = btn.getAttribute("data-view-photo");
        const oldText = btn.textContent;
        btn.disabled = true;
        btn.textContent = "載入照片中…";
        const res = await api.apiPost("get_document", { type: "photo", id: recId }, authCtx);
        btn.disabled = false;
        btn.textContent = oldText;

        if (!res || !res.ok) {
          api.showToast(api.errorText(res && res.error, res && res.message));
          return;
        }
        viewer.openPhotoModal({
          title: "美容紀錄照片",
          photos: res.photos || [],
          onLoadOriginal: function (idx) {
            return api.apiPost("get_document", { type: "photo", id: recId, index: idx }, authCtx);
          }
        });
      });
    });
  }

  async function loadPetList() {
    renderLoading();
    const res = await api.apiPost("my_records", {}, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_bound") renderNotBound();
      else renderError(api.errorText(res && res.error, res && res.message), loadPetList);
      return;
    }
    renderPetList(res);
  }

  async function loadPetTimeline(petId) {
    renderLoading();
    const res = await api.apiPost("my_records", { pet_id: petId }, authCtx);
    if (!res || !res.ok) {
      if (res && res.error === "not_bound") renderNotBound();
      else {
        api.showToast(api.errorText(res && res.error, res && res.message));
        loadPetList();
      }
      return;
    }
    renderPetTimeline(res);
  }

  async function initPage() {
    renderLoading();
    authCtx = await api.initLiffAuth((cfg.LIFF_IDS && cfg.LIFF_IDS.RECORDS) || "");
    if (!authCtx.ok) {
      if (!authCtx.redirecting) renderError(authCtx.message || "登入失敗", initPage);
      return;
    }
    loadPetList();
  }

  initPage();
})();
