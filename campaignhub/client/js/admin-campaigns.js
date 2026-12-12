const admin = requireRole("admin");
if (admin) {
  fillUserChip(admin);
  renderSidebar("admin", "campaigns");
}

const grid = document.getElementById("grid");
const tabsEl = document.getElementById("tabs");
// "completion_review" is an old state (managers now complete campaigns themselves); its tab shows only if one exists
const ALL_TABS = ["submitted", "completion_review", "approved", "active", "rejected", "completed", "removed", "all"];
let TABS = ALL_TABS.filter((t) => t !== "completion_review");
let campaigns = [];
let currentTab = ALL_TABS.includes(new URLSearchParams(location.search).get("tab")) ? new URLSearchParams(location.search).get("tab") : "submitted";

async function load() {
  try {
    const data = await api("/campaigns/admin");
    campaigns = data.campaigns;
    updateStats();
    renderTabs();
    render();
  } catch (err) {
    toast(err.message, "error");
  }
}

function updateStats() {
  const counts = countBy(campaigns);
  document.getElementById("sSubmitted").textContent = counts.submitted || 0;
  document.getElementById("sActive").textContent = counts.active || 0;
  document.getElementById("sRejected").textContent = counts.rejected || 0;
  const approvedBudget = campaigns
    .filter((c) => ["approved", "active", "completion_review", "completed"].includes(c.status))
    .reduce((sum, c) => sum + (c.budget || 0), 0);
  document.getElementById("sBudget").textContent = formatMoney(approvedBudget);
}

function renderTabs() {
  const counts = countBy(campaigns);
  TABS = ALL_TABS.filter((t) => t !== "completion_review" || currentTab === t || campaigns.some((c) => c.status === "completion_review"));
  tabsEl.innerHTML = TABS.map(
    (t) => `<button class="tab ${t === currentTab ? "active" : ""}" data-tab="${t}">
              ${t === "all" ? "All" : STATUS_LABEL[t]} <span class="count">${counts[t] || 0}</span>
            </button>`
  ).join("");
}

tabsEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  currentTab = b.dataset.tab;
  renderTabs();
  render();
});

onSearch(render);

function render() {
  const list = (currentTab === "all" ? campaigns : campaigns.filter((c) => c.status === currentTab)).filter((c) =>
    searchMatch(c.title, c.category, c.location, c.manager && c.manager.name, c.manager && c.manager.organization)
  );
  if (!list.length && searchText()) {
    grid.innerHTML = searchEmptyHTML();
    return;
  }
  if (!list.length) {
    grid.innerHTML = `
      <div class="empty-box">${ICONS.inbox}
        <h3>Nothing here</h3>
        <p>${currentTab === "submitted" ? "No campaigns are waiting for review right now." : currentTab === "completion_review" ? "No campaigns in this old state." : "No campaigns with this status."}</p>
      </div>`;
    return;
  }

  grid.innerHTML = list
    .map((c, i) => {
      const m = c.manager || {};
      let actions = "";
      if (c.status === "submitted")
        actions = `<button class="btn btn-success btn-sm" data-act="approve" data-id="${c._id}">${ICONS.check}Approve</button>
                   <button class="btn btn-outline-danger btn-sm" data-act="reject" data-id="${c._id}">${ICONS.x}Reject</button>`;
      else if (c.status === "completion_review" || (c.status === "completed" && c.completionReport))
        actions = `<button class="btn btn-light btn-sm" data-act="report" data-id="${c._id}">${NAV_ICONS.file}View report</button>`;
      else if (c.status === "removed")
        actions = `<button class="btn btn-light btn-sm" data-act="restore" data-id="${c._id}">${META_ICONS.restore}Restore</button>
                   <button class="btn btn-danger btn-sm" data-act="purge" data-id="${c._id}">${META_ICONS.trash}Delete permanently</button>`;
      else
        actions = `<button class="btn btn-outline-danger btn-sm" data-act="remove" data-id="${c._id}">${META_ICONS.ban}Remove</button>`;
      return `
        <article class="camp-card ${c.status === "removed" ? "is-removed" : ""}" style="--i:${i}">
          <div class="camp-top">
            <span class="cat-tag">${esc(c.category)}</span>
            <span class="badge ${c.status}">${STATUS_LABEL[c.status]}</span>
          </div>
          <h3>${esc(c.title)}</h3>
          <div class="camp-by"><div class="avatar sm">${esc(initials(m.name))}</div>${esc(m.name || "Unknown")}${m.organization ? " · " + esc(m.organization) : ""}</div>
          <p class="camp-desc">${esc(c.description)}</p>
          ${campaignMeta(c)}
          ${c.status === "rejected" ? `<div class="camp-note warn"><strong>Reason:</strong> ${esc(c.rejectionReason)}</div>` : ""}
          ${c.status === "removed" ? `<div class="camp-note warn"><strong>Removed:</strong> ${esc(c.removalReason)}<br><span style="opacity:.8">Was "${esc(STATUS_LABEL[c.statusBeforeRemoval] || c.statusBeforeRemoval)}" before removal</span></div>` : ""}
          ${c.status === "completion_review" ? `<div class="camp-note info">Report sent under the old rules. The manager will finish this campaign.</div>` : ""}
          <div class="camp-actions">
            <button class="btn btn-light btn-sm" data-act="view" data-id="${c._id}">${META_ICONS.eye}Details</button>
            ${c.status === "completed" && c.completionReport ? `<button class="btn btn-light btn-sm" data-act="report" data-id="${c._id}">${NAV_ICONS.file}Report</button>` : ""}
            ${actions}
          </div>
        </article>`;
    })
    .join("");
}

grid.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const c = campaigns.find((x) => x._id === b.dataset.id);
  if (!c) return;

  if (b.dataset.act === "view") {
    const modal = openModal(
      campaignDetailsHTML(c) +
        `<small class="detail-label" style="margin-top:14px">Planned tasks</small><div id="planBox"><p class="muted" style="font-size:13px">Loading...</p></div>` +
        (c.status === "submitted"
          ? `<div class="modal-actions">
               <button class="btn btn-outline-danger" data-m="reject">${ICONS.x}Reject</button>
               <button class="btn btn-success" data-m="approve">${ICONS.check}Approve</button>
             </div>`
          : c.status !== "removed"
          ? `<div class="modal-actions"><button class="btn btn-outline-danger" data-m="remove">${META_ICONS.ban}Remove campaign</button></div>`
          : ""),
      { wide: true }
    );
    // Req 27: the Admin sees the task plan before approving
    api(`/campaigns/${c._id}/tasks/admin`)
      .then((d) => {
        const box = modal.querySelector("#planBox");
        if (!box) return;
        box.innerHTML = d.tasks.length
          ? `<ul class="plan-list">${d.tasks.map((t) => `<li><div><strong>${esc(t.title)}</strong>${t.requiredSkill ? ` <span class="chip">${esc(t.requiredSkill)}</span>` : ""}<small>${esc(t.description || "")}</small></div><span class="muted">${priorityChip(t.priority)} Due ${formatDate(t.deadline)}</span></li>`).join("")}</ul>`
          : `<p class="muted" style="font-size:13px">No tasks planned.</p>`;
      })
      .catch(() => {});
    modal.addEventListener("click", (ev) => {
      const m = ev.target.closest("[data-m]");
      if (!m) return;
      modal.close();
      if (m.dataset.m === "approve") approve(c);
      else if (m.dataset.m === "reject") reject(c);
      else removeCampaign(c);
    });
  }
  if (b.dataset.act === "report") openReport(c);
  if (b.dataset.act === "approve") approve(c);
  if (b.dataset.act === "reject") reject(c);
  if (b.dataset.act === "remove") removeCampaign(c);
  if (b.dataset.act === "restore") restoreCampaign(c);
  if (b.dataset.act === "purge") purgeCampaign(c);
});

// ---------- Remove / restore / delete permanently (Req 17) ----------
function removeCampaign(c) {
  const live = c.status === "active";
  const modal = openModal(`
    <h3>Remove this campaign?</h3>
    <p>"${esc(c.title)}" by ${esc((c.manager && c.manager.name) || "the manager")} will be hidden from volunteers.
       The manager and applicants will see your reason. You can restore it later.</p>
    ${live ? `<div class="danger-zone">This campaign is <strong>active</strong>. Volunteers who joined will see that it was removed.</div>` : ""}
    <label for="rmReason" style="margin-top:14px">Reason for removal</label>
    <textarea id="rmReason" placeholder="e.g. Duplicate campaign - the same campaign was already created by another manager"></textarea>
    <div class="modal-actions">
      <button class="btn btn-light" data-c>Cancel</button>
      <button class="btn btn-danger" data-ok>${META_ICONS.ban}Remove campaign</button>
    </div>`);
  const input = modal.querySelector("#rmReason");
  input.focus();
  modal.querySelector("[data-c]").addEventListener("click", () => modal.close());
  modal.querySelector("[data-ok]").addEventListener("click", async (e) => {
    const reason = input.value.trim();
    if (!reason) {
      input.focus();
      return toast("A reason is required to remove a campaign", "error");
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const data = await api(`/campaigns/${c._id}/remove`, { method: "PATCH", body: { reason } });
      toast(data.message);
      loadAlerts();
      modal.close();
      currentTab = "removed";
      load();
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
    }
  });
}

async function restoreCampaign(c) {
  const ok = await confirmDialog({
    title: "Restore campaign?",
    text: `"${c.title}" will go back to "${STATUS_LABEL[c.statusBeforeRemoval] || "Approved"}".`,
    okText: "Restore",
  });
  if (!ok) return;
  try {
    const data = await api(`/campaigns/${c._id}/restore`, { method: "PATCH" });
    toast(data.message);
    loadAlerts();
    currentTab = c.statusBeforeRemoval || "all";
    load();
  } catch (err) {
    toast(err.message, "error");
  }
}

async function purgeCampaign(c) {
  const ok = await confirmDialog({
    title: "Delete permanently?",
    text: `"${c.title}" and ALL its volunteer applications will be deleted forever. This cannot be undone.`,
    okText: "Delete forever",
    danger: true,
  });
  if (!ok) return;
  try {
    const data = await api(`/campaigns/${c._id}/permanent`, { method: "DELETE" });
    toast(data.message);
    loadAlerts();
    load();
  } catch (err) {
    toast(err.message, "error");
  }
}

// ---------- Completion report: read only (Req 7, 2.7, 4.5) ----------
async function openReport(c) {
  const modal = openModal(`<h3>Completion report</h3><p>${esc(c.title)}</p><div class="ai-loading"><p>Loading the report...</p></div>`, { wide: true });
  const inner = modal.querySelector(".modal");
  let data;
  try {
    data = await api(`/campaigns/${c._id}/completion/admin`);
  } catch (err) {
    inner.querySelector(".ai-loading").outerHTML = `<div class="camp-note warn">${esc(err.message)}</div>`;
    return;
  }
  const camp = data.campaign;
  const r = camp.completionReport;
  const m = camp.manager || {};

  // If the numbers changed after the report was sent (e.g. an expense was edited), warn the Admin
  const a = r.stats || {}, b = data.liveStats || {};
  const changed = ["tasksVerified", "tasksTotal", "spent", "volunteersJoined"].filter((k) => a[k] !== b[k]);

  inner.innerHTML = `<button class="modal-x" aria-label="Close">${ICONS.x}</button>
    <h3>Completion report</h3>
    <p>${esc(camp.title)} · by ${esc(m.name || "the manager")}${m.organization ? " · " + esc(m.organization) : ""}</p>
    <div class="camp-note info" style="margin-bottom:10px">Managers complete their campaigns themselves. This report is for you to read; no approval is needed.</div>
    ${changed.length ? `<div class="camp-note warn" style="margin-bottom:10px">Some numbers changed after the report was sent (${changed.join(", ")}). Current: ${b.tasksVerified}/${b.tasksTotal} tasks verified, ${formatMoney(b.spent)} spent.</div>` : ""}
    ${completionReportHTML(camp)}
    <small class="detail-label" style="margin-top:16px">Task proof (${data.tasks.length})</small>
    <div class="rep-tasks">
      ${data.tasks.length ? data.tasks.map((t) => `
        <details class="rep-task">
          <summary><span>${esc(t.title)} <small>· ${esc(t.assignedTo || "—")}</small></span>
            <span>${t.rating ? stars(t.rating, "sm") : ""} <span class="badge t-${t.status}">${TASK_LABEL[t.status] || t.status}</span></span></summary>
          ${t.proof ? proofHTML(t.proof) : `<p class="muted" style="margin-top:8px;font-size:13px">No proof submitted.</p>`}
        </details>`).join("") : `<p class="muted" style="font-size:13px">This campaign had no tasks.</p>`}
    </div>
`;

  if (camp.status === "completed") {
    inner.insertAdjacentHTML("beforeend", `<small class="detail-label" style="margin-top:16px">Certificates issued</small><div id="certBox"><p class="muted" style="font-size:13px">Loading...</p></div>`);
    const box = inner.querySelector("#certBox");
    const fill = async () => {
      box.innerHTML =
        (await certificateListHTML(camp._id)) +
        `<button class="btn btn-light btn-sm" id="issueBtn" style="margin-top:10px" title="Gives certificates to volunteers who earned one but do not have it yet">${NAV_ICONS.award}Issue missing certificates</button>`;
      box.querySelector("#issueBtn").addEventListener("click", async (e) => {
        e.currentTarget.disabled = true;
        try {
          const res = await api(`/certificates/campaign/${camp._id}/issue`, { method: "POST" });
          toast(res.message);
          fill();
        } catch (err) {
          toast(err.message, "error");
          e.currentTarget.disabled = false;
        }
      });
    };
    await fill();
    bindCertificateDownloads(box);
  }
}

async function approve(c) {
  const ok = await confirmDialog({
    title: "Approve campaign?",
    text: `"${c.title}" with a budget of ${formatMoney(c.budget)} will be approved. The manager can then make it active.`,
    okText: "Approve",
  });
  if (!ok) return;
  decide(c, "approved");
}

function reject(c) {
  const modal = openModal(`
    <h3>Reject campaign</h3>
    <p>The manager will see this reason and can edit and resubmit the campaign.</p>
    <label for="rReason">Reason for rejection</label>
    <textarea id="rReason" placeholder="e.g. The budget is too high for the number of beneficiaries"></textarea>
    <div class="modal-actions">
      <button class="btn btn-light" data-c>Cancel</button>
      <button class="btn btn-danger" data-ok>Reject</button>
    </div>`);
  const input = modal.querySelector("#rReason");
  input.focus();
  modal.querySelector("[data-c]").addEventListener("click", () => modal.close());
  modal.querySelector("[data-ok]").addEventListener("click", () => {
    const reason = input.value.trim();
    if (!reason) {
      input.focus();
      return toast("A reason is required when rejecting", "error");
    }
    modal.close();
    decide(c, "rejected", reason);
  });
}

async function decide(c, decision, reason = "") {
  try {
    const data = await api(`/campaigns/${c._id}/review`, { method: "PATCH", body: { decision, reason } });
    toast(data.message);
    loadAlerts();
    await load();
  } catch (err) {
    toast(err.message, "error");
  }
}

load();
