// Package & Payments (Req 24, 25, 26)
const me = requireRole("manager");
if (me) {
  fillUserChip(me);
  renderSidebar("manager", "package");
}

const pkgBox = document.getElementById("pkgBox");
const donBox = document.getElementById("donBox");
const histRows = document.getElementById("histRows");

async function load() {
  try {
    const [pkg, mine] = await Promise.all([api("/payments/package"), api("/campaigns/mine")]);
    drawPackage(pkg.package, mine.campaigns);
    drawHistory(pkg.history);
    drawDonations(mine.campaigns.filter((c) => c.fundraisingGoal > 0));
  } catch (err) {
    toast(err.message, "error");
  }
}

function drawPackage(p, campaigns) {
  const live = campaigns.filter((c) => c.status === "active").length;
  let state;
  if (p.active) {
    state = `<span class="badge active">Active</span>
      <h2>Your package is active</h2>
      <p>Valid until <b>${formatDate(p.expiresAt)}</b> (${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} left). Your active campaigns are shown on the website.</p>`;
  } else if (p.expiresAt) {
    state = `<span class="badge rejected">Expired</span>
      <h2>Your package ended on ${formatDate(p.expiresAt)}</h2>
      <p>${live ? `<b>${live} active campaign${live === 1 ? " is" : "s are"} hidden</b> from the website and volunteers until you renew.` : "Renew it to send campaigns for approval and show them on the website."}</p>`;
  } else {
    state = `<span class="badge draft">No package</span>
      <h2>Buy the monthly package to publish campaigns</h2>
      <p>You can write drafts and plan tasks now. To send a campaign for approval and show it on the website, the package must be active.</p>`;
  }
  pkgBox.innerHTML = `
    <div class="pkg-state">${state}</div>
    <div class="pkg-offer">
      <small>${esc(p.name)}</small>
      <div class="pkg-price">${formatMoney(p.price)}<span> / ${p.days} days</span></div>
      <ul>
        <li>${ICONS.check}Publish campaigns on the website</li>
        <li>${ICONS.check}Volunteers can find and join them</li>
        <li>${ICONS.check}Online donations (fundraising)</li>
      </ul>
      <button class="btn btn-primary" id="buyBtn">${NAV_ICONS.card}${p.active ? "Renew for 30 more days" : "Pay now"}</button>
      ${p.active ? `<small class="muted">Renewing adds ${p.days} days after ${formatDate(p.expiresAt)}.</small>` : ""}
    </div>`;
  document.getElementById("buyBtn").addEventListener("click", buy);
}

async function buy(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const data = await api("/payments/package", { method: "POST" });
    window.location.href = data.url;
  } catch (err) {
    toast(err.message, "error");
    btn.disabled = false;
  }
}

function drawHistory(list) {
  if (!list.length) {
    histRows.innerHTML = `<tr><td colspan="5" class="empty">${ICONS.inbox}<div>No payments yet.</div></td></tr>`;
    return;
  }
  histRows.innerHTML = list
    .map((p) => `
      <tr>
        <td>${formatDate(p.paidAt || p.createdAt)}</td>
        <td><b>${formatMoney(p.amount)}</b></td>
        <td>${p.status === "paid" ? PAY_METHOD[p.method] || p.method : `<span class="badge rejected">${esc(p.status)}</span>`}</td>
        <td><code>${esc(p.transactionId || "-")}</code></td>
        <td>${p.periodEnd ? formatDate(p.periodEnd) : "-"}</td>
      </tr>`)
    .join("");
}

function drawDonations(list) {
  if (!list.length) {
    donBox.innerHTML = `<div class="empty-box">${ICONS.inbox}<h3>No fundraising yet</h3><p>Set a "Fundraising goal" when you create or edit a campaign. People can then donate from the website.</p></div>`;
    return;
  }
  donBox.innerHTML = `<div class="don-list">${list
    .map((c) => `
      <div class="don-row">
        <div><strong>${esc(c.title)}</strong> <span class="badge ${c.status}">${STATUS_LABEL[c.status]}</span></div>
        ${fundBarHTML(c.raised, c.fundraisingGoal, c.donors)}
        <button class="btn btn-light btn-sm" data-don="${c._id}">${META_ICONS.eye}See donations</button>
      </div>`)
    .join("")}</div>`;
}

donBox.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-don]");
  if (!b) return;
  try {
    const data = await api(`/payments/campaign/${b.dataset.don}`);
    openModal(
      `<h3>Donations</h3>
       ${fundBarHTML(data.total, data.goal, data.donations.length)}
       ${data.donations.length
         ? `<div class="table-wrap" style="margin-top:12px"><table>
              <thead><tr><th>Date</th><th>Donor</th><th>Message</th><th>Paid with</th><th class="right">Amount</th></tr></thead>
              <tbody>${data.donations.map((d) => `<tr><td>${formatDate(d.paidAt)}</td><td>${esc(d.donor)}${d.email ? `<small class="muted" style="display:block">${esc(d.email)}</small>` : ""}</td><td>${esc(d.message || "-")}</td><td>${PAY_METHOD[d.method] || ""}</td><td class="right"><b>${formatMoney(d.amount)}</b></td></tr>`).join("")}</tbody>
            </table></div>`
         : `<p class="muted" style="margin-top:12px">No donations yet.</p>`}`,
      { wide: true }
    );
  } catch (err) {
    toast(err.message, "error");
  }
});

load();
