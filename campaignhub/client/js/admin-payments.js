// Payments (Req 24, 25) - package fees and donations
const admin = requireRole("admin");
if (admin) {
  fillUserChip(admin);
  renderSidebar("admin", "payments");
}

const $ = (id) => document.getElementById(id);
let data = null;
let tab = "all";

async function load() {
  try {
    data = await api("/payments/admin");
    drawStats();
    drawManagers();
    drawTabs();
    drawPayments();
  } catch (err) {
    toast(err.message, "error");
  }
}

function drawStats() {
  const t = data.totals;
  const active = data.managers.filter((m) => m.active).length;
  $("payStats").innerHTML = `
    <div class="stat"><div class="ico green">${NAV_ICONS.card}</div><div><div class="num">${formatMoney(t.packages)}</div><div class="lbl">Package income (${t.packageCount})</div></div></div>
    <div class="stat"><div class="ico indigo">${META_ICONS.heart}</div><div><div class="num">${formatMoney(t.donations)}</div><div class="lbl">Donations raised (${t.donationCount})</div></div></div>
    <div class="stat"><div class="ico cyan">${ICONS.users}</div><div><div class="num">${active} / ${data.managers.length}</div><div class="lbl">Managers with a package</div></div></div>
    <div class="stat"><div class="ico amber">${ICONS.clock}</div><div><div class="num">${formatMoney(data.package.price)}</div><div class="lbl">Package price / ${data.package.days} days</div></div></div>`;
}

function drawManagers() {
  if (!data.managers.length) {
    $("mgrRows").innerHTML = `<tr><td colspan="4" class="empty">No managers yet.</td></tr>`;
    return;
  }
  $("mgrRows").innerHTML = data.managers
    .map((m) => `
      <tr>
        <td><div class="person"><div class="avatar sm">${esc(initials(m.name))}</div><div><strong>${esc(m.name)}</strong><small>${esc(m.email)}</small></div></div></td>
        <td>${esc(m.organization || "-")}</td>
        <td>${m.active ? `<span class="badge active">Active · ${m.daysLeft} day${m.daysLeft === 1 ? "" : "s"} left</span>` : m.expiresAt ? `<span class="badge rejected">Expired</span>` : `<span class="badge draft">Never paid</span>`}</td>
        <td>${m.expiresAt ? formatDate(m.expiresAt) : "-"}</td>
      </tr>`)
    .join("");
}

function drawTabs() {
  const n = { all: data.payments.length, package: 0, donation: 0 };
  data.payments.forEach((p) => n[p.type]++);
  $("payTabs").innerHTML = [["all", "All"], ["package", "Packages"], ["donation", "Donations"]]
    .map(([k, l]) => `<button class="tab ${k === tab ? "active" : ""}" data-t="${k}">${l} <span class="count">${n[k]}</span></button>`)
    .join("");
}
$("payTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-t]");
  if (!b) return;
  tab = b.dataset.t;
  drawTabs();
  drawPayments();
});
onSearch(drawPayments);

function drawPayments() {
  if (!data) return;
  const list = data.payments.filter((p) => (tab === "all" || p.type === tab) && searchMatch(p.from, p.for, p.transactionId));
  if (!list.length) {
    $("payRows").innerHTML = searchText() ? searchEmptyRow(7) : `<tr><td colspan="7" class="empty">${ICONS.inbox}<div>No payments yet.</div></td></tr>`;
    return;
  }
  $("payRows").innerHTML = list
    .map((p) => `
      <tr>
        <td>${formatDate(p.paidAt)}</td>
        <td>${p.type === "package" ? `<span class="badge approved">Package</span>` : `<span class="badge active">Donation</span>`}</td>
        <td>${esc(p.from)}</td>
        <td>${esc(p.for)}${p.periodEnd ? `<small class="muted" style="display:block">until ${formatDate(p.periodEnd)}</small>` : ""}</td>
        <td>${PAY_METHOD[p.method] || p.method}<small class="muted" style="display:block">${p.gateway === "sslcommerz" ? "SSLCommerz" : "Demo"}</small></td>
        <td><code>${esc(p.transactionId)}</code></td>
        <td class="right"><b>${formatMoney(p.amount)}</b></td>
      </tr>`)
    .join("");
}

load();
