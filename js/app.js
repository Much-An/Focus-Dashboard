(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);

  /* ---------- Local Storage helpers ---------- */
  const read = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* storage blocked or full: keep working in memory */ }
  };

  function makeButton(label, className, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  /* ---------- Theme (light / dark) ---------- */
  const root = document.documentElement;

  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    $("#theme-toggle").setAttribute("aria-checked", String(theme === "dark"));
  }

  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(read("theme", systemDark ? "dark" : "light"));

  $("#theme-toggle").addEventListener("click", () => {
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    write("theme", next);
  });

  /* ---------- User name (first-visit popup) ---------- */
  let userName = read("userName", "");
  const drawName = () => { $("#name-label").textContent = userName || "Name"; };
  const modal = $("#name-modal");
  const nameInput = $("#name-input");

  function openNameModal() {
    nameInput.value = userName;
    $("#name-cancel").hidden = !userName; // can only cancel when a name already exists
    modal.hidden = false;
    nameInput.focus();
  }

  function closeNameModal() { modal.hidden = true; }

  $("#name-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const value = nameInput.value.trim();
    if (!value) return;
    userName = value;
    write("userName", userName);
    closeNameModal();
    drawName();
    updateClock();
  });
  $("#name-cancel").addEventListener("click", closeNameModal);
  $("#change-name").addEventListener("click", openNameModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden && userName) closeNameModal();
  });

  /* ---------- Greeting, time and date ---------- */
  function greetingFor(hour) {
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 17) return "Good afternoon";
    if (hour >= 17 && hour < 22) return "Good evening";
    return "Good night";
  }

  function updateClock() {
    const now = new Date();
    $("#date").textContent = now.toLocaleDateString(undefined, {
      weekday: "long", month: "long", day: "numeric", year: "numeric"
    });
    $("#clock").textContent = now.toLocaleTimeString(undefined, {
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
    const greeting = greetingFor(now.getHours());
    $("#greeting").textContent = userName ? `${greeting}, ${userName}` : greeting;
  }

  /* ---------- Pomodoro timer ---------- */
  const MODES = {
    focus: { label: "Focus", minutes: 25, ready: "Ready to focus" },
    short: { label: "Short break", minutes: 5, ready: "Ready for a short break" },
    long:  { label: "Long break", minutes: 15, ready: "Ready for a long break" }
  };
  const SESSIONS_BEFORE_LONG_BREAK = 4;
  const RING_LENGTH = 2 * Math.PI * 54;

  let mode = "focus";
  let remaining = MODES.focus.minutes * 60000;
  let endAt = 0;
  let tick = null;

  // Completed focus sessions are counted per day
  const today = new Date().toDateString();
  const saved = read("pomodoro", {});
  let sessions = saved.date === today ? saved.count : 0;

  const duration = () => MODES[mode].minutes * 60000;

  function drawTimer() {
    const secs = Math.ceil(remaining / 1000);
    const text = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
    $("#time-left").textContent = text;
    $("#ring-bar").style.strokeDashoffset = RING_LENGTH * (1 - remaining / duration());
    document.title = tick ? `${text} · ${MODES[mode].label}` : "Focus Dashboard";
    drawSessions(1 - remaining / duration());
  }

  // Cycle tracker: 4 bars = 4 focus sessions before a long break.
  // The current bar fills live while a focus session runs.
  function drawSessions(progress) {
    const done = mode === "long" ? SESSIONS_BEFORE_LONG_BREAK : sessions % SESSIONS_BEFORE_LONG_BREAK;
    document.querySelectorAll(".pip").forEach((pip, i) => {
      pip.classList.toggle("done", i < done);
      pip.style.setProperty("--fill", mode === "focus" && i === done ? `${Math.round(progress * 100)}%` : "0%");
    });

    let next;
    if (mode === "focus") next = done === SESSIONS_BEFORE_LONG_BREAK - 1 ? "Long break" : "Short break";
    else next = "Focus";
    $("#pips").setAttribute("aria-label",
      `${done} of ${SESSIONS_BEFORE_LONG_BREAK} focus sessions done in this cycle`);
    $("#up-next").textContent = `Up next: ${next}`;
  }

  function setStatus(text) { $("#timer-status").textContent = text; }

  function setMode(next, status) {
    clearInterval(tick);
    tick = null;
    mode = next;
    remaining = duration();
    $("#timer-panel").dataset.mode = mode;
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    setStatus(status || MODES[mode].ready);
    drawTimer();
  }

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    } catch { /* audio not available */ }
  }

  function finishTimer() {
    beep();
    if (mode === "focus") {
      sessions += 1;
      write("pomodoro", { date: today, count: sessions });
      const longBreak = sessions % SESSIONS_BEFORE_LONG_BREAK === 0;
      setMode(longBreak ? "long" : "short",
        longBreak ? "Great work! Take a long break." : "Focus done. Take a short break.");
    } else {
      setMode("focus", "Break over. Ready to focus?");
    }
  }

  function startTimer() {
    if (tick) return;
    endAt = Date.now() + remaining;
    tick = setInterval(() => {
      remaining = Math.max(0, endAt - Date.now());
      if (remaining === 0) {
        clearInterval(tick);
        tick = null;
        finishTimer();
        return;
      }
      drawTimer();
    }, 250);
    setStatus(mode === "focus" ? "Focusing…" : "On a break…");
    drawTimer();
  }

  function stopTimer() {
    if (!tick) return;
    clearInterval(tick);
    tick = null;
    setStatus("Paused");
    drawTimer();
  }

  $("#start").addEventListener("click", startTimer);
  $("#stop").addEventListener("click", stopTimer);
  $("#reset").addEventListener("click", () => setMode(mode));
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  /* ---------- To-do list ---------- */
  let tasks = read("tasks", []);
  let editingId = null;

  const SORTS = [
    { key: "oldest", label: "Oldest first", fn: (a, b) => a.id - b.id },
    { key: "newest", label: "Newest first", fn: (a, b) => b.id - a.id },
    { key: "az", label: "A–Z", fn: (a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: "base" }) },
    { key: "za", label: "Z–A", fn: (a, b) => b.text.localeCompare(a.text, undefined, { sensitivity: "base" }) },
    { key: "pending", label: "Pending first", fn: (a, b) => Number(a.done) - Number(b.done) || a.id - b.id }
  ];
  let sortIndex = Math.max(0, SORTS.findIndex((s) => s.key === read("taskSort", "oldest")));

  const normalize = (text) => text.trim().replace(/\s+/g, " ").toLowerCase();
  const isDuplicate = (text, ignoreId) =>
    tasks.some((t) => t.id !== ignoreId && normalize(t.text) === normalize(text));
  // Task ids are creation timestamps, so they also tell us how old a task is
  function timeAgo(created) {
    const mins = Math.floor((Date.now() - created) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
    const months = Math.floor(days / 30);
    return `${months} ${months === 1 ? "month" : "months"} ago`;
  }

  function refreshTaskAges() {
    document.querySelectorAll(".task-age").forEach((el) => {
      el.textContent = `Added ${timeAgo(Number(el.dataset.created))}`;
    });
  }

  const showTaskError = (msg) => { $("#task-error").textContent = msg; };

  function renderTasks() {
    const list = $("#task-list");
    list.textContent = "";

    const open = tasks.filter((t) => !t.done).length;
    $("#task-count").textContent = tasks.length ? `${open} open` : "";
    $("#sort-btn").textContent = `Sort: ${SORTS[sortIndex].label}`;
    $("#sort-btn").disabled = tasks.length < 2;

    if (!tasks.length) {
      const p = document.createElement("li");
      p.className = "empty";
      p.textContent = "No tasks yet. Add your first one above.";
      list.appendChild(p);
      return;
    }

    [...tasks].sort(SORTS[sortIndex].fn).forEach((task) => {
      const li = document.createElement("li");
      li.className = "task" + (task.done ? " done" : "");

      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = task.done;
      check.setAttribute("aria-label", "Mark done");
      check.addEventListener("change", () => {
        task.done = check.checked;
        write("tasks", tasks);
        renderTasks();
      });
      li.appendChild(check);

      if (editingId === task.id) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "edit-input";
        input.value = task.text;
        input.maxLength = 120;
        input.setAttribute("aria-label", "Edit task");

        const finish = (commit) => {
          if (commit) {
            const value = input.value.trim();
            if (!value) return;
            if (isDuplicate(value, task.id)) {
              showTaskError("That task already exists.");
              return;
            }
            task.text = value;
            write("tasks", tasks);
          }
          editingId = null;
          showTaskError("");
          renderTasks();
        };
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") finish(true);
          if (e.key === "Escape") finish(false);
        });
        li.appendChild(input);
        li.appendChild(makeButton("Save", "icon-btn", () => finish(true)));
        li.appendChild(makeButton("Cancel", "icon-btn", () => finish(false)));
        list.appendChild(li);
        input.focus();
        input.select();
        return;
      }

      const body = document.createElement("div");
      body.className = "task-body";

      const span = document.createElement("span");
      span.className = "task-text";
      span.textContent = task.text;

      const age = document.createElement("small");
      age.className = "task-age";
      age.dataset.created = task.id;
      age.title = `Created ${new Date(task.id).toLocaleString()}`;
      age.textContent = `Added ${timeAgo(task.id)}`;

      body.append(span, age);
      li.appendChild(body);
      li.appendChild(makeButton("Edit", "icon-btn", () => {
        editingId = task.id;
        showTaskError("");
        renderTasks();
      }));
      li.appendChild(makeButton("Delete", "icon-btn delete", () => {
        tasks = tasks.filter((t) => t.id !== task.id);
        write("tasks", tasks);
        renderTasks();
      }));
      list.appendChild(li);
    });
  }

  $("#task-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#task-input");
    const text = input.value.trim();
    if (!text) return;
    if (isDuplicate(text)) {
      showTaskError("That task already exists.");
      return;
    }
    showTaskError("");
    tasks.push({ id: Date.now(), text, done: false });
    write("tasks", tasks);
    input.value = "";
    renderTasks();
  });
  $("#task-input").addEventListener("input", () => showTaskError(""));

  $("#sort-btn").addEventListener("click", () => {
    sortIndex = (sortIndex + 1) % SORTS.length;
    write("taskSort", SORTS[sortIndex].key);
    renderTasks();
  });

  /* ---------- Quick links ---------- */
  let links = read("links", []);

  function normalizeUrl(raw) {
    const value = raw.trim();
    const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      const url = new URL(withProtocol);
      return url.hostname.includes(".") ? url.href : null;
    } catch {
      return null;
    }
  }

  function renderLinks() {
    const box = $("#link-list");
    box.textContent = "";

    if (!links.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.style.margin = "0";
      p.textContent = "Add the sites you open every day.";
      box.appendChild(p);
      return;
    }

    links.forEach((link) => {
      const chip = document.createElement("div");
      chip.className = "link-chip";

      const a = document.createElement("a");
      a.href = link.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = link.name;
      chip.appendChild(a);

      const remove = makeButton("×", "", () => {
        links = links.filter((l) => l.id !== link.id);
        write("links", links);
        renderLinks();
      });
      remove.setAttribute("aria-label", `Remove ${link.name}`);
      chip.appendChild(remove);

      box.appendChild(chip);
    });
  }

  $("#link-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#link-name").value.trim();
    const url = normalizeUrl($("#link-url").value);
    const error = $("#link-error");

    if (!url) {
      error.textContent = "Enter a valid address, like example.com.";
      return;
    }
    error.textContent = "";
    links.push({ id: Date.now(), name, url });
    write("links", links);
    e.target.reset();
    renderLinks();
  });

  /* ---------- Init ---------- */
  drawName();
  updateClock();
  setInterval(updateClock, 1000);
  setInterval(refreshTaskAges, 30000);
  setMode("focus");
  renderTasks();
  renderLinks();
  if (!userName) openNameModal();
})();
