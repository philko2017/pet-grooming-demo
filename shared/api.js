/**
 * 溫莎城堡寵物沙龍｜共用 API、LIFF 驗證、錯誤處理與預覽假資料（?mock=1）
 */
(function () {
  const cfg = window.PWC_CONFIG || {};

  function escapeHtml(str) {
    return String(str === null || str === undefined ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name) || "";
    } catch (e) {
      return "";
    }
  }

  function isMockMode() {
    return getParam("mock") === "1";
  }

  function showToast(msg, durationMs) {
    const existing = document.querySelector(".toast");
    if (existing) existing.remove();
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = String(msg || "");
    document.body.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.remove();
    }, durationMs || 2600);
  }

  function buildOaMessageUrl(oaId, message) {
    const cleanId = encodeURIComponent(String(oaId || cfg.LINE_OA_ID || "@976fowuq").trim());
    const cleanMsg = encodeURIComponent(String(message || ""));
    return "https://line.me/R/oaMessage/" + cleanId + "/?" + cleanMsg;
  }

  function parseJwtPayload(token) {
    try {
      const parts = String(token || "").split(".");
      if (parts.length < 2) return null;
      let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const jsonText =
        typeof TextDecoder !== "undefined"
          ? new TextDecoder("utf-8").decode(bytes)
          : decodeURIComponent(escape(bin));
      return JSON.parse(jsonText);
    } catch (e) {
      return null;
    }
  }

  function todayIsoTaipei(offsetDays) {
    const ms = Date.now() + 8 * 3600000 + (offsetDays || 0) * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }

  function formatMmDdWeekday(isoDate) {
    const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return { label: isoDate || "", weekdayLabel: "" };
    const ms = Date.parse(isoDate + "T00:00:00+08:00") + 8 * 3600000;
    const wd = new Date(ms).getUTCDay();
    const names = ["日", "一", "二", "三", "四", "五", "六"];
    return {
      label: m[2] + "/" + m[3],
      weekdayLabel: names[wd] || ""
    };
  }

  function errorText(code, fallbackMsg) {
    const map = {
      auth: "登入已逾時，請關閉頁面再從選單打開",
      not_admin: "此頁面僅限店家人員使用",
      not_bound: "還沒有您的資料，請先填一次顧客單",
      slot_taken: "這個時段剛剛被預約走了，請選擇其他時段",
      forbidden: "找不到這筆資料，或您沒有權限查看喔",
      not_ready: "單據還在準備中，請稍後再看或聯絡店家",
      stale: "資料已更新，請重新載入",
      unknown_action: "系統設定異常，請聯絡店家",
      network: "網路連線不穩定，請檢查網路後再試一次"
    };
    if (code === "validation" && fallbackMsg) return fallbackMsg;
    return fallbackMsg || map[code] || "系統忙碌中，請稍後再試";
  }

  // 預覽模式（?mock=1）記憶體狀態
  function createMockState() {
    const today = todayIsoTaipei(0);
    const tomorrow = todayIsoTaipei(1);
    return {
      profile: {
        isNew: false,
        owner: {
          phone: "0912345678",
          name: "陳小美",
          realName: "陳美玲",
          address: "新北市中和區連城路100號",
          lineId: "mei0912",
          emergencyContact: "陳爸爸 / 0911222333 / 父親",
          photoConsent: "同意",
          referralSource: "Google 搜尋 / 地圖",
          socialTag: "@milktea_poodle",
          note: "奶茶較膽小，吹毛請開小風",
          alert: "對香味較敏感，請用無香精洗毛精",
          preference: "固定預約平日下午",
          staffNote: ""
        },
        pets: [
          {
            petId: "P-0001",
            name: "奶茶",
            species: "犬",
            breed: "貴賓",
            size: "小型",
            weight: 4.2,
            age: "3歲",
            gender: "女生",
            neutered: "是",
            microchip: "900123456789012",
            personality: "親人, 容易緊張",
            groomingExperience: "每月固定洗澡大美容",
            healthNote: "輕微皮膚敏感",
            visualCheck: "耳朵健康、毛髮略打結",
            emergencyMethod: "就近醫院",
            designatedHospital: "",
            groomingNote: "怕大聲吹風機，請開小風＋低溫",
            status: "使用中"
          },
          {
            petId: "P-0002",
            name: "大白",
            species: "犬",
            breed: "柴犬",
            size: "中型",
            weight: 11.5,
            age: "2歲",
            gender: "男生",
            neutered: "否",
            microchip: "",
            personality: "活潑, 吹臉容易激動",
            groomingExperience: "偶爾洗澡",
            healthNote: "無",
            visualCheck: "正常",
            emergencyMethod: "就近醫院",
            designatedHospital: "",
            groomingNote: "換毛期廢毛多",
            status: "使用中"
          }
        ],
        records: [
          {
            recordId: "G-0001",
            date: today,
            time: "14:00",
            service: "全套美容（洗澡＋剪毛）",
            groomingStyle: "泰迪頭、全身留 1cm",
            blade: "身體 #4F",
            behavior: "乖巧配合",
            amount: 1500,
            photoLinks: "",
            hasPhoto: false,
            customerNote: "耳朵邊稍微打結",
            staffNote: "皮膚狀況比上次穩定",
            customerSheetId: "C-20261123-001",
            receiptNo: "R-20261123-001",
            paymentStatus: "已收款",
            paymentMethod: "轉帳",
            paymentDate: today,
            signedBack: true,
            version: "v1"
          }
        ],
        pending: [
          {
            pendingId: "Q-0001",
            sourceRow: null,
            recordId: "G-0002",
            reason: "首次綁定待確認",
            formPhone: "0922111222",
            formOwnerName: "林大偉",
            formPetName: "麻糬",
            formBreed: "柴犬",
            sourceLineId: "U_OTHER_1",
            sourceLineDisplayName: "David Lin",
            existingCustomer: {
              phone: "0922111222",
              name: "林先生",
              lineDisplayName: "",
              lineId: "",
              pets: [{ petId: "P-0009", name: "麻糬", species: "犬", breed: "柴犬" }]
            },
            status: "待處理"
          }
        ],
        today: today,
        tomorrow: tomorrow
      }
    };
  }

  let mockState = null;
  function getMockState() {
    if (!mockState) mockState = createMockState();
    return mockState;
  }

  function handleMockGetSlots() {
    const st = getMockState();
    st.mockDaySlotRules = st.mockDaySlotRules || {};
    const rules = st.mockDaySlotRules;
    const weeklyDefaults = (st.mockBookingSettings && st.mockBookingSettings.weeklyDefaults) || {
      "0": "open", "1": "closed", "2": "open", "3": "open", "4": "open", "5": "open", "6": "open"
    };
    const days = [];
    const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
    for (let d = 0; d < 30; d++) {
      const iso = todayIsoTaipei(d);
      const ms = Date.parse(iso + "T00:00:00+08:00") + 8 * 3600000;
      const wd = new Date(ms).getUTCDay();
      const info = formatMmDdWeekday(iso);
      const dRule = rules[iso] || {};
      const dayDefaultMode = weeklyDefaults[String(wd)] || (wd === 1 ? "closed" : "open");
      const dayOverrideNotClosed = Boolean(dRule.open || dRule.full);
      const petRule = dRule.petRule !== undefined ? dRule.petRule : (wd === 3 ? "dog_only" : (d === 5 ? "cat_only" : ""));
      if (dRule.closed || (!dayOverrideNotClosed && dayDefaultMode === "closed")) {
        days.push({ date: iso, label: info.label, weekday: wd, weekdayLabel: weekdayNames[wd], closed: true, closedReason: "公休", petRule: "", defaultMode: dayDefaultMode, defaultFull: false, hasAvailable: false, slots: [] });
        continue;
      }
      const dayIsBooked = Boolean(dRule.full || (!dRule.open && dayDefaultMode === "booked"));
      const baseTimes = ["10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];
      if (Array.isArray(dRule.extraSlots)) {
        dRule.extraSlots.forEach(function (t) {
          if (baseTimes.indexOf(t) === -1) baseTimes.push(t);
        });
      }
      baseTimes.sort();
      const slots = baseTimes.map(function (t, idx) {
        const sRule = rules[iso + "_" + t] || {};
        let status;
        if (sRule.closed) status = "unavailable";
        else if (sRule.full) status = "full";
        else if (sRule.open) status = "available";
        else if (dayIsBooked) status = "full";
        else if (d === 0 && idx < 3) status = "unavailable";
        else if (d === 1 && (t === "14:00" || t === "15:00")) status = "full";
        else status = "available";
        const obj = { time: t, status: status };
        if (sRule.petRule !== undefined) obj.petRule = sRule.petRule;
        return obj;
      });
      days.push({
        date: iso,
        label: info.label,
        weekday: wd,
        weekdayLabel: weekdayNames[wd],
        closed: false,
        closedReason: "",
        petRule: petRule,
        defaultMode: dayDefaultMode,
        defaultFull: dayIsBooked,
        hasAvailable: slots.some(function (s) { return s.status === "available"; }),
        slots: slots
      });
    }
    return Promise.resolve({
      ok: true,
      shopName: cfg.SHOP_NAME || "溫莎城堡寵物沙龍",
      lineOaId: cfg.LINE_OA_ID || "@976fowuq",
      notice: "可複選最多 3 個希望時段送出「許願單」，店長會在 LINE 與您確認最終時段喔！（開放未來 30 天）",
      updatedAt: "15:25",
      calendarConfigured: true,
      stepMin: 60,
      capacity: 2,
      days: days
    });
  }

  function handleMockPost(action, params) {
    const st = getMockState();
    if (action === "load_profile") {
      return Promise.resolve({ ok: true, isNew: false, owner: st.profile.owner, pets: st.profile.pets });
    }
    if (action === "submit_form") {
      const n = st.profile.records.length + 1;
      const recId = "G-" + String(n).padStart(4, "0");
      const petsIn = Array.isArray(params.pets) && params.pets.length ? params.pets : (params.pet ? [params.pet] : []);
      const petIds = petsIn.map(function (p, idx) {
        if (p && p.petId) return p.petId;
        const newId = "P-" + String(st.profile.pets.length + idx + 1).padStart(4, "0");
        if (p && p.name) {
          st.profile.pets.push({
            petId: newId, name: p.name, species: p.species || "犬", breed: p.breed || "",
            size: p.size || "小型", weight: p.weight || "", age: p.age || "", status: "使用中"
          });
        }
        return newId;
      });
      const petNames = petsIn.map(function (p) { return (p && p.name) || ""; }).filter(Boolean).join("、");
      return Promise.resolve({
        ok: true,
        petId: petIds[0] || "P-0001",
        petIds: petIds,
        petNames: petNames,
        recordId: recId,
        customerSheetId: "C-20261123-00" + n,
        pdfGenerated: true,
        pendingBind: false
      });
    }
    if (action === "my_records") {
      if (!params.pet_id) {
        return Promise.resolve({
          ok: true,
          customer: { name: st.profile.owner.name },
          pets: st.profile.pets.map(function (p) {
            return {
              petId: p.petId,
              name: p.name,
              species: p.species,
              breed: p.breed,
              lastVisitDate: st.profile.today,
              visitCount: st.profile.records.length
            };
          }),
          bookings: (st.mockBookings && st.mockBookings.length) ? st.mockBookings : [{
            recordId: "G-0098",
            date: todayIsoTaipei(3),
            time: "10:00",
            wishSlots: [
              { date: todayIsoTaipei(3), time: "10:00" },
              { date: todayIsoTaipei(3), time: "14:00" },
              { date: todayIsoTaipei(4), time: "11:00" }
            ],
            petId: "P-0001",
            petNames: ["奶茶", "大白"],
            petName: "奶茶、大白",
            service: "基礎洗澡",
            status: "許願待確認",
            confirmedSlot: null
          }],
          owner: st.profile.owner,
          petsDetail: st.profile.pets
        });
      }
      return Promise.resolve({
        ok: true,
        pet: {
          petId: "P-0001",
          name: "奶茶",
          species: "犬",
          breed: "貴賓",
          lastVisitDate: st.profile.today,
          visitCount: st.profile.records.length
        },
        records: st.profile.records
      });
    }
    if (action === "get_document") {
      // 產生最小合法 1 頁 PDF 作為 ?mock=1 預覽
      const samplePdf =
        "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n" +
        "3 0 obj<</Type/Page/MediaBox[0 0 420 260]/Parent 2 0 R/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>endobj\n" +
        "4 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n" +
        "5 0 obj<</Length 64>>stream\nBT /F1 16 Tf 30 160 Td (Windsor Castle Demo PDF: " +
        String(params.id || "DOC").replace(/[^A-Za-z0-9\-]/g, "") +
        ") Tj ET\nendstream\nendobj\nxref\n0 6\n0000000000 65535 f \ntrailer<</Size 6/Root 1 0 R>>\nstartxref\n0\n%%EOF";
      return Promise.resolve({
        ok: true,
        filename: String(params.id || "demo") + ".pdf",
        mime: "application/pdf",
        base64: btoa(samplePdf)
      });
    }
    if (action === "staff_today") {
      return Promise.resolve({
        ok: true,
        date: params.date || st.profile.today,
        calendarConfigured: true,
        events: [
          {
            eventId: "EV_1",
            title: "奶茶 大美容",
            isAllDay: false,
            startTime: "14:00",
            endTime: "16:00",
            matchType: "phone",
            customer: {
              phone: "0912345678",
              name: "陳小美",
              alert: st.profile.owner.alert,
              hasPendingBind: false,
              pets: [{ petId: "P-0001", name: "奶茶", species: "犬", breed: "貴賓", groomingNote: st.profile.pets[0].groomingNote }]
            },
            candidates: []
          },
          {
            eventId: "EV_2",
            title: "新客人預約詢問",
            isAllDay: false,
            startTime: "16:30",
            endTime: "18:00",
            matchType: "unmatched",
            customer: null,
            candidates: []
          }
        ]
      });
    }
    if (action === "staff_search") {
      const kw = String(params.keyword || "").trim().toLowerCase();
      const kwDigits = kw.replace(/\D/g, "");
      const allCusts = [
        {
          phone: "0912345678",
          name: "陳小美",
          lineDisplayName: "Mei Chen",
          lineId: "mei0912",
          hasAlert: Boolean(st.profile.owner.alert),
          lastUpdated: st.profile.today + " 14:00",
          pets: st.profile.pets.map(function (p) {
            return { petId: p.petId, name: p.name, species: p.species, breed: p.breed, status: p.status };
          })
        },
        {
          phone: "0987654321",
          name: "林先生",
          lineDisplayName: "Eric Lin",
          lineId: "",
          hasAlert: false,
          lastUpdated: st.profile.today + " 11:00",
          pets: [
            { petId: "P-0009", name: "麻糬", species: "貓", breed: "米克斯", status: "使用中" }
          ]
        }
      ];
      const matched = !kw ? allCusts : allCusts.filter(function (c) {
        const hay = [c.name, c.lineDisplayName, c.lineId, c.phone].concat((c.pets || []).map(function (p) { return p.name + " " + p.breed; })).join(" ").toLowerCase();
        return kw.split(/\s+/).filter(Boolean).every(function (tk) { return hay.indexOf(tk) !== -1; });
      });
      return Promise.resolve({
        ok: true,
        customers: matched,
        total: matched.length
      });
    }
    if (action === "staff_customer") {
      return Promise.resolve({
        ok: true,
        customer: {
          phone: st.profile.owner.phone,
          name: st.profile.owner.name,
          alert: st.profile.owner.alert,
          preference: st.profile.owner.preference,
          lineUserId: "U_CUST_A",
          lineDisplayName: "Mei Chen",
          lineId: st.profile.owner.lineId || "",
          note: st.profile.owner.note,
          staffNote: st.profile.owner.staffNote
        },
        pets: st.profile.pets.map(function (p) {
          return Object.assign({}, p, { visitCount: st.profile.records.length, lastVisitDate: st.profile.today });
        }),
        pendingItems: []
      });
    }
    if (action === "staff_pet") {
      st.mockMedical = st.mockMedical || [{
        medicalId: "M-0001", petId: "P-0001", petName: "奶茶",
        eventDate: todayIsoTaipei(-14), tag: "情緒/咬人",
        content: "吹風機對臉會緊張，請用低風速", recorder: "史丹利",
        recordedAt: todayIsoTaipei(-14) + " 15:20", source: "現場紀錄"
      }];
      return Promise.resolve({
        ok: true,
        customer: {
          phone: st.profile.owner.phone,
          name: st.profile.owner.name,
          alert: st.profile.owner.alert,
          preference: st.profile.owner.preference
        },
        pet: st.profile.pets[0],
        stats: {
          visitCount: st.profile.records.length,
          lastVisitDate: st.profile.today,
          avgIntervalDays: 28,
          totalSpent: 1500,
          nextSuggestedDate: todayIsoTaipei(28)
        },
        records: st.profile.records,
        medicalRecords: st.mockMedical.slice(),
        medicalTags: ["皮膚/耳道", "情緒/咬人", "過敏/禁藥", "特殊照護", "其他"],
        groomers: ["沙沙", "史丹利"]
      });
    }
    if (action === "staff_medical_list") {
      st.mockMedical = st.mockMedical || [];
      return Promise.resolve({
        ok: true,
        items: st.mockMedical.slice(),
        medicalTags: ["皮膚/耳道", "情緒/咬人", "過敏/禁藥", "特殊照護", "其他"],
        groomers: ["沙沙", "史丹利"]
      });
    }
    if (action === "staff_medical_add") {
      st.mockMedical = st.mockMedical || [];
      const rec = {
        medicalId: "M-" + String(st.mockMedical.length + 1).padStart(4, "0"),
        petId: params.petId || "P-0001",
        petName: "奶茶",
        eventDate: params.eventDate || todayIsoTaipei(0),
        tag: params.tag || "其他",
        content: params.content || "",
        recorder: params.recorder || "沙沙",
        recordedAt: todayIsoTaipei(0) + " 14:00",
        source: params.source || "現場紀錄"
      };
      st.mockMedical.unshift(rec);
      return Promise.resolve({ ok: true, medicalRecord: rec });
    }
    if (action === "staff_add_customer_note") {
      const fMap = { "注意事項": "alert", "偏好": "preference", "管理者備註": "staffNote" };
      const k = fMap[params.field] || "alert";
      const mmdd = String(st.profile.today || "").slice(5).replace("-", "/");
      const entry = "[" + mmdd + " 沙沙] " + params.note;
      st.profile.owner[k] = st.profile.owner[k] ? entry + "\n" + st.profile.owner[k] : entry;
      return Promise.resolve({ ok: true, phone: params.phone, field: params.field, value: st.profile.owner[k] });
    }
    if (action === "staff_set_customer_note") {
      const fMap = { "注意事項": "alert", "偏好": "preference", "管理者備註": "staffNote", "備註": "note" };
      const k = fMap[params.field] || "alert";
      st.profile.owner[k] = String(params.value || "").trim();
      return Promise.resolve({ ok: true, phone: params.phone, field: params.field, value: st.profile.owner[k] });
    }
    if (action === "staff_add_pet_note") {
      const mmdd = String(st.profile.today || "").slice(5).replace("-", "/");
      const entry = "[" + mmdd + " 沙沙] " + params.note;
      st.profile.pets[0].groomingNote = st.profile.pets[0].groomingNote ? entry + "\n" + st.profile.pets[0].groomingNote : entry;
      return Promise.resolve({ ok: true, petId: params.petId, groomingNote: st.profile.pets[0].groomingNote });
    }
    if (action === "staff_set_pet_note") {
      st.profile.pets[0].groomingNote = String(params.value || "").trim();
      return Promise.resolve({ ok: true, petId: params.petId, groomingNote: st.profile.pets[0].groomingNote });
    }
    if (action === "staff_save_record") {
      return Promise.resolve({ ok: true, recordId: params.recordId || "G-0002", version: "v2" });
    }
    if (action === "staff_pending_list") {
      return Promise.resolve({ ok: true, items: st.profile.pending.filter(function (x) { return params.status === "ALL" || x.status === "待處理"; }) });
    }
    if (action === "staff_pending_resolve") {
      st.profile.pending = [];
      return Promise.resolve({ ok: true, pendingId: params.pendingId, status: "已處理" });
    }
    // 線上預約許願單（預覽模式）
    if (action === "book_slot") {
      st.mockBookings = st.mockBookings || [];
      const wishSlots = Array.isArray(params.wishSlots) && params.wishSlots.length
        ? params.wishSlots
        : [{ date: params.date || todayIsoTaipei(2), time: params.time || "14:00" }];
      const petIds = Array.isArray(params.petIds) && params.petIds.length
        ? params.petIds
        : (params.petId ? [params.petId] : ["P-0001"]);
      const petNames = petIds.map(function (pid) {
        const found = st.profile.pets.find(function (p) { return p.petId === pid; });
        return found ? found.name : "毛孩";
      });
      const bk = {
        recordId: params.recordId || "G-00" + (90 + st.mockBookings.length),
        date: wishSlots[0].date,
        time: wishSlots[0].time,
        wishSlots: wishSlots,
        petIds: petIds,
        petNames: petNames,
        petName: petNames.join("、"),
        service: params.service || "基礎洗澡",
        note: params.note || "",
        status: "許願待確認",
        confirmedSlot: null
      };
      st.mockBookings.push(bk);
      const wishText = "🐾 預約許願單（" + bk.recordId + "）\n毛孩：" + bk.petName + "\n服務：" + bk.service +
        "\n希望時段：\n" + wishSlots.map(function (w, idx) { return (idx + 1) + ". " + w.date + " " + w.time; }).join("\n") +
        (bk.note ? "\n備註：" + bk.note : "");
      return Promise.resolve({ ok: true, booking: bk, wishText: wishText, alreadyBooked: false });
    }
    if (action === "update_my_profile") {
      if (params.owner) Object.assign(st.profile.owner, params.owner);
      if (params.pet && params.pet.petId) {
        const target = st.profile.pets.find(function (p) { return p.petId === params.pet.petId; });
        if (target) Object.assign(target, params.pet);
      }
      return Promise.resolve({ ok: true, owner: st.profile.owner, pets: st.profile.pets });
    }
    if (action === "request_family_bind") {
      st.profile.pending.push({
        pendingId: "Q-" + String(st.profile.pending.length + 1).padStart(4, "0"),
        recordId: "",
        reason: "家庭成員綁定申請",
        formPhone: params.phone || "",
        formOwnerName: params.memberName || "家庭成員",
        formPetName: params.petName || "",
        formBreed: params.species || "",
        sourceLineId: "U_FAMILY_" + Date.now(),
        status: "待處理"
      });
      return Promise.resolve({ ok: true, message: "已送出家庭綁定申請，店家確認後即可共用毛孩資料！" });
    }
    if (action === "staff_update_day_rule") {
      st.mockDaySlotRules = st.mockDaySlotRules || {};
      const rules = st.mockDaySlotRules;
      const dateStr = String(params.date || "").trim();
      const timeStr = String(params.time || "").trim();
      const key = timeStr ? (dateStr + "_" + timeStr) : dateStr;
      const mode = String(params.mode || "").trim();
      const petRule = String(params.petRule || "").trim();
      const prevExtra = !timeStr && rules[key] && Array.isArray(rules[key].extraSlots) ? rules[key].extraSlots.slice() : null;
      if (mode === "add_extra_slot") {
        rules[dateStr] = Object.assign({}, rules[dateStr] || {});
        const list = Array.isArray(rules[dateStr].extraSlots) ? rules[dateStr].extraSlots.slice() : [];
        if (list.indexOf(timeStr) === -1) list.push(timeStr);
        list.sort();
        rules[dateStr].extraSlots = list;
        if (rules[dateStr].closed) { delete rules[dateStr].closed; rules[dateStr].open = true; }
        rules[dateStr + "_" + timeStr] = { open: true, petRule: petRule || "" };
      } else if (mode === "remove_extra_slot") {
        if (rules[dateStr] && Array.isArray(rules[dateStr].extraSlots)) {
          rules[dateStr].extraSlots = rules[dateStr].extraSlots.filter(function (x) { return x !== timeStr; });
          if (!rules[dateStr].extraSlots.length) delete rules[dateStr].extraSlots;
          if (!Object.keys(rules[dateStr]).length) delete rules[dateStr];
        }
        delete rules[dateStr + "_" + timeStr];
      } else if (mode === "auto") {
        if (!timeStr) {
          Object.keys(rules).forEach(function (rk) { if (rk.indexOf(dateStr + "_") === 0) delete rules[rk]; });
        }
        if (prevExtra && prevExtra.length) rules[key] = { extraSlots: prevExtra };
        else delete rules[key];
      } else if (mode === "open") {
        rules[key] = Object.assign(prevExtra ? { extraSlots: prevExtra } : {}, { open: true, petRule: petRule || "" });
      } else if (mode === "full") {
        if (!timeStr) {
          rules[dateStr] = Object.assign(prevExtra ? { extraSlots: prevExtra } : {}, { full: true });
          Object.keys(rules).forEach(function (rk) { if (rk.indexOf(dateStr + "_") === 0) delete rules[rk]; });
        } else {
          rules[key] = { full: true };
        }
      } else if (mode === "closed" || petRule === "closed") {
        rules[key] = Object.assign(prevExtra ? { extraSlots: prevExtra } : {}, { closed: true, reason: "公休" });
      } else if (!petRule) {
        if (prevExtra && prevExtra.length) rules[key] = { extraSlots: prevExtra };
        else delete rules[key];
      } else {
        rules[key] = Object.assign(prevExtra ? { extraSlots: prevExtra } : {}, { petRule: petRule });
      }
      return Promise.resolve({ ok: true, date: dateStr, time: timeStr, petRule: petRule, mode: mode, daySlotRules: rules });
    }
    if (action === "staff_family_list") {
      return Promise.resolve({
        ok: true,
        families: [
          {
            familyId: "F-0001",
            primaryOwner: st.profile.owner.name,
            phone: st.profile.owner.phone,
            members: ["陳小美（主帳號）", "陳爸爸（已綁定）"],
            pets: st.profile.pets.map(function (p) {
              return { petId: p.petId, name: p.name, species: p.species, breed: p.breed, score: p.score || "5★", internalNote: p.groomingNote || "" };
            })
          }
        ]
      });
    }
    if (action === "staff_save_visit_note") {
      return Promise.resolve({ ok: true, recordId: params.recordId });
    }
    if (action === "staff_booking_list") {
      st.mockBookings = st.mockBookings || [
        {
          recordId: "G-0099",
          date: todayIsoTaipei(2),
          time: "14:00",
          wishSlots: [
            { date: todayIsoTaipei(2), time: "14:00" },
            { date: todayIsoTaipei(2), time: "16:00" },
            { date: todayIsoTaipei(3), time: "11:00" }
          ],
          petName: "奶茶、大白",
          service: "基礎洗澡",
          status: "許願待確認",
          ownerName: "陳小美",
          phone: "0912345678",
          customerNote: "奶茶怕吹風機",
          calendarSynced: false
        },
        {
          recordId: "G-0098",
          date: todayIsoTaipei(0),
          time: "11:00",
          petName: "奶茶",
          service: "基礎洗澡",
          status: "已確認",
          ownerName: "陳小美",
          phone: "0912345678",
          groomer: "沙沙",
          calendarSynced: true,
          paymentStatus: "未收款"
        }
      ];
      const wanted = Array.isArray(params.statuses) && params.statuses.length ? params.statuses : ["許願待確認", "待店家確認"];
      const list = st.mockBookings.filter(function (b) { return wanted.indexOf(b.status) !== -1; });
      return Promise.resolve({
        ok: true,
        needShopConfirm: true,
        counts: {},
        bookings: list,
        serviceCatalog: [
          { name: "基礎洗澡", price: "600" },
          { name: "日常洗護", price: "900" },
          { name: "全身造型大美容", price: "1400" }
        ],
        addonCatalog: [
          { name: "剃腳底毛", price: "100" },
          { name: "拆結", price: "200" },
          { name: "藥浴", price: "250" }
        ],
        groomers: ["沙沙", "史丹利"],
        paymentMethods: ["現金", "轉帳", "LINE 轉帳"]
      });
    }
    if (action === "staff_sync_calendar") {
      (st.mockBookings || []).forEach(function (b) {
        if (b.recordId === params.recordId) b.calendarSynced = true;
      });
      return Promise.resolve({ ok: true, recordId: params.recordId, synced: true, action: "updated" });
    }
    if (action === "staff_quick_booking") {
      st.mockBookings = st.mockBookings || [];
      const dates = Array.isArray(params.dates) && params.dates.length
        ? params.dates : [params.date || todayIsoTaipei(0)];
      const visitType = params.visitType === "包月" ? "包月" : "單次";
      const created = dates.map(function (d, idx) {
        const newBk = {
          recordId: "G-" + String(100 + st.mockBookings.length + idx),
          date: d,
          time: params.time || "14:00",
          petName: "奶茶",
          service: params.service || "基礎洗澡",
          status: "已確認",
          ownerName: "陳小美",
          phone: params.phone || "0912345678",
          groomer: params.groomer || "沙沙",
          visitType: visitType,
          calendarSynced: params.syncCalendar !== false,
          paymentStatus: "未收款"
        };
        return newBk;
      });
      created.slice().reverse().forEach(function (b) { st.mockBookings.unshift(b); });
      return Promise.resolve({ ok: true, booking: created[0], bookings: created, count: created.length });
    }
    if (action === "staff_checkout_booking") {
      (st.mockBookings || []).forEach(function (b) {
        if (b.recordId === params.recordId) {
          b.amount = Number(params.amount || 0);
          b.paymentStatus = params.paymentStatus || "已收款";
          b.paymentMethod = params.paymentMethod || "現金";
          b.groomer = params.groomer || "沙沙";
          b.addons = Array.isArray(params.addons) ? params.addons.join("、") : "";
        }
      });
      return Promise.resolve({
        ok: true,
        recordId: params.recordId,
        amount: Number(params.amount || 0),
        copyText: "🐾 奶茶 美容結帳明細（" + todayIsoTaipei(0) + "）\n・主項目：" + (params.service || "基礎洗澡") + "\n・實收金額：NT$ " + Number(params.amount || 0)
      });
    }
    if (action === "staff_revenue_stats") {
      return Promise.resolve({
        ok: true,
        month: params.month || todayIsoTaipei(0).slice(0, 7),
        summary: { totalRevenue: 28600, totalCount: 24, avgTicket: 1192 },
        bySpecies: { "犬": { amount: 21400, count: 18 }, "貓": { amount: 7200, count: 6 }, "其他": { amount: 0, count: 0 } },
        byPayment: { "現金": { amount: 15200, count: 13 }, "LINE 轉帳": { amount: 9400, count: 8 }, "轉帳": { amount: 4000, count: 3 } },
        byGroomer: { "沙沙": { amount: 16800, count: 14 }, "史丹利": { amount: 11800, count: 10 } },
        byVisitType: { "單次": { amount: 19600, count: 16 }, "包月": { amount: 9000, count: 8 } },
        daily: [{ date: todayIsoTaipei(0), amount: 2400, count: 2 }, { date: todayIsoTaipei(-1), amount: 3800, count: 3 }],
        topPets: [{ petId: "P-0001", petName: "奶茶", species: "犬", phone: "0912345678", visitCount: 6, totalSpent: 7200, lastVisitDate: todayIsoTaipei(0) }]
      });
    }
    if (action === "staff_confirm_payment" || action === "staff_confirm_booking") {
      (st.mockBookings || []).forEach(function (b) {
        if (b.recordId === params.recordId) {
          b.status = "已確認";
          if (params.confirmedDate) b.date = params.confirmedDate;
          if (params.confirmedTime) b.time = params.confirmedTime;
          b.confirmedSlot = { date: b.date, time: b.time };
        }
      });
      return Promise.resolve({ ok: true, recordId: params.recordId, status: "已確認" });
    }
    if (action === "staff_cancel_booking") {
      return Promise.resolve({ ok: true, recordId: params.recordId, status: "已取消" });
    }
    if (action === "staff_extend_booking") {
      return Promise.resolve({ ok: true, recordId: params.recordId, status: "許願待確認", deadline: "" });
    }
    if (action === "staff_link_event") {
      return Promise.resolve({ ok: true, eventId: params.eventId, phone: params.phone, customerName: "陳小美" });
    }
    if (action === "staff_calendar") {
      const from = params.from || todayIsoTaipei(0);
      const to = params.to || todayIsoTaipei(6);
      const today = todayIsoTaipei(0);
      const tomorrow = todayIsoTaipei(1);
      const dayAfter = todayIsoTaipei(2);
      const bkId = (st.mockBookings && st.mockBookings[0] && st.mockBookings[0].recordId) || "G-0099";
      const allEvents = [
        {
          id: "EV_BK_1",
          sourceId: "__bookings",
          kind: "booking",
          title: "奶茶・基礎洗澡",
          allDay: false,
          date: today,
          endDate: today,
          startTime: "10:00",
          endTime: "11:00",
          location: "",
          description: "",
          color: "#8E5B2E",
          booking: {
            recordId: bkId,
            status: "許願待確認",
            petName: "奶茶",
            ownerName: "陳小美",
            phone: "0912345678",
            service: "基礎洗澡",
            deposit: 0,
            last5: ""
          }
        },
        {
          id: "EV_CAL_1",
          sourceId: "src_booking",
          kind: "event",
          title: "奶茶 大美容",
          allDay: false,
          date: today,
          endDate: today,
          startTime: "14:00",
          endTime: "16:00",
          location: "溫莎城堡寵物沙龍",
          description: "固定客人\n怕大聲吹風機",
          color: "#C0843D"
        },
        {
          id: "EV_CAL_2",
          sourceId: "src_booking",
          kind: "event",
          title: "店休",
          allDay: true,
          date: tomorrow,
          endDate: tomorrow,
          startTime: "",
          endTime: "",
          location: "",
          description: "公休日",
          color: "#C0843D"
        },
        {
          id: "EV_CAL_3",
          sourceId: "src_phil",
          kind: "event",
          title: "看牙醫",
          allDay: false,
          date: dayAfter,
          endDate: dayAfter,
          startTime: "12:00",
          endTime: "13:30",
          location: "中和牙醫診所",
          description: "",
          color: "#4285F4"
        }
      ];
      const filtered = allEvents.filter(function (ev) {
        return (ev.endDate || ev.date) >= from && ev.date <= to;
      });
      return Promise.resolve({
        ok: true,
        from: from,
        to: to,
        sources: [
          { sourceId: "src_booking", name: "美容預約", type: "google", purpose: "預約寫入", color: "#C0843D", ok: true },
          { sourceId: "src_phil", name: "Phil 私人", type: "google", purpose: "算忙碌", color: "#4285F4", ok: true },
          { sourceId: "src_family", name: "家庭", type: "ics", purpose: "只顯示", color: "#34A853", ok: false, error: "讀取逾時" },
          { sourceId: "__bookings", name: "系統預約", type: "system", purpose: "系統", color: "#8E5B2E", ok: true }
        ],
        events: filtered,
        warnings: [
          { sourceId: "src_family", name: "家庭", message: "讀取逾時" }
        ]
      });
    }
    if (action === "staff_booking_settings") {
      if (!st.mockBookingSettings) {
        st.mockBookingSettings = {
          deposit: 0, deadlineHours: 24, bankAccount: "",
          needShopConfirm: true, notifyStaff: true, notifyCustomerOnWishExpire: true,
          wishExpiredReplyText: "很可惜這次沒能媒合到合適的時段，希望下次有機會再為您與毛孩服務！\n若之後有其他方便的時間，歡迎隨時再從選單「查空檔」重新許願或直接私訊我們喔 ✨",
          weeklyDefaults: { "0": "open", "1": "closed", "2": "open", "3": "open", "4": "open", "5": "open", "6": "open" }
        };
      }
      if (params.op === "save") {
        const inp = params.settings || {};
        st.mockBookingSettings = Object.assign({}, st.mockBookingSettings, inp);
      }
      return {
        ok: true,
        settings: Object.assign({}, st.mockBookingSettings, { daySlotRules: st.mockDaySlotRules || {} }),
        missingKeys: []
      };
    }
    if (action === "staff_calendar_sources") {
      if (!st.mockCalendarSources) {
        st.mockCalendarSources = [
          {
            sourceId: "src_booking",
            name: "美容預約",
            type: "google",
            value: "primary",
            valueMasked: "primary",
            purpose: "預約寫入",
            color: "#C0843D",
            enabled: true,
            legacy: true
          },
          {
            sourceId: "src_phil",
            name: "Phil 私人",
            type: "google",
            value: "phil.personal@gmail.com",
            valueMasked: "phil.personal@gmail.com",
            purpose: "算忙碌",
            color: "#4285F4",
            enabled: true
          },
          {
            sourceId: "src_family",
            name: "家庭",
            type: "ics",
            value: "",
            valueMasked: "p123-caldav.icloud.com/…",
            purpose: "只顯示",
            color: "#34A853",
            enabled: true
          }
        ];
      }
      const op = params.op || "list";
      const toPublicSources = function () {
        return st.mockCalendarSources.map(function (s) {
          return Object.assign({}, s, { value: s.type === "ics" ? "" : s.value });
        });
      };
      const getWriteId = function () {
        const w = st.mockCalendarSources.find(function (s) { return s.purpose === "預約寫入"; });
        return w ? w.sourceId : "";
      };
      if (op === "list") {
        return Promise.resolve({
          ok: true,
          sheetReady: true,
          writeSourceId: getWriteId(),
          sources: toPublicSources()
        });
      }
      if (op === "test") {
        return Promise.resolve({
          ok: true,
          test: { ok: true, calendarName: "（預覽）測試日曆", eventCount: 12, message: "" }
        });
      }
      if (op === "save") {
        const inp = params.source || {};
        const name = String(inp.name || "").trim();
        const type = inp.type === "ics" ? "ics" : "google";
        const purpose = String(inp.purpose || "只顯示");
        if (!name) {
          return Promise.resolve({ ok: false, error: "validation", message: "請輸入日曆名稱" });
        }
        if (type === "ics" && purpose === "預約寫入") {
          return Promise.resolve({ ok: false, error: "validation", message: "訂閱網址（.ics）不能設為「預約寫入」" });
        }
        const maskDomain = function (rawUrl) {
          const m = String(rawUrl || "").match(/^(?:webcal|https?):\/\/([^\/?#]+)/i);
          return m ? (m[1] + "/…") : "ics-feed/…";
        };
        const existingIdx = inp.sourceId
          ? st.mockCalendarSources.findIndex(function (s) { return s.sourceId === inp.sourceId; })
          : -1;
        if (existingIdx === -1 && !String(inp.value || "").trim()) {
          return Promise.resolve({ ok: false, error: "validation", message: "請輸入日曆 ID 或訂閱網址" });
        }
        let saved;
        if (existingIdx >= 0) {
          const prev = st.mockCalendarSources[existingIdx];
          const rawVal = String(inp.value || "").trim();
          const newMasked = type === "ics"
            ? (rawVal ? maskDomain(rawVal) : prev.valueMasked)
            : (rawVal || prev.value);
          saved = {
            sourceId: prev.sourceId,
            name: name,
            type: type,
            value: type === "ics" ? "" : (rawVal || prev.value),
            valueMasked: newMasked,
            purpose: purpose,
            color: inp.color || prev.color || "#4285F4",
            enabled: inp.enabled !== false,
            legacy: prev.legacy
          };
          st.mockCalendarSources[existingIdx] = saved;
        } else {
          const rawVal = String(inp.value || "").trim();
          saved = {
            sourceId: "src_" + (st.mockCalendarSources.length + 1),
            name: name,
            type: type,
            value: type === "ics" ? "" : rawVal,
            valueMasked: type === "ics" ? maskDomain(rawVal) : rawVal,
            purpose: purpose,
            color: inp.color || "#4285F4",
            enabled: inp.enabled !== false
          };
          st.mockCalendarSources.push(saved);
        }
        return Promise.resolve({
          ok: true,
          sources: toPublicSources(),
          source: Object.assign({}, saved, { value: saved.type === "ics" ? "" : saved.value })
        });
      }
      if (op === "delete") {
        st.mockCalendarSources = st.mockCalendarSources.filter(function (s) { return s.sourceId !== params.sourceId; });
        return Promise.resolve({ ok: true, sources: toPublicSources() });
      }
      return Promise.resolve({ ok: false, error: "validation", message: "不支援的操作" });
    }
    return Promise.resolve({ ok: false, error: "unknown_action", message: "不支援的動作" });
  }

  // 同一頁只呼叫一次 liff.init（查空檔頁會先初始化看參數，按預約才要求登入）
  const liffInitPromises = {};
  function liffInitOnce(liffId) {
    if (!window.liff) {
      return Promise.reject(new Error("no liff sdk"));
    }
    if (!liffInitPromises[liffId]) {
      liffInitPromises[liffId] = window.liff.init({ liffId: liffId });
    }
    return liffInitPromises[liffId];
  }

  async function initLiffAuth(liffId) {
    if (isMockMode()) {
      return {
        ok: true,
        isMock: true,
        idToken: "MOCK_ID_TOKEN",
        sub: getParam("role") === "staff" ? "U_STAFF_001" : "U_CUST_A",
        displayName: "測試模式"
      };
    }

    if (!window.liff) {
      return { ok: false, error: "auth", message: "找不到 LINE LIFF 套件，請在 LINE 內開啟此連結" };
    }

    const tryKey = "pwc_login_try_" + liffId;
    try {
      await liffInitOnce(liffId);
    } catch (err) {
      return {
        ok: false,
        error: "auth",
        message: "無法初始化 LINE 登入，請關閉頁面再從選單打開"
      };
    }

    if (!window.liff.isLoggedIn()) {
      if (!sessionStorage.getItem(tryKey)) {
        sessionStorage.setItem(tryKey, "1");
        window.liff.login({ redirectUri: window.location.href });
        return { ok: false, redirecting: true, error: "auth", message: "正在前往 LINE 登入…" };
      }
      return { ok: false, error: "auth", message: "請使用 LINE 開啟此頁面完成登入" };
    }

    let idToken = window.liff.getIDToken();
    const jwt = parseJwtPayload(idToken);
    const isExpired = !idToken || !jwt || (jwt.exp && jwt.exp * 1000 <= Date.now() + 15000);

    if (isExpired) {
      const reauthKey = "pwc_reauth_try_" + liffId;
      if (!sessionStorage.getItem(reauthKey)) {
        sessionStorage.setItem(reauthKey, "1");
        try {
          window.liff.logout();
          window.liff.login({ redirectUri: window.location.href });
          return { ok: false, redirecting: true, error: "auth", message: "正在重新整理登入狀態…" };
        } catch (ignore) {
          // 繼續回傳逾時訊息
        }
      }
      return { ok: false, error: "auth", message: "登入已逾時，請關閉頁面再從選單打開" };
    }

    sessionStorage.removeItem(tryKey);
    sessionStorage.removeItem("pwc_reauth_try_" + liffId);

    return {
      ok: true,
      isMock: false,
      idToken: idToken,
      sub: (jwt && jwt.sub) || "",
      displayName: (jwt && jwt.name) || ""
    };
  }

  // ---------- 逾時與登入過期處理（程式檢視第 12 項） ----------
  const GET_TIMEOUT_MS = 15000;
  const POST_TIMEOUT_MS = 20000;
  const SLOW_POST_TIMEOUT_MS = 60000; // 送顧客單要產生 PDF，比較久

  async function fetchWithTimeout(url, options, timeoutMs) {
    if (typeof AbortController !== "function") return fetch(url, options);
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    try {
      return await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  function isAbortError(e) {
    return Boolean(e && (e.name === "AbortError" || e.code === 20));
  }

  function tokenFresh(token) {
    const jwt = parseJwtPayload(token);
    return Boolean(token && jwt && (!jwt.exp || jwt.exp * 1000 > Date.now() + 15000));
  }

  /**
   * 登入過期時換新的 ID token：LIFF 手上有新的就直接換；沒有就重新登入一次（5 分鐘內最多一次，避免無限跳轉）。
   * 回傳 "refreshed"（authCtx 已更新）、"redirecting"（正在前往登入）或 "failed"。
   */
  function refreshAuth(authCtx) {
    if (!authCtx || authCtx.isMock || !window.liff) return "failed";
    try {
      const fresh = window.liff.getIDToken();
      if (fresh && fresh !== authCtx.idToken && tokenFresh(fresh)) {
        authCtx.idToken = fresh;
        return "refreshed";
      }
    } catch (ignore) {
      // 改走重新登入
    }
    const key = "pwc_relogin_at";
    let last = 0;
    try { last = Number(sessionStorage.getItem(key) || 0); } catch (ignore) { /* 無痕模式 */ }
    if (Date.now() - last < 5 * 60 * 1000) return "failed";
    try {
      sessionStorage.setItem(key, String(Date.now()));
    } catch (ignore) { /* 無痕模式 */ }
    try {
      try { window.liff.logout(); } catch (ignore) { /* 沒登入也沒關係 */ }
      window.liff.login({ redirectUri: window.location.href });
      return "redirecting";
    } catch (ignore) {
      return "failed";
    }
  }

  async function apiGetSlots(opts) {
    if (isMockMode()) {
      return handleMockGetSlots();
    }
    const apiUrl = String(cfg.API_URL || "").trim();
    if (!apiUrl) {
      return {
        ok: false,
        error: "not_ready",
        message: "時段查詢後端尚未完成設定，完成試算表部署並填入網址後即可即時讀取日曆。（可於網址加上 ?mock=1 預覽畫面）"
      };
    }
    try {
      const url = apiUrl + (apiUrl.indexOf("?") !== -1 ? "&" : "?") + "action=slots" + (opts && opts.fresh ? "&fresh=1" : "");
      // ngrok 免費網址對瀏覽器的 GET 會先回一頁警告（HTML、沒有 CORS 標頭），導致 fetch 失敗；加這個標頭可以跳過。
      const resp = await fetchWithTimeout(url, { method: "GET", redirect: "follow", headers: { "ngrok-skip-browser-warning": "1" } }, GET_TIMEOUT_MS);
      if (!resp.ok) {
        return { ok: false, error: "network", message: "讀取失敗（" + resp.status + "），請稍後再試" };
      }
      return await resp.json();
    } catch (e) {
      if (isAbortError(e)) return { ok: false, error: "network", message: "連線逾時，請稍後再試" };
      return { ok: false, error: "network", message: "無法連線到伺服器，請稍後再試" };
    }
  }

  async function apiPost(action, params, authCtx) {
    if (isMockMode()) {
      return handleMockPost(action, params || {});
    }
    const apiUrl = String(cfg.API_URL || "").trim();
    if (!apiUrl) {
      return {
        ok: false,
        error: "not_ready",
        message: "系統後端網址尚未設定，完成 Google Apps Script 部署並填入網址後即可正式執行。"
      };
    }
    // 送出前發現 token 已過期：先換新的
    if (authCtx && !authCtx.isMock && authCtx.idToken && !tokenFresh(authCtx.idToken)) {
      const st = refreshAuth(authCtx);
      if (st === "redirecting") return { ok: false, error: "auth", redirecting: true, message: "登入已逾時，正在重新登入…" };
    }
    const timeoutMs = action === "submit_form" ? SLOW_POST_TIMEOUT_MS : POST_TIMEOUT_MS;
    const send = async function (retryLeft) {
      const body = Object.assign({}, params || {}, {
        action: action,
        idToken: authCtx && authCtx.idToken ? authCtx.idToken : "",
        lineDisplayName: authCtx && authCtx.displayName ? authCtx.displayName : ""
      });
      // 使用 text/plain 避開 CORS preflight
      const resp = await fetchWithTimeout(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        redirect: "follow",
        body: JSON.stringify(body)
      }, timeoutMs);
      if (!resp.ok) {
        if (resp.status >= 502 && resp.status <= 504 && retryLeft > 0) {
          await new Promise(function (r) { setTimeout(r, 800); });
          return send(retryLeft - 1);
        }
        return { ok: false, error: "network", message: "伺服器回應失敗，請稍後再試" };
      }
      return await resp.json();
    };
    try {
      let res = await send(1);
      // 後端說登入過期：換新 token 重送一次；換不到就重新登入
      if (res && res.error === "auth" && authCtx && !authCtx.isMock) {
        const st = refreshAuth(authCtx);
        if (st === "refreshed") res = await send(0);
        else if (st === "redirecting") return { ok: false, error: "auth", redirecting: true, message: "登入已逾時，正在重新登入…" };
      }
      return res;
    } catch (e) {
      if (isAbortError(e)) {
        return {
          ok: false, error: "network", timeout: true,
          message: "連線逾時，請稍後再試（如果剛剛已經送出，請先確認一下是不是已經成功，避免重複送出）"
        };
      }
      return { ok: false, error: "network", message: "網路連線中斷，請檢查網路後重試" };
    }
  }

  const FONT_SCALE_KEY = "pwc_font_scale";
  const FONT_SCALES = [
    { id: "md", cls: "", label: "A 字級：標準" },
    { id: "lg", cls: "pwc-font-lg", label: "A+ 大字" },
    { id: "xl", cls: "pwc-font-xl", label: "A++ 特大" }
  ];

  function getSavedFontScale() {
    try {
      const v = localStorage.getItem(FONT_SCALE_KEY);
      if (FONT_SCALES.some(function (s) { return s.id === v; })) return v;
    } catch (_) {}
    return "md";
  }

  function applyFontScale(id) {
    const root = document.documentElement;
    FONT_SCALES.forEach(function (s) {
      if (s.cls) root.classList.remove(s.cls);
    });
    const found = FONT_SCALES.find(function (s) { return s.id === id; }) || FONT_SCALES[0];
    if (found.cls) root.classList.add(found.cls);
    try { localStorage.setItem(FONT_SCALE_KEY, found.id); } catch (_) {}
    return found;
  }

  function mountFontToggle() {
    if (document.getElementById("pwcFontToggle")) return;
    const current = applyFontScale(getSavedFontScale());
    const btn = document.createElement("button");
    btn.id = "pwcFontToggle";
    btn.type = "button";
    btn.className = "font-size-btn";
    btn.textContent = current.label;
    btn.setAttribute("aria-label", "切換字體大小");
    btn.addEventListener("click", function () {
      const curId = getSavedFontScale();
      const idx = FONT_SCALES.findIndex(function (s) { return s.id === curId; });
      const next = FONT_SCALES[(idx + 1) % FONT_SCALES.length];
      applyFontScale(next.id);
      btn.textContent = next.label;
      showToast("已切換為「" + next.label.replace(/^A\+* ?/, "") + "」");
    });

    const headerTop = document.querySelector(".app-header .header-top");
    if (headerTop) {
      headerTop.appendChild(btn);
    } else {
      btn.classList.add("is-floating");
      document.body.appendChild(btn);
    }
  }

  applyFontScale(getSavedFontScale());
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountFontToggle);
  } else {
    mountFontToggle();
  }

  window.PwcApi = {
    escapeHtml: escapeHtml,
    getParam: getParam,
    isMockMode: isMockMode,
    showToast: showToast,
    buildOaMessageUrl: buildOaMessageUrl,
    todayIsoTaipei: todayIsoTaipei,
    formatMmDdWeekday: formatMmDdWeekday,
    errorText: errorText,
    initLiffAuth: initLiffAuth,
    liffInitOnce: liffInitOnce,
    apiGetSlots: apiGetSlots,
    apiPost: apiPost
  };
})();
