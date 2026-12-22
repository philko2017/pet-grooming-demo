/**
 * 線上預約共用元件：許願單與預約狀態摘要卡片
 * 查空檔頁（許願單送出完成）與我的紀錄（我的預約）共用。
 */
(function () {
  const api = window.PwcApi;

  const STATUS_TEXT = {
    "許願待確認": { cls: "pill-amber", hint: "已收到您的許願時段！店家會在 LINE 對話中與您敲定最終時間，確認後才鎖定時段喔。" },
    "待店家確認": { cls: "pill-amber", hint: "店家確認後就完成預約，請留意 LINE 訊息～" },
    "已確認": { cls: "pill-green", hint: "預約已成立，當天請提早 10 分鐘到店喔！" },
    "已取消（許願已過期）": { cls: "pill-red", hint: "這筆許願單的希望時段已過期，歡迎重新查看空檔送出新許願單。" },
    "已取消": { cls: "pill-red", hint: "這筆預約已取消，所選時段已釋出。" }
  };

  function statusPill(status) {
    const s = STATUS_TEXT[status] || { cls: "" };
    return '<span class="pill ' + s.cls + '">' + api.escapeHtml(status || "") + "</span>";
  }

  function dateLabel(iso) {
    const f = api.formatMmDdWeekday(iso);
    return f.label + (f.weekdayLabel ? "（週" + f.weekdayLabel + "）" : "");
  }

  function summaryRow(k, v) {
    return '<div class="summary-row"><span class="summary-k">' + api.escapeHtml(k) + '</span><span class="summary-v">' + v + "</span></div>";
  }

  /**
   * 在 container 畫出一筆預約／許願單卡片。
   * opts：{ booking, wishText }
   */
  function render(container, opts) {
    const b = opts.booking || {};
    const info = STATUS_TEXT[b.status] || { hint: "" };
    const wishList = Array.isArray(b.wishSlots) && b.wishSlots.length
      ? b.wishSlots
      : (b.date ? [{ date: b.date, time: b.time }] : []);
    const html = [];

    html.push('<div class="card">');
    html.push(
      '<h2 class="card-title"><span>📅 ' +
      (b.status === "已確認" ? api.escapeHtml(dateLabel(b.date) + " " + (b.time || "")) : "預約許願單") +
      "</span>" + statusPill(b.status) + "</h2>"
    );
    html.push(summaryRow("毛孩", api.escapeHtml(b.petName || (Array.isArray(b.petNames) ? b.petNames.join("、") : ""))));
    html.push(summaryRow("服務", api.escapeHtml(b.service || "")));
    html.push(summaryRow("預約編號", api.escapeHtml(b.recordId || "")));

    if (b.status !== "已確認" && wishList.length) {
      const wishHtml = wishList.map(function (w, idx) {
        return "<div><strong>志願 " + (idx + 1) + "：</strong>" + api.escapeHtml(dateLabel(w.date) + " " + w.time) + "</div>";
      }).join("");
      html.push(summaryRow("希望時段", '<div style="text-align:right;line-height:1.6;">' + wishHtml + "</div>"));
    }

    if (b.note) {
      html.push(summaryRow("備註", api.escapeHtml(b.note)));
    }
    if (info.hint) {
      html.push('<div class="notice-banner" style="margin-top:10px;">' + api.escapeHtml(info.hint) + "</div>");
    }
    html.push("</div>");
    container.innerHTML = html.join("");
  }

  window.PwcBookingPay = { render: render, statusPill: statusPill };
})();
