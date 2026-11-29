/* Budget-To-Do feature pack: spending alerts, category limits, limit history,
   income sources, savings goals, recurring expenses, and advanced task tools. */
(function () {
  const $ = (id) => document.getElementById(id);
  const read = (key, fallback) => {
    try { const value = JSON.parse(localStorage.getItem(key)); return value == null ? fallback : value; }
    catch (_) { return fallback; }
  };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.error(e); } };
  const money = (n) => formatPeso(Number(n) || 0);
  const escapeText = (s) => String(s == null ? "" : s);

  let customCategories = read("budgetCategories", []);
  let categoryLimits = read("categorySpendingLimits", []);
  let limitHistory = read("spendingLimitHistory", []);
  let savingsGoals = read("savingsGoals", []);
  let recurringExpenses = read("recurringExpenses", []);
  let editingTask = null;

  const defaultCategories = ["Food", "Transportation", "School", "Bills", "Shopping", "Health", "Entertainment", "Other"];
  function allCategories() { return [...new Set([...defaultCategories, ...customCategories])]; }
  function recordLimitHistory() {
    limitHistory.unshift({ savedAt: new Date().toISOString(), limits: { ...spendingLimits }, categoryLimits: categoryLimits.map((x) => ({ ...x })) });
    limitHistory = limitHistory.slice(0, 36); write("spendingLimitHistory", limitHistory); drawLimitHistory();
  }
  function refreshCategorySelects() {
    ["category", "limitCategorySelect", "recurringCategory"].forEach((id) => {
      const el = $(id); if (!el) return;
      const old = el.value; el.textContent = "";
      allCategories().forEach((name) => { const o = document.createElement("option"); o.value = name; o.textContent = name; el.appendChild(o); });
      if (allCategories().includes(old)) el.value = old;
    });
  }
  refreshCategorySelects();

  // Income source metadata is kept on each entry without changing the existing balance logic.
  const oldDrawBudget = drawBudget;
  drawBudget = function () {
    oldDrawBudget();
    drawCategoryLimits(); drawSpendingAlerts(); drawLimitHistory(); drawSavings(); drawRecurring();
    const list = $("budgetList");
    if (list) Array.from(list.children).forEach((li) => {
      const text = li.querySelector(".grow small");
      if (!text) return;
      const entry = budgetEntries.find((e) => e.desc && text.textContent.includes(e.desc));
      if (entry && entry.type === "income" && entry.incomeSource) text.textContent += " · Source: " + entry.incomeSource;
    });
  };

  // Category spending limits
  function categorySpent(category, period) {
    return budgetEntries.filter((e) => e.type === "expense" && (e.category || "Other") === category && inPeriod(e, period))
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  }
  function drawCategoryLimits() {
    const box = $("categoryLimitOverview"); if (!box) return; box.textContent = "";
    if (!categoryLimits.length) { box.appendChild(createEmptyRow("No category limits yet. Add one above.")); return; }
    categoryLimits.forEach((limit) => {
      const spent = categorySpent(limit.category, limit.period), remain = limit.amount - spent;
      const card = document.createElement("div"); card.className = "limit-item";
      const title = document.createElement("strong"); title.textContent = limit.category + " · " + limit.period;
      const detail = document.createElement("span"); detail.textContent = money(spent) + " of " + money(limit.amount) + (remain >= 0 ? " · " + money(remain) + " left" : " · " + money(-remain) + " over");
      const track = document.createElement("div"); track.className = "limit-progress-track";
      const bar = document.createElement("div"); bar.className = "limit-progress" + (remain < 0 ? " danger" : spent / limit.amount >= .8 ? " warning" : ""); bar.style.width = Math.min(100, spent / limit.amount * 100) + "%"; track.appendChild(bar);
      const remove = document.createElement("button"); remove.className = "link"; remove.type = "button"; remove.textContent = "Remove limit";
      remove.addEventListener("click", () => { categoryLimits = categoryLimits.filter((x) => x !== limit); write("categorySpendingLimits", categoryLimits); recordLimitHistory(); drawCategoryLimits(); drawSpendingAlerts(); });
      card.append(title, detail, track, remove); box.appendChild(card);
    });
  }
  $("categoryLimitForm").addEventListener("submit", (e) => {
    e.preventDefault(); const category = $("limitCategorySelect").value, amount = Number($("categoryLimitAmount").value), period = $("categoryLimitPeriod").value;
    if (!category || !Number.isFinite(amount) || amount <= 0) { $("categoryLimitMsg").textContent = "Enter a valid category limit."; return; }
    const existing = categoryLimits.find((x) => x.category === category && x.period === period);
    if (existing) existing.amount = amount; else categoryLimits.push({ category, amount, period });
    write("categorySpendingLimits", categoryLimits); recordLimitHistory(); $("categoryLimitAmount").value = ""; $("categoryLimitMsg").textContent = "Category limit saved."; drawCategoryLimits(); drawSpendingAlerts();
  });
  $("addCategoryButton").addEventListener("click", () => { $("addCategoryForm").hidden = !$("addCategoryForm").hidden; if (!$("addCategoryForm").hidden) $("newCategoryName").focus(); });
  $("addCategoryForm").addEventListener("submit", (e) => {
    e.preventDefault(); const name = $("newCategoryName").value.trim();
    if (!name) return;
    if (allCategories().some((x) => x.toLowerCase() === name.toLowerCase())) { $("newCategoryName").setCustomValidity("That category already exists."); $("newCategoryName").reportValidity(); return; }
    customCategories.push(name); write("budgetCategories", customCategories); refreshCategorySelects(); $("category").value = name; $("newCategoryName").value = ""; $("addCategoryForm").hidden = true;
  });
  $("newCategoryName").addEventListener("input", () => $("newCategoryName").setCustomValidity(""));

  // Spending alerts: warning-only. Existing entries are not blocked by a limit.
  function drawSpendingAlerts() {
    const box = $("spendingAlerts"); if (!box) return; box.textContent = "";
    const alerts = [];
    ["day", "week", "month", "year"].forEach((period) => {
      const limit = Number(spendingLimits[period] || 0); if (!limit) return;
      const spent = periodEntries(period).reduce((sum, e) => sum + Number(e.amount || 0), 0), pct = spent / limit * 100;
      if (pct >= 80) alerts.push({ title: ({day:"Daily",week:"Weekly",month:"Monthly",year:"Yearly"})[period] + " limit", pct, spent, limit });
    });
    categoryLimits.forEach((x) => {
      const spent = categorySpent(x.category, x.period), pct = spent / x.amount * 100;
      if (pct >= 80) alerts.push({ title: x.category + " " + x.period + " limit", pct, spent, limit: x.amount });
    });
    if (!alerts.length) return;
    alerts.forEach((a) => {
      const p = document.createElement("p"); p.className = "spending-alert" + (a.pct >= 100 ? " danger" : " warning");
      p.textContent = (a.pct >= 100 ? "Limit reached/exceeded: " : "Approaching limit: ") + a.title + " — " + Math.round(a.pct) + "% used (" + money(a.spent) + " / " + money(a.limit) + ")."; box.appendChild(p);
    });
  }
  // Capture and replace strict blocking with advisory behavior.
  const originalLimitSubmit = $("limitForm");
  originalLimitSubmit.addEventListener("submit", () => {
    recordLimitHistory();
  });
  canAddExpense = function () { return ""; };
  function drawLimitHistory() {
    const box = $("limitHistoryList"); if (!box) return; box.textContent = "";
    if (!limitHistory.length) { box.appendChild(createEmptyRow("No saved limit changes yet.")); return; }
    limitHistory.forEach((record) => {
      const p = document.createElement("p"); const d = new Date(record.savedAt);
      p.className = "history-record"; const categoryText = (record.categoryLimits || []).map((x) => x.category + " " + x.period + ": " + money(x.amount)).join(", "); p.textContent = d.toLocaleString("en-PH") + " · " + ["day","week","month","year"].map((k) => k + ": " + (record.limits[k] ? money(record.limits[k]) : "No limit")).join(" | ") + (categoryText ? " · Categories: " + categoryText : ""); box.appendChild(p);
    });
  }

  // Savings goals
  function drawSavings() {
    const box = $("savingsGoals"); if (!box) return; box.textContent = "";
    if (!savingsGoals.length) { box.appendChild(createEmptyRow("No savings goals yet.")); return; }
    savingsGoals.forEach((goal) => {
      const card = document.createElement("div"); card.className = "limit-item";
      const title = document.createElement("strong"); title.textContent = goal.name;
      const detail = document.createElement("span"); detail.textContent = money(goal.saved) + " saved of " + money(goal.target) + " · " + Math.min(100, Math.round(goal.saved / goal.target * 100)) + "%";
      const track = document.createElement("div"); track.className = "limit-progress-track"; const bar = document.createElement("div"); bar.className = "limit-progress"; bar.style.width = Math.min(100, goal.saved / goal.target * 100) + "%"; track.appendChild(bar);
      const row = document.createElement("div"); row.className = "row";
      const add = document.createElement("button"); add.className = "small-action"; add.type = "button"; add.textContent = "Add savings"; add.addEventListener("click", () => { const n = Number(prompt("How much would you like to add?")); if (!Number.isFinite(n) || n <= 0) return; goal.saved += n; write("savingsGoals", savingsGoals); drawSavings(); });
      const remove = document.createElement("button"); remove.className = "link"; remove.type = "button"; remove.textContent = "Delete"; remove.addEventListener("click", () => { if (!confirm("Delete this savings goal?")) return; savingsGoals = savingsGoals.filter((x) => x !== goal); write("savingsGoals", savingsGoals); drawSavings(); });
      row.append(add, remove); card.append(title, detail, track, row); box.appendChild(card);
    });
  }
  $("savingsForm").addEventListener("submit", (e) => {
    e.preventDefault(); const name = $("savingsName").value.trim(), target = Number($("savingsTarget").value), saved = Number($("savingsSaved").value || 0);
    if (!name || target <= 0 || saved < 0 || !Number.isFinite(target + saved)) return;
    savingsGoals.push({ id: Date.now(), name, target, saved }); write("savingsGoals", savingsGoals); e.target.reset(); $("savingsSaved").value = "0"; drawSavings();
  });

  // Recurring expenses are reminders; user confirms payment before it becomes an expense.
  function nextRecurringDate(date, frequency) {
    const d = makeDateFromString(date); if (frequency === "weekly") d.setDate(d.getDate()+7); else if (frequency === "monthly") d.setMonth(d.getMonth()+1); else d.setFullYear(d.getFullYear()+1); return formatDateString(d);
  }
  function drawRecurring() {
    const box = $("recurringList"); if (!box) return; box.textContent = "";
    if (!recurringExpenses.length) { box.appendChild(createEmptyRow("No recurring expenses.")); return; }
    recurringExpenses.forEach((item) => {
      const row = document.createElement("div"); row.className = "limit-item";
      const title = document.createElement("strong"); title.textContent = item.name;
      const detail = document.createElement("span"); detail.textContent = money(item.amount) + " · " + item.frequency + " · Due " + item.nextDate;
      const actions = document.createElement("div"); actions.className = "row";
      const paid = document.createElement("button"); paid.type = "button"; paid.className = "small-action"; paid.textContent = "Mark paid & add expense";
      paid.addEventListener("click", () => {
        const now = new Date(); budgetEntries.unshift({ desc: item.name, amount: item.amount, type: "expense", category: item.category, date: now.toLocaleDateString("en-PH", {month:"short",day:"numeric",year:"numeric"}), dateISO: getTodayString(), recurring: true });
        item.nextDate = nextRecurringDate(item.nextDate, item.frequency); write("budget", budgetEntries); write("recurringExpenses", recurringExpenses); drawBudget();
      });
      const remove = document.createElement("button"); remove.type = "button"; remove.className = "link"; remove.textContent = "Remove"; remove.addEventListener("click", () => { recurringExpenses = recurringExpenses.filter((x) => x !== item); write("recurringExpenses", recurringExpenses); drawRecurring(); });
      actions.append(paid, remove); row.append(title, detail, actions); box.appendChild(row);
    });
  }
  $("recurringForm").addEventListener("submit", (e) => {
    e.preventDefault(); const name = $("recurringName").value.trim(), amount = Number($("recurringAmount").value), nextDate = $("recurringDate").value;
    if (!name || amount <= 0 || !isValidISODate(nextDate)) return;
    recurringExpenses.push({ id: Date.now(), name, amount, frequency: $("recurringFrequency").value, category: $("recurringCategory").value, nextDate }); write("recurringExpenses", recurringExpenses); e.target.reset(); drawRecurring();
  });

  // Income source: persist selection with each income transaction.
  $("budgetForm").addEventListener("submit", (e) => {
    if (e.defaultPrevented) return;
    // Existing handler has already run only in bubble phase; capture handler below handles the actual write.
  });
  $("budgetForm").addEventListener("submit", (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    const description = $("desc").value.trim(), amount = Math.round(Number($("amount").value) * 100) / 100, type = $("type").value, category = $("category").value;
    const msg = $("budgetMsg");
    if (!description || !Number.isFinite(amount) || amount <= 0) { msg.textContent = "Enter a description and an amount greater than 0."; return; }
    const base = editingEntry ? budgetEntries.filter((x) => x !== editingEntry) : budgetEntries;
    if (type === "expense" && amount > totalsFor(base).balance) { msg.textContent = "Not enough balance for this expense."; return; }
    msg.textContent = "";
    if (editingEntry) { Object.assign(editingEntry, { desc: description, amount, type, category, incomeSource: type === "income" ? $("incomeSource").value : "" }); cancelEdit(); }
    else { const now = new Date(); budgetEntries.unshift({ desc: description, amount, type, category, incomeSource: type === "income" ? $("incomeSource").value : "", date: now.toLocaleDateString("en-PH", {month:"short",day:"numeric",year:"numeric"}), dateISO: getTodayString() }); $("budgetForm").reset(); }
    write("budget", budgetEntries); drawBudget();
  }, true);

  // Advanced to-do list, including editing, priority, category and progress.
  todoTasks = todoTasks.map((t) => ({ ...t, priority: ["low","medium","high"].includes(t.priority) ? t.priority : "medium", category: t.category || "School" }));
  function isOverdue(t) { return !t.done && isValidISODate(t.dueDate) && t.dueDate < getTodayString(); }
  function taskNode(task) {
    const li = document.createElement("li"); const info = getDueInfo(task); li.className = (task.done ? "done " : "") + info.style + " priority-" + task.priority;
    const check = document.createElement("input"); check.type = "checkbox"; check.checked = task.done; check.setAttribute("aria-label", "Mark task complete"); check.addEventListener("change", () => { task.done = check.checked; write("tasks", todoTasks); drawTodo(); });
    const content = document.createElement("div"); content.className = "grow"; content.textContent = task.text;
    const meta = document.createElement("small"); meta.textContent = info.text + " · " + task.category + " · " + task.priority.toUpperCase() + " priority"; content.appendChild(meta);
    const edit = document.createElement("button"); edit.type = "button"; edit.className = "small-action"; edit.textContent = "Edit"; edit.addEventListener("click", () => { editingTask = task; $("task").value = task.text; $("dueDate").min = ""; $("dueDate").value = task.dueDate; $("taskPriority").value = task.priority; $("taskCategory").value = task.category; $("todoSubmit").textContent = "Save task"; $("cancelTaskEdit").hidden = false; $("task").focus(); });
    const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "✕"; del.setAttribute("aria-label", "Delete task"); del.addEventListener("click", () => { if (!confirm("Delete this task?")) return; todoTasks = todoTasks.filter((x) => x !== task); write("tasks", todoTasks); drawTodo(); });
    li.append(check, content, edit, del); return li;
  }
  drawTodo = function () {
    const overdueList = $("overdueTaskList"), list = $("todoList"); overdueList.textContent = ""; list.textContent = "";
    overdueList.closest(".card").hidden = currentFilter === "overdue";
    const overdue = todoTasks.filter(isOverdue).sort((a,b) => a.dueDate.localeCompare(b.dueDate));
    const normal = todoTasks.filter((t) => !isOverdue(t));
    overdue.forEach((t) => overdueList.appendChild(taskNode(t)));
    if (!overdue.length) overdueList.appendChild(createEmptyRow("No overdue tasks. Great work!"));
    let shown = todoTasks;
    if (currentFilter === "done") shown = todoTasks.filter((t) => t.done);
    else if (currentFilter === "active") shown = todoTasks.filter((t) => !t.done && !isOverdue(t));
    else if (currentFilter === "overdue") shown = overdue;
    else if (currentFilter === "upcoming") shown = normal.filter((t) => !t.done);
    else shown = normal;
    shown = [...shown].sort((a,b) => ({high:0,medium:1,low:2}[a.priority] - {high:0,medium:1,low:2}[b.priority]) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
    shown.forEach((t) => list.appendChild(taskNode(t)));
    if (!shown.length) list.appendChild(createEmptyRow("No tasks in this view."));
    const done = todoTasks.filter((t) => t.done).length, pending = todoTasks.length - done, total = todoTasks.length;
    $("todoCount").textContent = pending + (pending === 1 ? " task left" : " tasks left");
    const progress = $("taskProgress"); progress.textContent = "";
    const summary = document.createElement("p"); summary.textContent = done + " completed · " + pending + " pending · " + overdue.length + " overdue";
    const track = document.createElement("div"); track.className = "limit-progress-track"; const bar = document.createElement("div"); bar.className = "limit-progress"; bar.style.width = (total ? done / total * 100 : 0) + "%"; track.appendChild(bar); progress.append(summary, track);
    updateReminderBox();
    $("filters").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.f === currentFilter)));
  };
  $("todoForm").addEventListener("submit", (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    const text = $("task").value.trim(), dueDate = $("dueDate").value, msg = $("todoMsg");
    if (!text) { msg.textContent = "Type a task first."; return; }
    if (!dueDate || !isValidISODate(dueDate)) { msg.textContent = "Choose a valid due date."; return; }
    const values = { text, dueDate, priority: $("taskPriority").value, category: $("taskCategory").value };
    if (editingTask) { Object.assign(editingTask, values); editingTask = null; }
    else todoTasks.push({ ...values, done: false });
    sortTasksByDueDate(); write("tasks", todoTasks); $("todoForm").reset(); updateDateLimit(); $("todoSubmit").textContent = "Add task"; $("cancelTaskEdit").hidden = true; msg.textContent = ""; drawTodo();
  }, true);
  $("cancelTaskEdit").addEventListener("click", () => { editingTask = null; $("todoForm").reset(); updateDateLimit(); $("todoSubmit").textContent = "Add task"; $("cancelTaskEdit").hidden = true; $("todoMsg").textContent = ""; });

  // Initial redraw after extending the original application.
  drawBudget(); drawTodo();
})();
