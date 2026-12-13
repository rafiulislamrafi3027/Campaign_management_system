// Landing page (Req 23): public campaigns, campaign details with tasks, and donations (Req 25).
// No login needed. Only campaigns of managers with a running package are shown (Req 26).
// ---------------------------------------------------------
// CONTACT DETAILS - change them here and the whole footer updates.
// Leave a value as "" to hide that line.
// ---------------------------------------------------------
const SITE_CONTACT = {
  email: "campaignhub027@gmail.com",
  phone: "01770490853",
  address: "Sonargaon Janapath Road, Sector 7, Uttara, Dhaka",
};

const grid = document.getElementById("campGrid");
const catFilter = document.getElementById("catFilter");
let campaigns = [];

// Logged in? Show a dashboard button instead of Log in / Sign up
const who = getUser();
if (getToken() && who) {
  document.getElementById("navAuth").innerHTML = `<a class="btn btn-primary btn-sm" href="${dashboardFor(who.role)}">Go to dashboard</a>`;
}

async function loadStats() {
  try {
    const s = await api("/public/stats");
    document.getElementById("stLive").textContent = s.liveCampaigns;
    document.getElementById("stVol").textContent = s.volunteers;
    document.getElementById("stHelped").textContent = Number(s.peopleHelped).toLocaleString("en-IN");
    // Until the first donation arrives, show finished campaigns instead of "৳0"
    if (s.raised > 0) {
      document.getElementById("stRaised").textContent = Number(s.raised).toLocaleString("en-IN"); // the ৳ sign is the icon
      document.getElementById("stRaisedLabel").textContent = "Raised online";
    } else {
      document.getElementById("stRaised").textContent = s.completedCampaigns;
      document.getElementById("stRaisedLabel").textContent = "Campaigns completed";
      document.getElementById("stRaisedIco").innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
    }
    document.getElementById("priceTag").innerHTML = `${formatMoney(s.package.price)}<span> / ${s.package.days} days</span>`;
    document.querySelectorAll(".step-price").forEach((el) => (el.textContent = formatMoney(s.package.price)));
  } catch (e) {
    /* stats are optional */
  }
}

// ---------- Footer contact ----------
function renderContact() {
  const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const rows = [
    SITE_CONTACT.email && `<li>${P('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>')}<a href="mailto:${esc(SITE_CONTACT.email)}">${esc(SITE_CONTACT.email)}</a></li>`,
    SITE_CONTACT.phone && `<li>${P('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>')}<a href="tel:${esc(SITE_CONTACT.phone.replace(/[^\d+]/g, ""))}">${esc(SITE_CONTACT.phone)}</a></li>`,
    SITE_CONTACT.address && `<li>${P('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>')}<span>${esc(SITE_CONTACT.address)}</span></li>`,
  ].filter(Boolean);
  document.getElementById("contactList").innerHTML = rows.join("");
}

// ---------- Completed campaigns (what has already been done) ----------
const DONE_FIRST = 3; // how many are shown before "See all"
async function loadCompleted() {
  try {
    const data = await api("/public/completed");
    if (!data.campaigns.length) return; // section stays hidden
    // First 3 are shown; "See all" opens the rest (Req 33)
    document.getElementById("doneGrid").innerHTML = data.campaigns
      .map(
        (c, i) => `
      <article class="camp-card done-card${i >= DONE_FIRST ? " hidden more-done" : ""}" data-cat="${esc(c.category)}">
        <div class="camp-top">
          <span class="cat-tag">${esc(c.category)}</span>
          <span class="badge completed">Completed</span>
        </div>
        <h3>${esc(c.title)}</h3>
        ${c.organization ? `<div class="camp-by">${esc(c.organization)}</div>` : ""}
        <div class="camp-meta">
          <span>${META_ICONS.pin}${esc(c.location)}</span>
          <span>${META_ICONS.cal}${formatDate(c.completedAt || c.endDate)}</span>
        </div>
        <div class="done-stats">
          <div><b>${Number(c.peopleHelped).toLocaleString("en-IN")}</b><small>people helped</small></div>
          <div><b>${c.volunteers}</b><small>volunteers</small></div>
          <div><b>${c.tasksDone}</b><small>tasks done</small></div>
        </div>
        ${c.summary ? `<p class="camp-desc">${esc(c.summary)}</p>` : ""}
        ${c.raised ? `<p class="done-raised">${formatMoney(c.raised)} raised online</p>` : ""}
      </article>`
      )
      .join("");
    const moreBtn = document.getElementById("doneMore");
    if (data.campaigns.length > DONE_FIRST) {
      moreBtn.classList.remove("hidden");
      moreBtn.textContent = `See all completed campaigns (${data.campaigns.length})`;
      let open = false;
      moreBtn.onclick = () => {
        open = !open;
        document.querySelectorAll(".more-done").forEach((card) => card.classList.toggle("hidden", !open));
        moreBtn.textContent = open ? "Show less" : `See all completed campaigns (${data.campaigns.length})`;
        if (!open) document.getElementById("done").scrollIntoView({ behavior: "smooth" });
      };
    }
    document.getElementById("done").classList.remove("hidden");
  } catch (e) {
    /* optional section */
  }
}

async function loadCampaigns() {
  try {
    const data = await api("/public/campaigns");
    campaigns = data.campaigns;
    render();
    openFromHash();
  } catch (err) {
    grid.innerHTML = `<div class="empty-box">${ICONS.alert}<h3>Could not load campaigns</h3><p>${esc(err.message)}</p></div>`;
  }
}

function render() {
  const cat = catFilter.value;
  const list = campaigns.filter((c) => (!cat || c.category === cat) && searchMatch(c.title, c.location, c.organization, c.requiredSkills, c.category));
  if (!list.length) {
    grid.innerHTML = searchText() || cat
      ? searchEmptyHTML()
      : `<div class="empty-box">${ICONS.inbox}<h3>No live campaigns right now</h3><p>New campaigns appear here after the Admin approves them. Please check again soon.</p></div>`;
    return;
  }
  grid.innerHTML = list
    .map(
      (c) => `
      <article class="camp-card">
        <div class="camp-top">
          <span class="cat-tag">${esc(c.category)}</span>
          ${c.fundraisingGoal ? `<span class="badge active">Raising funds</span>` : ""}
        </div>
        <h3>${esc(c.title)}</h3>
        <p class="camp-by">by ${esc(c.organization)}</p>
        <p class="camp-desc">${esc(c.description)}</p>
        <div class="camp-meta">
          <span>${META_ICONS.pin}${esc(c.location)}</span>
          <span>${META_ICONS.cal}${formatDate(c.startDate)} – ${formatDate(c.endDate)}</span>
          <span>${META_ICONS.people}${c.volunteersNeeded || 0} volunteers needed</span>
          <span>${NAV_ICONS.tasks}${c.taskCount} task${c.taskCount === 1 ? "" : "s"}</span>
        </div>
        ${fundBarHTML(c.raised, c.fundraisingGoal, c.donors)}
        <div class="camp-actions">
          <button class="btn btn-light btn-sm" data-open="${c._id}">${META_ICONS.eye}Details</button>
          ${c.fundraisingGoal ? `<button class="btn btn-primary btn-sm" data-donate="${c._id}">${META_ICONS.heart}Donate</button>` : `<a class="btn btn-primary btn-sm" href="/register.html?as=volunteer">${META_ICONS.people}Volunteer</a>`}
        </div>
      </article>`
    )
    .join("");
}

onSearch(render);
catFilter.addEventListener("change", render);

grid.addEventListener("click", (e) => {
  const o = e.target.closest("[data-open]");
  if (o) return openCampaign(o.dataset.open);
  const d = e.target.closest("[data-donate]");
  if (d) return openCampaign(d.dataset.donate, true);
});

// /#campaign-<id> opens that campaign (used after a donation)
function openFromHash() {
  const m = location.hash.match(/^#campaign-([a-f0-9]{24})$/);
  if (m) openCampaign(m[1]);
}
window.addEventListener("hashchange", openFromHash);

const TASK_STATE = { open: "Needs a volunteer", taken: "Volunteer assigned", done: "Done" };

async function openCampaign(id, donateFirst = false) {
  const modal = openModal(`<div class="ai-loading"><p>Loading campaign...</p></div>`, { wide: true });
  let c;
  try {
    c = (await api(`/public/campaigns/${id}`)).campaign;
  } catch (err) {
    modal.querySelector(".modal").innerHTML = `<button class="modal-x" aria-label="Close">${ICONS.x}</button><div class="camp-note warn">${esc(err.message)}</div>`;
    return;
  }
  const inner = modal.querySelector(".modal");
  inner.innerHTML = `
    <button class="modal-x" aria-label="Close">${ICONS.x}</button>
    <div class="detail-head"><span class="cat-tag">${esc(c.category)}</span></div>
    <h3 class="detail-title">${esc(c.title)}</h3>
    <p class="detail-by">by ${esc(c.organization)}</p>
    <p class="detail-desc">${esc(c.description)}</p>
    <div class="detail-grid">
      <div><small>Location</small><strong>${esc(c.location)}</strong></div>
      <div><small>Dates</small><strong>${formatDate(c.startDate)} – ${formatDate(c.endDate)}</strong></div>
      <div><small>People to help</small><strong>${c.beneficiaries || 0}</strong></div>
      <div><small>Volunteers</small><strong>${c.volunteersJoined} joined of ${c.volunteersNeeded || 0}</strong></div>
    </div>
    ${(c.requiredSkills || []).length ? `<small class="detail-label">Skills needed</small>${skillChips(c.requiredSkills)}` : ""}

    <small class="detail-label" style="margin-top:16px">What volunteers will do</small>
    ${c.tasks.length
      ? `<ul class="plan-list">${c.tasks.map((t) => `<li><div><strong>${esc(t.title)}</strong>${t.requiredSkill ? ` <span class="chip">${esc(t.requiredSkill)}</span>` : ""}<small>${esc(t.description || "")}</small></div><span class="task-state ${t.status}">${TASK_STATE[t.status]}</span></li>`).join("")}</ul>`
      : `<p class="muted" style="font-size:13px">No tasks listed.</p>`}

    <div class="join-box">
      <div><strong>Want to help with these tasks?</strong><small>Sign up as a volunteer. After the Admin verifies you, apply to this campaign.</small></div>
      <a class="btn btn-light btn-sm" href="${getToken() && who && who.role === "volunteer" ? "/volunteer/campaigns.html" : "/register.html?as=volunteer"}">${META_ICONS.people}Volunteer</a>
    </div>

    ${c.fundraisingGoal ? donateHTML(c) : ""}`;

  if (c.fundraisingGoal) bindDonate(inner, c);
  if (donateFirst && c.fundraisingGoal) inner.querySelector("#donateBox").scrollIntoView({ behavior: "smooth", block: "start" });
}

function donateHTML(c) {
  return `
    <div class="donate-box" id="donateBox">
      <h4>${META_ICONS.heart}Support this campaign</h4>
      ${fundBarHTML(c.raised, c.fundraisingGoal, c.donors)}
      ${c.recentDonors.length ? `<p class="recent">Recent: ${c.recentDonors.map((d) => `<b>${esc(d.name)}</b> ${formatMoney(d.amount)}`).join(" · ")}</p>` : ""}
      <form id="donForm">
        <div class="amount-picks">${[100, 500, 1000, 2000].map((a) => `<button type="button" class="amount" data-a="${a}">${formatMoney(a)}</button>`).join("")}</div>
        <div class="form-grid">
          <div class="field"><label for="d_amount">Amount (৳) *</label><input type="number" id="d_amount" min="10" max="500000" required placeholder="e.g. 500" /></div>
          <div class="field"><label for="d_name">Your name</label><input id="d_name" maxlength="80" placeholder="Name shown with your donation" /></div>
          <div class="field"><label for="d_email">Email (optional)</label><input type="email" id="d_email" maxlength="120" placeholder="you@example.com" /></div>
          <div class="field"><label for="d_msg">Message (optional)</label><input id="d_msg" maxlength="300" placeholder="A few words of support" /></div>
        </div>
        <label class="remember" style="margin-top:10px"><input type="checkbox" id="d_anon" /> Donate anonymously</label>
        <div id="donMsg" class="msg"></div>
        <button type="submit" class="btn btn-primary btn-block" id="donBtn">${META_ICONS.heart}Continue to payment</button>
        <p class="hint" style="text-align:center">You will choose bKash, Nagad or card on the next page.</p>
      </form>
    </div>`;
}

function bindDonate(box, c) {
  const amount = box.querySelector("#d_amount");
  box.querySelectorAll("[data-a]").forEach((b) =>
    b.addEventListener("click", () => {
      amount.value = b.dataset.a;
      box.querySelectorAll("[data-a]").forEach((x) => x.classList.toggle("on", x === b));
    })
  );
  const anon = box.querySelector("#d_anon");
  const name = box.querySelector("#d_name");
  anon.addEventListener("change", () => (name.disabled = anon.checked));

  box.querySelector("#donForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = box.querySelector("#donBtn");
    const msg = box.querySelector("#donMsg");
    btn.disabled = true;
    showMessage(msg, "");
    try {
      const data = await api("/payments/donate", {
        method: "POST",
        body: {
          campaign: c._id,
          amount: amount.value,
          donorName: name.value.trim(),
          donorEmail: box.querySelector("#d_email").value.trim(),
          message: box.querySelector("#d_msg").value.trim(),
          anonymous: anon.checked,
        },
      });
      window.location.href = data.url;
    } catch (err) {
      showMessage(msg, err.message);
      btn.disabled = false;
    }
  });
}

loadStats();
loadCampaigns();
loadCompleted();
renderContact();
