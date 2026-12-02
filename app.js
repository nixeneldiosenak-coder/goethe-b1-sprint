(function () {
  "use strict";

  const STORAGE_KEY = "goethe_b1_sprint_v1";
  const AI_KEY_STORAGE = "goethe_b1_local_ai_key_only";
  const DATA = window.GOETHE_B1_DATA;

  const defaultState = {
    theme: "pink",
    themeVersion: 2,
    completedTasks: {},
    candoLevels: {},
    scores: {
      lesen: null,
      hoeren: null,
      schreiben: null,
      sprechen: null
    },
    tryoutBreakdown: {
      lesen: [0, 0, 0, 0, 0],
      hoeren: [0, 0, 0, 0]
    },
    drafts: {
      aufgabe1: "",
      aufgabe2: "",
      aufgabe3: "",
      sprechen: ""
    },
    aiHistory: []
  };

  let state = loadState();
  let pendingAfterKeyCallback = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return sanitizeState(parsed);
    } catch (_) {
      return structuredClone(defaultState);
    }
  }

  function sanitizeState(obj) {
    const clean = structuredClone(defaultState);
    if (!obj || typeof obj !== "object") return clean;

    if (obj.themeVersion === 2 && (obj.theme === "pink" || obj.theme === "dark")) {
      clean.theme = obj.theme;
    } else {
      clean.theme = "pink";
    }

    if (obj.completedTasks && typeof obj.completedTasks === "object") {
      for (const [k, v] of Object.entries(obj.completedTasks)) {
        if (typeof k === "string" && k.length < 32 && Boolean(v)) {
          clean.completedTasks[k] = true;
        }
      }
    }

    if (obj.candoLevels && typeof obj.candoLevels === "object") {
      for (const item of DATA.candoIndicators) {
        const val = Number(obj.candoLevels[item.id]);
        if (val === 0 || val === 1 || val === 2) {
          clean.candoLevels[item.id] = val;
        }
      }
    }

    if (obj.scores && typeof obj.scores === "object") {
      for (const key of ["lesen", "hoeren", "schreiben", "sprechen"]) {
        const v = obj.scores[key];
        if (typeof v === "number" && Number.isFinite(v)) {
          clean.scores[key] = clamp(Math.round(v), 0, 100);
        }
      }
    }

    if (obj.tryoutBreakdown && typeof obj.tryoutBreakdown === "object") {
      const lMax = [6, 6, 7, 7, 4];
      const hMax = [10, 5, 7, 8];
      if (Array.isArray(obj.tryoutBreakdown.lesen)) {
        clean.tryoutBreakdown.lesen = lMax.map((m, i) =>
          clamp(Math.round(Number(obj.tryoutBreakdown.lesen[i]) || 0), 0, m)
        );
      }
      if (Array.isArray(obj.tryoutBreakdown.hoeren)) {
        clean.tryoutBreakdown.hoeren = hMax.map((m, i) =>
          clamp(Math.round(Number(obj.tryoutBreakdown.hoeren[i]) || 0), 0, m)
        );
      }
    }

    if (obj.drafts && typeof obj.drafts === "object") {
      for (const k of ["aufgabe1", "aufgabe2", "aufgabe3", "sprechen"]) {
        if (typeof obj.drafts[k] === "string") {
          clean.drafts[k] = obj.drafts[k].slice(0, 6000);
        }
      }
    }

    if (Array.isArray(obj.aiHistory)) {
      clean.aiHistory = obj.aiHistory.slice(0, 12).map((h) => ({
        date: String(h.date || "").slice(0, 30),
        title: String(h.title || "").slice(0, 80),
        score: clamp(Math.round(Number(h.score) || 0), 0, 100),
        words: clamp(Math.round(Number(h.words) || 0), 0, 999)
      }));
    }

    return clean;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function getLocalAiKey() {
    try {
      return (localStorage.getItem(AI_KEY_STORAGE) || "").trim();
    } catch (_) {
      return "";
    }
  }

  function setLocalAiKey(val) {
    try {
      if (val) localStorage.setItem(AI_KEY_STORAGE, val.trim());
      else localStorage.removeItem(AI_KEY_STORAGE);
    } catch (_) {}
    updateAiStatusDot();
  }

  function updateAiStatusDot() {
    const dot = document.getElementById("aiStatusDot");
    if (!dot) return;
    dot.classList.toggle("ready", Boolean(getLocalAiKey()));
  }

  function clamp(num, min, max) {
    return Math.min(Math.max(num, min), max);
  }

  function showToast(msg) {
    const el = document.getElementById("toastMsg");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._tid);
    showToast._tid = setTimeout(() => el.classList.remove("show"), 2500);
  }

  // Theme Setup
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const btn = document.getElementById("themeToggleBtn");
    if (btn) btn.textContent = state.theme === "pink" ? "🌙" : "🌸";
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", state.theme === "pink" ? "#fff6f9" : "#231620");
  }

  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    state.theme = state.theme === "pink" ? "dark" : "pink";
    state.themeVersion = 2;
    applyTheme();
    saveState();
  });

  // AI Settings Modal
  const aiModal = document.getElementById("aiSettingsModal");
  const aiKeyInput = document.getElementById("aiApiKeyInput");

  function openAiModal(afterSaveCallback) {
    pendingAfterKeyCallback = afterSaveCallback || null;
    aiKeyInput.value = getLocalAiKey();
    aiModal.classList.add("open");
  }

  function closeAiModal() {
    aiModal.classList.remove("open");
    pendingAfterKeyCallback = null;
  }

  document.getElementById("openAiModalBtn").addEventListener("click", () => openAiModal(null));
  document.getElementById("closeAiModalBtn").addEventListener("click", closeAiModal);
  aiModal.addEventListener("click", (e) => {
    if (e.target === aiModal) closeAiModal();
  });

  document.getElementById("saveAiKeyBtn").addEventListener("click", () => {
    const val = aiKeyInput.value.trim();
    if (!val || val.length < 16) {
      showToast("Tempel kode API Key yang valid dulu ya 🌸");
      return;
    }
    setLocalAiKey(val);
    const cb = pendingAfterKeyCallback;
    closeAiModal();
    showToast("✨ AI Penguji Goethe sudah aktif!");
    if (typeof cb === "function") cb();
  });

  document.getElementById("removeAiKeyBtn").addEventListener("click", () => {
    setLocalAiKey("");
    aiKeyInput.value = "";
    showToast("Kunci AI sudah dihapus dari perangkat ini.");
  });

  // Affirmation Tap-to-Rotate
  let affIndex = 0;
  const affBox = document.getElementById("affirmationBox");
  if (affBox && Array.isArray(DATA.affirmations)) {
    affBox.style.cursor = "pointer";
    affBox.title = "Ketuk untuk pesan semangat lainnya";
    affBox.addEventListener("click", () => {
      affIndex = (affIndex + 1) % DATA.affirmations.length;
      affBox.textContent = DATA.affirmations[affIndex];
    });
  }

  // Navigation
  function switchTab(tabName) {
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "tab-" + tabName);
    });
    document.querySelectorAll(".nav-item").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-tab") === tabName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
  });

  document.querySelectorAll("[data-goto-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-goto-tab")));
  });

  // Date & Countdown Logic
  function getTodayLocalISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function updateCountdown() {
    const todayISO = getTodayLocalISO();
    const todayDate = new Date(todayISO + "T00:00:00");
    const examDate = new Date(DATA.examDateISO + "T00:00:00");
    const diffDays = Math.round((examDate - todayDate) / (1000 * 60 * 60 * 24));

    const badge = document.getElementById("countdownBadge");
    if (diffDays > 0) {
      badge.textContent = `H-${diffDays} • 12 Des`;
      badge.classList.toggle("urgent", diffDays <= 3);
    } else if (diffDays === 0) {
      badge.textContent = "Hari Ini! Viel Erfolg 🌸";
      badge.classList.add("urgent");
    } else {
      badge.textContent = "Selesai 12 Des ✨";
    }
  }

  function getActiveRoadmapDay() {
    const todayISO = getTodayLocalISO();
    const exact = DATA.roadmap.find((d) => d.date === todayISO);
    if (exact) return exact;
    if (todayISO < DATA.roadmap[0].date) return DATA.roadmap[0];
    return DATA.roadmap[DATA.roadmap.length - 1];
  }

  // Render Dashboard KPIs & Progress
  function setKpiCard(valId, statusId, score, defaultLabel, defaultClass) {
    const valEl = document.getElementById(valId);
    const stEl = document.getElementById(statusId);
    if (score === null || score === undefined) {
      valEl.textContent = "—";
      stEl.textContent = defaultLabel;
      stEl.className = "kpi-status " + (defaultClass || "status-warn");
      return;
    }
    valEl.textContent = `${score}/100`;
    if (score >= 75) {
      stEl.textContent = "Nyaman & Aman ✨";
      stEl.className = "kpi-status status-pass";
    } else if (score >= 60) {
      stEl.textContent = "Sudah Lulus (≥60) 🌱";
      stEl.className = "kpi-status status-pass";
    } else {
      stEl.textContent = "Yuk Latih Lagi 🌸";
      stEl.className = "kpi-status status-fail";
    }
  }

  function renderDashboard() {
    setKpiCard("kpiLesenVal", "kpiLesenStatus", state.scores.lesen, "Siap dicoba ✨", "status-warn");
    setKpiCard("kpiHoerenVal", "kpiHoerenStatus", state.scores.hoeren, "Modal Podcast 🎧", "status-pass");
    setKpiCard("kpiSchreibenVal", "kpiSchreibenStatus", state.scores.schreiben, "Siap dilatih ✨", "status-warn");
    setKpiCard("kpiSprechenVal", "kpiSprechenStatus", state.scores.sprechen, "Fokus Utama 🌸", "status-warn");

    let totalTasks = 0;
    let doneTasks = 0;
    DATA.roadmap.forEach((d) => {
      d.tasks.forEach((t) => {
        totalTasks++;
        if (state.completedTasks[t.id]) doneTasks++;
      });
    });
    const pct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;
    document.getElementById("overallProgressLabel").textContent = `${pct}% (${doneTasks}/${totalTasks} selesai)`;
    document.getElementById("overallProgressBar").style.width = `${pct}%`;

    const activeDay = getActiveRoadmapDay();
    document.getElementById("todayFocusTitle").textContent = `🌸 ${activeDay.label}: ${activeDay.title}`;
    document.getElementById("todayFocusGoal").textContent = activeDay.goal;
    document.getElementById("todayKpiBanner").textContent = `🌷 ${activeDay.kpi}`;

    const todayContainer = document.getElementById("todayTasksContainer");
    todayContainer.textContent = "";
    activeDay.tasks.forEach((task) => {
      todayContainer.appendChild(createTaskElement(task));
    });

    renderCanDoList();
  }

  function createTaskElement(task) {
    const label = document.createElement("label");
    const isDone = Boolean(state.completedTasks[task.id]);
    label.className = "task-item" + (isDone ? " done" : "");

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = isDone;
    cb.addEventListener("change", () => {
      if (cb.checked) {
        state.completedTasks[task.id] = true;
        showToast("Satu langkah selesai! Keren 💕");
      } else {
        delete state.completedTasks[task.id];
      }
      saveState();
      renderDashboard();
      renderRoadmap();
    });

    const body = document.createElement("div");
    const tag = document.createElement("span");
    tag.className = "task-tag";
    tag.textContent = task.tag;

    const text = document.createElement("div");
    text.className = "task-text";
    text.textContent = task.text;

    body.appendChild(tag);
    body.appendChild(text);
    label.appendChild(cb);
    label.appendChild(body);
    return label;
  }

  function renderCanDoList() {
    const container = document.getElementById("candoListContainer");
    container.textContent = "";

    let totalPoints = 0;
    const maxPoints = DATA.candoIndicators.length * 2;

    DATA.candoIndicators.forEach((item) => {
      const currentLvl = state.candoLevels[item.id] ?? 0;
      totalPoints += currentLvl;

      const card = document.createElement("div");
      card.className = "cando-item";

      const badge = document.createElement("span");
      badge.className = "task-tag";
      badge.textContent = item.skill;

      const txt = document.createElement("div");
      txt.style.fontSize = "0.86rem";
      txt.style.marginTop = "2px";
      txt.textContent = item.text;

      const btnGroup = document.createElement("div");
      btnGroup.className = "cando-levels";

      const labels = ["Belum Dicoba", "Mulai Bisa 🌱", "Sudah Lancar ✨"];
      labels.forEach((lbl, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "lvl-btn" + (currentLvl === idx ? ` active-${idx}` : "");
        b.textContent = lbl;
        b.addEventListener("click", () => {
          state.candoLevels[item.id] = idx;
          saveState();
          renderCanDoList();
        });
        btnGroup.appendChild(b);
      });

      card.appendChild(badge);
      card.appendChild(txt);
      card.appendChild(btnGroup);
      container.appendChild(card);
    });

    const pct = Math.round((totalPoints / maxPoints) * 100);
    document.getElementById("candoScoreBadge").textContent = `${pct}% Siap`;
    document.getElementById("candoProgressBar").style.width = `${pct}%`;
  }

  // Render Roadmap Accordion
  let openDaySet = new Set([getActiveRoadmapDay().day]);

  function renderRoadmap() {
    const container = document.getElementById("roadmapListContainer");
    container.textContent = "";
    const activeDayNum = getActiveRoadmapDay().day;

    DATA.roadmap.forEach((dayObj) => {
      const doneCount = dayObj.tasks.filter((t) => state.completedTasks[t.id]).length;
      const totalCount = dayObj.tasks.length;
      const isOpen = openDaySet.has(dayObj.day);

      const card = document.createElement("div");
      card.className =
        "day-card" +
        (isOpen ? " open" : "") +
        (dayObj.day === activeDayNum ? " today-highlight" : "");

      const header = document.createElement("button");
      header.type = "button";
      header.className = "day-header";

      const left = document.createElement("div");
      const num = document.createElement("div");
      num.className = "day-num";
      num.textContent =
        dayObj.label + (dayObj.day === activeDayNum ? " • HARI INI 🌸" : "");

      const title = document.createElement("div");
      title.className = "day-title";
      title.textContent = dayObj.title;

      left.appendChild(num);
      left.appendChild(title);

      const right = document.createElement("span");
      right.className =
        "kpi-status " + (doneCount === totalCount ? "status-pass" : "status-warn");
      right.textContent = doneCount === totalCount ? `${doneCount}/${totalCount} ✓` : `${doneCount}/${totalCount}`;

      header.appendChild(left);
      header.appendChild(right);

      header.addEventListener("click", () => {
        if (openDaySet.has(dayObj.day)) openDaySet.delete(dayObj.day);
        else openDaySet.add(dayObj.day);
        renderRoadmap();
      });

      const body = document.createElement("div");
      body.className = "day-body";

      const goalP = document.createElement("p");
      goalP.className = "subtext";
      goalP.style.marginTop = "10px";
      goalP.textContent = dayObj.goal;

      const list = document.createElement("div");
      list.className = "task-list";
      dayObj.tasks.forEach((t) => list.appendChild(createTaskElement(t)));

      const kpiBanner = document.createElement("div");
      kpiBanner.className = "kpi-target-banner";
      kpiBanner.textContent = `🌷 ${dayObj.kpi}`;

      body.appendChild(goalP);
      body.appendChild(list);
      body.appendChild(kpiBanner);

      card.appendChild(header);
      card.appendChild(body);
      container.appendChild(card);
    });
  }

  // Reusable Countdown Timer Helper
  function createTimer(displayId, startBtnId, resetBtnId, initialSeconds) {
    let duration = initialSeconds;
    let remaining = initialSeconds;
    let intervalId = null;

    const disp = document.getElementById(displayId);
    const startBtn = document.getElementById(startBtnId);
    const resetBtn = document.getElementById(resetBtnId);

    function formatTime(sec) {
      const m = String(Math.floor(sec / 60)).padStart(2, "0");
      const s = String(sec % 60).padStart(2, "0");
      return `${m}:${s}`;
    }

    function render() {
      disp.textContent = formatTime(remaining);
      disp.style.color = remaining <= 30 ? "var(--coral)" : "";
    }

    function stop() {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
      startBtn.textContent = "▶ Mulai";
    }

    startBtn.addEventListener("click", () => {
      if (intervalId) {
        stop();
        return;
      }
      if (remaining <= 0) remaining = duration;
      startBtn.textContent = "⏸ Jeda";
      intervalId = setInterval(() => {
        remaining--;
        render();
        if (remaining <= 0) {
          stop();
          if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
          showToast("⏰ Waktunya selesai! Kerja bagus 🌸");
        }
      }, 1000);
    });

    resetBtn.addEventListener("click", () => {
      stop();
      remaining = duration;
      render();
    });

    return {
      setDuration(newSeconds) {
        stop();
        duration = newSeconds;
        remaining = newSeconds;
        render();
      }
    };
  }

  // =========================================================================
  // AI GOETHE B1 EXAMINER ENGINE + OFFLINE QUICK CHECKER
  // =========================================================================

  function extractJsonBlock(rawText) {
    const txt = String(rawText || "").trim();
    const fenceMatch = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenceMatch ? fenceMatch[1].trim() : txt;
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    return JSON.parse(candidate);
  }

  async function callGoetheAiExaminer(mode, taskTitle, taskSituation, taskPoints, studentText) {
    const apiKey = getLocalAiKey();
    if (!apiKey) {
      throw new Error("NO_API_KEY");
    }

    const systemInstruction = [
      "Anda adalah penguji resmi Goethe-Zertifikat B1 yang ramah, hangat, suportif, tetapi akurat sesuai standar penilaian Goethe-Institut.",
      "Nilai teks bahasa Jerman peserta (bernama Poula) dengan skala 0-100 berdasarkan 4 kriteria resmi masing-masing maksimal 25 poin:",
      "1. erfuellung (0-25): Ketercapaian semua poin soal, kesesuaian sapaan du/Sie, dan panjang teks.",
      "2. kohaerenz (0-25): Keruntutan alur kalimat dan ketepatan kata penghubung (weil, obwohl, deshalb, damit, trotzdem, dll).",
      "3. wortschatz (0-25): Ketepatan kosakata B1, tidak tertukar kata mirip (misal Aufgaben vs Ausgaben, Geschichten vs Gesichter).",
      "4. strukturen (0-25): Tata bahasa B1, konjugasi, kata kerja refleksif, posisi kata kerja di Nebensatz, dan huruf kapital Nomen.",
      "Berikan penjelasan dalam Bahasa Indonesia yang lembut dan menyemangati.",
      "WAJIB balas HANYA dalam format JSON murni dengan skema persis berikut:",
      "{",
      '  "erfuellung": 20,',
      '  "erfuellungNote": "penjelasan singkat ramah",',
      '  "kohaerenz": 18,',
      '  "kohaerenzNote": "penjelasan singkat ramah",',
      '  "wortschatz": 17,',
      '  "wortschatzNote": "penjelasan singkat ramah",',
      '  "strukturen": 16,',
      '  "strukturenNote": "penjelasan singkat ramah",',
      '  "praise": "1-2 kalimat pujian hangat atas hal spesifik yang sudah bagus",',
      '  "corrections": [',
      '    { "wrong": "potongan kalimat asli yang kurang tepat", "right": "perbaikan bahasa Jerman yang benar", "reason": "penjelasan singkat mudah dipahami" }',
      "  ],",
      '  "improvedText": "versi perbaikan utuh bahasa Jerman level B1 alami (skor 90+) yang tetap mempertahankan ide asli penulis"',
      "}"
    ].join("\n");

    const userPrompt = [
      `Modul: Goethe-Zertifikat B1 ${mode}`,
      `Judul Soal: ${taskTitle}`,
      `Situasi: ${taskSituation}`,
      `Poin Wajib: ${taskPoints.join(" | ")}`,
      `Jumlah Kata Peserta: ${countWords(studentText)} kata`,
      ``,
      `Teks Bahasa Jerman Peserta:`,
      studentText
    ].join("\n");

    if (apiKey.startsWith("sk-or-")) {
      const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: userPrompt }
          ],
          temperature: 0.25
        })
      });
      if (!resp.ok) {
        throw new Error(`OpenRouter HTTP ${resp.status}`);
      }
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content || "";
      return normalizeAiResult(extractJsonBlock(content));
    }

    // Default: Official Google Gemini API with automatic model fallback
    const geminiModels = ["gemini-2.5-flash", "gemini-2.0-flash"];
    let lastErr = null;

    for (const modelName of geminiModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.25,
              responseMimeType: "application/json"
            }
          })
        });
        if (!resp.ok) {
          const errBody = await resp.text();
          lastErr = new Error(`Gemini (${modelName}): ${resp.status} ${errBody.slice(0, 120)}`);
          continue;
        }
        const data = await resp.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        return normalizeAiResult(extractJsonBlock(rawText));
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr || new Error("Gagal menghubungi server AI.");
  }

  function normalizeAiResult(raw) {
    const erf = clamp(Math.round(Number(raw.erfuellung) || 0), 0, 25);
    const koh = clamp(Math.round(Number(raw.kohaerenz) || 0), 0, 25);
    const wor = clamp(Math.round(Number(raw.wortschatz) || 0), 0, 25);
    const str = clamp(Math.round(Number(raw.strukturen) || 0), 0, 25);
    const total = erf + koh + wor + str;

    const corrections = Array.isArray(raw.corrections)
      ? raw.corrections.slice(0, 8).map((c) => ({
          wrong: String(c.wrong || "").slice(0, 260),
          right: String(c.right || "").slice(0, 260),
          reason: String(c.reason || "").slice(0, 320)
        }))
      : [];

    return {
      totalScore: total,
      erfuellung: erf,
      erfuellungNote: String(raw.erfuellungNote || "").slice(0, 260),
      kohaerenz: koh,
      kohaerenzNote: String(raw.kohaerenzNote || "").slice(0, 260),
      wortschatz: wor,
      wortschatzNote: String(raw.wortschatzNote || "").slice(0, 260),
      strukturen: str,
      strukturenNote: String(raw.strukturenNote || "").slice(0, 260),
      praise: String(raw.praise || "Kerja bagus! Terus pertahankan semangat menulisnya 🌸").slice(0, 400),
      corrections,
      improvedText: String(raw.improvedText || "").slice(0, 2500),
      isOfflineEstimate: false
    };
  }

  // Offline Instant Smart Analyzer (works even without API key / offline!)
  function runOfflineQuickCheck(task, partKey, text) {
    const words = countWords(text);
    const corrections = [];
    const lower = text.toLowerCase();

    const rules = [
      { re: /\bnight\b/i, wrong: "night", right: "nicht", reason: "Ejaan bahasa Jerman untuk 'tidak' adalah 'nicht' (bukan bahasa Inggris 'night')." },
      { re: /\bausgaben\b/, wrong: "ausgaben / Ausgaben", right: "Aufgaben", reason: "'Ausgaben' artinya pengeluaran uang, sedangkan 'Aufgaben' artinya tugas pekerjaan." },
      { re: /\bgesichte\b/i, wrong: "gesichte", right: "Geschichten", reason: "Untuk arti 'cerita-cerita', gunakan 'Geschichten' (misal: Geschichten erzählen)." },
      { re: /\bhofe\b/i, wrong: "hofe", right: "hoffe", reason: "Kata kerja 'hoffen' memakai dua huruf f: 'ich hoffe'." },
      { re: /\bgruße\b/i, wrong: "Gruße", right: "Grüße", reason: "Salam penutup memakai Umlaut ü: 'Liebe Grüße' atau 'Mit freundlichen Grüßen'." },
      { re: /\bdu\s+(?:die\s+)?zeit\s+hat\b/i, wrong: "du ... hat", right: "du Zeit hast", reason: "Pasangan subjek 'du' adalah 'hast' (bukan 'hat')." },
      { re: /\b(?:erfahrung|arbeite|arbeit|mittagessen|langepause|pause|wochenende|kollegen|zeit)\b/, wrong: "Kata benda huruf kecil", right: "Huruf depan Kapital (Erfahrung, Arbeit, Pause, Wochenende, Zeit)", reason: "Di bahasa Jerman, semua kata benda (Nomen) wajib diawali huruf kapital." }
    ];

    rules.forEach((r) => {
      if (r.re.test(text)) {
        corrections.push({ wrong: r.wrong, right: r.right, reason: r.reason });
      }
    });

    const connectors = ["weil", "obwohl", "deshalb", "trotzdem", "damit", "zwar", "einerseits", "wenn", "dass", "da", "denn"];
    const usedConn = connectors.filter((c) => new RegExp(`\\b${c}\\b`, "i").test(lower));

    if (partKey === "aufgabe3" && !/\bsie\b/.test(text)) {
      corrections.push({
        wrong: "Belum terlihat sapaan formal 'Sie'",
        right: "Sehr geehrte(r) ... / Ich bitte Sie ... / Mit freundlichen Grüßen",
        reason: "Aufgabe 3 adalah pesan formal, wajib menggunakan bentuk sopan 'Sie' huruf besar."
      });
    }

    const wordOk = words >= task.minWords - 5 && words <= task.maxWords + 25;
    const erf = wordOk ? 20 : clamp(Math.round((words / task.minWords) * 18), 8, 18);
    const koh = clamp(12 + usedConn.length * 3, 10, 23);
    const penalty = corrections.length * 2;
    const wor = clamp(21 - penalty, 11, 22);
    const str = clamp(20 - penalty, 10, 22);

    return {
      totalScore: erf + koh + wor + str,
      erfuellung: erf,
      erfuellungNote: `Jumlah kata: ${words} kata (target ${task.minWords}–${task.maxWords} kata).`,
      kohaerenz: koh,
      kohaerenzNote: usedConn.length
        ? `Kata hubung terdeteksi (${usedConn.length}): ${usedConn.join(", ")}.`
        : "Tambahkan kata hubung B1 seperti weil, deshalb, obwohl, dass.",
      wortschatz: wor,
      wortschatzNote: corrections.length === 0 ? "Pilihan kata dasar terlihat rapi." : `Ditemukan ${corrections.length} catatan ejaan/kata.`,
      strukturen: str,
      strukturenNote: "Cek kembali huruf besar Nomen & posisi kata kerja di ujung anak kalimat.",
      praise: "⚡ Hasil Cek Kilat Offline selesai! Untuk koreksi mendalam per kalimat ala penguji asli, klik tombol '✨ Nilai Tulisan Saya Sekarang' ya 🌸",
      corrections,
      improvedText: task.sampleAnswer || "",
      isOfflineEstimate: true
    };
  }

  function renderAiResultCard(containerEl, resultObj, moduleLabel) {
    containerEl.textContent = "";

    const wrap = document.createElement("div");
    wrap.className = "ai-result-card";

    // Header Score
    const hero = document.createElement("div");
    hero.className = "ai-score-hero";

    const left = document.createElement("div");
    const lbl = document.createElement("div");
    lbl.className = "kpi-label";
    lbl.textContent = resultObj.isOfflineEstimate
      ? `⚡ Estimasi Cek Kilat • ${moduleLabel}`
      : `🌸 Hasil Penguji AI Goethe • ${moduleLabel}`;
    const big = document.createElement("div");
    big.className = "ai-score-big";
    big.textContent = `${resultObj.totalScore} / 100`;
    left.appendChild(lbl);
    left.appendChild(big);

    const badge = document.createElement("span");
    badge.className =
      "kpi-status " + (resultObj.totalScore >= 60 ? "status-pass" : "status-fail");
    badge.style.fontSize = "0.82rem";
    badge.style.padding = "6px 12px";
    badge.textContent =
      resultObj.totalScore >= 75
        ? "Lulus Nyaman ✨"
        : resultObj.totalScore >= 60
        ? "Lulus Standar B1 🌱"
        : "Sedikit Lagi Lulus 🌸";

    hero.appendChild(left);
    hero.appendChild(badge);
    wrap.appendChild(hero);

    // Praise
    const praiseP = document.createElement("p");
    praiseP.style.fontSize = "0.86rem";
    praiseP.style.margin = "10px 0 0";
    praiseP.textContent = "💕 " + resultObj.praise;
    wrap.appendChild(praiseP);

    // 4 Criteria Grid
    const grid = document.createElement("div");
    grid.className = "ai-criteria-grid";
    const crits = [
      { name: "Erfüllung (Isi)", val: resultObj.erfuellung, note: resultObj.erfuellungNote },
      { name: "Kohärenz (Alur)", val: resultObj.kohaerenz, note: resultObj.kohaerenzNote },
      { name: "Wortschatz (Kata)", val: resultObj.wortschatz, note: resultObj.wortschatzNote },
      { name: "Strukturen (Grammar)", val: resultObj.strukturen, note: resultObj.strukturenNote }
    ];
    crits.forEach((c) => {
      const box = document.createElement("div");
      box.className = "ai-crit-item";
      const head = document.createElement("div");
      head.className = "ai-crit-head";
      const s1 = document.createElement("span");
      s1.textContent = c.name;
      const s2 = document.createElement("span");
      s2.style.color = "var(--accent-strong)";
      s2.textContent = `${c.val}/25`;
      head.appendChild(s1);
      head.appendChild(s2);

      const note = document.createElement("div");
      note.className = "ai-crit-note";
      note.textContent = c.note;

      box.appendChild(head);
      box.appendChild(note);
      grid.appendChild(box);
    });
    wrap.appendChild(grid);

    // Line-by-line Corrections
    if (resultObj.corrections && resultObj.corrections.length > 0) {
      const corrTitle = document.createElement("div");
      corrTitle.style.fontWeight = "800";
      corrTitle.style.fontSize = "0.88rem";
      corrTitle.style.marginTop = "14px";
      corrTitle.textContent = "🔍 Saran Perbaikan Kalimat:";
      wrap.appendChild(corrTitle);

      resultObj.corrections.forEach((c) => {
        const item = document.createElement("div");
        item.className = "corr-item";

        const w = document.createElement("div");
        w.className = "corr-wrong";
        w.textContent = "❌ " + c.wrong;

        const r = document.createElement("div");
        r.className = "corr-right";
        r.textContent = "✅ " + c.right;

        const y = document.createElement("div");
        y.className = "corr-why";
        y.textContent = "💡 " + c.reason;

        item.appendChild(w);
        item.appendChild(r);
        item.appendChild(y);
        wrap.appendChild(item);
      });
    }

    // Improved Natural B1 Version
    if (resultObj.improvedText) {
      const impTitle = document.createElement("div");
      impTitle.style.fontWeight = "800";
      impTitle.style.fontSize = "0.88rem";
      impTitle.style.marginTop = "14px";
      impTitle.textContent = resultObj.isOfflineEstimate
        ? "✨ Contoh Jawaban Standar Skor 95+:"
        : "✨ Versi Perbaikan Alami B1 (Tetap Gaya Bahasamu):";
      wrap.appendChild(impTitle);

      const mbox = document.createElement("div");
      mbox.className = "model-box";
      mbox.textContent = resultObj.improvedText;
      wrap.appendChild(mbox);
    }

    containerEl.appendChild(wrap);
  }

  // SPRECHEN MODULE
  createTimer("spTimer1Display", "spTimer1Start", "spTimer1Reset", 210);
  createTimer("spTimer2Display", "spTimer2Start", "spTimer2Reset", 210);

  let activeSpMode = "teil1";
  let sp1Index = 0;
  let sp2Index = 0;

  function renderSprechen1() {
    const item = DATA.sprechenTeil1[sp1Index];
    document.getElementById("sp1Title").textContent = item.title;
    document.getElementById("sp1Situation").textContent = item.situation;
    const ul = document.getElementById("sp1Points");
    ul.textContent = "";
    item.points.forEach((pt) => {
      const li = document.createElement("li");
      li.textContent = pt;
      ul.appendChild(li);
    });
  }

  function renderSprechen2() {
    const item = DATA.sprechenTeil2[sp2Index];
    document.getElementById("sp2Title").textContent = item.title;
    document.getElementById("sp2Prompt").textContent = item.prompt;
    document.getElementById("sp2Hints").textContent = "💡 Ide Bantuan: " + item.hints;
  }

  document.getElementById("sp1NextBtn").addEventListener("click", () => {
    sp1Index = (sp1Index + 1) % DATA.sprechenTeil1.length;
    renderSprechen1();
  });

  document.getElementById("sp2NextBtn").addEventListener("click", () => {
    sp2Index = (sp2Index + 1) % DATA.sprechenTeil2.length;
    renderSprechen2();
  });

  document.querySelectorAll("[data-sprechen-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSpMode = btn.getAttribute("data-sprechen-mode");
      document.querySelectorAll("[data-sprechen-mode]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      document.getElementById("sprechenTeil1Panel").style.display =
        activeSpMode === "teil1" ? "block" : "none";
      document.getElementById("sprechenTeil2Panel").style.display =
        activeSpMode === "teil2" ? "block" : "none";
    });
  });

  const spEditor = document.getElementById("spTranscriptEditor");
  spEditor.value = state.drafts.sprechen || "";
  spEditor.addEventListener("input", () => {
    state.drafts.sprechen = spEditor.value;
    saveState();
  });

  document.getElementById("clearSpTranscriptBtn").addEventListener("click", () => {
    spEditor.value = "";
    state.drafts.sprechen = "";
    document.getElementById("spAiResultBox").textContent = "";
    saveState();
  });

  async function triggerSprechenAiGrade() {
    const text = spEditor.value.trim();
    if (!text) {
      showToast("Nyalakan mikrofon keyboard Jerman / ketik ucapanmu dulu ya 🌸");
      return;
    }
    if (!getLocalAiKey()) {
      openAiModal(triggerSprechenAiGrade);
      return;
    }
    const btn = document.getElementById("gradeSprechenAiBtn");
    const box = document.getElementById("spAiResultBox");
    btn.disabled = true;
    btn.textContent = "⏳ Sedang dinilai Penguji AI...";

    try {
      const isTeil1 = activeSpMode === "teil1";
      const item = isTeil1 ? DATA.sprechenTeil1[sp1Index] : DATA.sprechenTeil2[sp2Index];
      const pts = isTeil1
        ? item.points
        : ["Einleitung", "Persönliche Erfahrung", "Situation im Heimatland", "Vor- und Nachteile + Meinung", "Abschluss"];
      const res = await callGoetheAiExaminer(
        isTeil1 ? "Sprechen Teil 1 (Gemeinsam planen)" : "Sprechen Teil 2 (Präsentation 5 Slide)",
        item.title,
        isTeil1 ? item.situation : item.prompt,
        pts,
        text
      );
      state.scores.sprechen = res.totalScore;
      saveState();
      renderDashboard();
      renderAiResultCard(box, res, "Sprechen");
      showToast(`🌸 Skor Sprechen kamu: ${res.totalScore}/100!`);
    } catch (err) {
      showToast("Gagal menilai. Cek koneksi internet atau kode API Key di tombol ✨ AI.");
    } finally {
      btn.disabled = false;
      btn.textContent = "✨ Nilai Ucapan Sprechen Saya";
    }
  }

  document.getElementById("gradeSprechenAiBtn").addEventListener("click", triggerSprechenAiGrade);

  document.getElementById("saveSprechenScoreBtn").addEventListener("click", () => {
    let total = 0;
    document.querySelectorAll(".sp-rubric-cb:checked").forEach((cb) => {
      total += Number(cb.value) || 0;
    });
    state.scores.sprechen = clamp(total, 0, 100);
    saveState();
    renderDashboard();
    showToast(`🌸 Indikator Sprechen tersimpan: ${state.scores.sprechen}/100`);
  });

  // SCHREIBEN MODULE
  const schTimer = createTimer("schTimerDisplay", "schTimerStart", "schTimerReset", 1200);
  let activeSchPart = "aufgabe1";
  let schIndices = { aufgabe1: 0, aufgabe2: 0, aufgabe3: 0 };

  function getCurrentSchTask() {
    const list = DATA.schreibenTasks[activeSchPart];
    return list[schIndices[activeSchPart] % list.length];
  }

  function countWords(str) {
    const trimmed = str.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }

  function updateWordCounter() {
    const task = getCurrentSchTask();
    const text = document.getElementById("schEditor").value;
    const words = countWords(text);
    document.getElementById("schWordCount").textContent = `${words} kata`;

    const badge = document.getElementById("schWordTarget");
    badge.textContent = `Target ideal: ${task.minWords}–${task.maxWords} kata`;
    if (words >= task.minWords && words <= task.maxWords + 15) {
      badge.className = "kpi-status status-pass";
      badge.textContent = `Pas di zona ideal (${words} kata) ✨`;
    } else if (words > task.maxWords + 15) {
      badge.className = "kpi-status status-warn";
      badge.textContent = `Cukup panjang (${words} kata), cek grammar ya 🌸`;
    } else {
      badge.className = "kpi-status status-warn";
    }
  }

  function renderSchreibenHistory() {
    const card = document.getElementById("schHistoryCard");
    const list = document.getElementById("schHistoryList");
    if (!state.aiHistory || state.aiHistory.length === 0) {
      card.style.display = "none";
      return;
    }
    card.style.display = "block";
    list.textContent = "";
    state.aiHistory.forEach((h) => {
      const row = document.createElement("div");
      row.className = "history-item";
      row.style.display = "flex";
      row.style.justifyContent = "space-between";
      row.style.alignItems = "center";

      const left = document.createElement("div");
      const t = document.createElement("strong");
      t.textContent = h.title;
      const sub = document.createElement("div");
      sub.className = "subtext";
      sub.style.fontSize = "0.75rem";
      sub.textContent = `${h.date} • ${h.words} kata`;
      left.appendChild(t);
      left.appendChild(sub);

      const pill = document.createElement("span");
      pill.className = "kpi-status " + (h.score >= 60 ? "status-pass" : "status-fail");
      pill.textContent = `${h.score}/100`;

      row.appendChild(left);
      row.appendChild(pill);
      list.appendChild(row);
    });
  }

  function renderSchreiben() {
    const task = getCurrentSchTask();
    document.getElementById("schTitle").textContent = "💌 " + task.title;
    document.getElementById("schTimerLabel").textContent = `Waktu Nyaman: ${task.timeMinutes} Menit`;
    schTimer.setDuration(task.timeMinutes * 60);

    document.getElementById("schSituation").textContent = task.situation;
    const ul = document.getElementById("schPoints");
    ul.textContent = "";
    task.points.forEach((p) => {
      const li = document.createElement("li");
      li.textContent = p;
      ul.appendChild(li);
    });

    const sampleDetails = document.getElementById("schSampleDetails");
    sampleDetails.open = false;
    document.getElementById("schSampleBox").textContent = task.sampleAnswer || "";
    document.getElementById("schAiResultBox").textContent = "";

    const editor = document.getElementById("schEditor");
    editor.value = state.drafts[activeSchPart] || "";
    updateWordCounter();
    renderSchreibenHistory();
  }

  document.querySelectorAll("[data-schreiben-part]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSchPart = btn.getAttribute("data-schreiben-part");
      document.querySelectorAll("[data-schreiben-part]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderSchreiben();
    });
  });

  document.getElementById("schNextBtn").addEventListener("click", () => {
    const list = DATA.schreibenTasks[activeSchPart];
    schIndices[activeSchPart] = (schIndices[activeSchPart] + 1) % list.length;
    renderSchreiben();
  });

  document.getElementById("schEditor").addEventListener("input", (e) => {
    state.drafts[activeSchPart] = e.target.value;
    saveState();
    updateWordCounter();
  });

  document.getElementById("clearEditorBtn").addEventListener("click", () => {
    document.getElementById("schEditor").value = "";
    state.drafts[activeSchPart] = "";
    document.getElementById("schAiResultBox").textContent = "";
    saveState();
    updateWordCounter();
  });

  async function triggerSchreibenAiGrade() {
    const task = getCurrentSchTask();
    const answer = document.getElementById("schEditor").value.trim();
    if (!answer) {
      showToast("Tulis dulu beberapa kalimat Jermanmu di kotak atas ya 🌸");
      return;
    }
    if (!getLocalAiKey()) {
      openAiModal(triggerSchreibenAiGrade);
      return;
    }

    const btn = document.getElementById("gradeSchreibenAiBtn");
    const box = document.getElementById("schAiResultBox");
    btn.disabled = true;
    btn.textContent = "⏳ Menilai tulisanmu...";

    try {
      const res = await callGoetheAiExaminer(
        "Schreiben",
        task.title,
        task.situation,
        task.points,
        answer
      );
      state.scores.schreiben = res.totalScore;
      state.aiHistory.unshift({
        date: getTodayLocalISO(),
        title: task.title,
        score: res.totalScore,
        words: countWords(answer)
      });
      state.aiHistory = state.aiHistory.slice(0, 10);
      saveState();
      renderDashboard();
      renderSchreibenHistory();
      renderAiResultCard(box, res, task.title);
      showToast(`💕 Selesai dinilai! Skor kamu: ${res.totalScore}/100`);
    } catch (err) {
      showToast("Koneksi AI gagal. Cek kode API Key di tombol ✨ AI atas ya.");
    } finally {
      btn.disabled = false;
      btn.textContent = "✨ Nilai Tulisan Saya Sekarang";
    }
  }

  document.getElementById("gradeSchreibenAiBtn").addEventListener("click", triggerSchreibenAiGrade);

  document.getElementById("offlineCheckBtn").addEventListener("click", () => {
    const task = getCurrentSchTask();
    const answer = document.getElementById("schEditor").value.trim();
    if (!answer) {
      showToast("Tulis dulu kalimat Jermanmu sebelum dicek ya 🌸");
      return;
    }
    const res = runOfflineQuickCheck(task, activeSchPart, answer);
    const box = document.getElementById("schAiResultBox");
    renderAiResultCard(box, res, task.title);
    showToast(`⚡ Cek Kilat selesai: Estimasi ${res.totalScore}/100`);
  });

  document.getElementById("saveSchreibenScoreBtn").addEventListener("click", () => {
    let total = 0;
    document.querySelectorAll(".sch-rubric-cb:checked").forEach((cb) => {
      total += Number(cb.value) || 0;
    });
    state.scores.schreiben = clamp(total, 0, 100);
    saveState();
    renderDashboard();
    showToast(`💌 Indikator Schreiben tersimpan: ${state.scores.schreiben}/100`);
  });

  // TOOLKIT: FLASHCARDS & TRYOUT CALCULATOR
  let quizMode = false;

  function renderFlashcards() {
    const cat = document.getElementById("fcCategorySelect").value;
    const container = document.getElementById("flashcardContainer");
    container.textContent = "";

    const items = DATA.flashcards.filter((f) => cat === "all" || f.cat === cat);
    items.forEach((fc) => {
      const card = document.createElement("div");
      card.className = "flashcard" + (quizMode ? " quiz-hidden" : "");

      const de = document.createElement("div");
      de.className = "fc-de";
      de.textContent = fc.de;

      const id = document.createElement("div");
      id.className = "fc-id";
      id.textContent = "🌸 " + fc.id;

      const ex = document.createElement("div");
      ex.className = "fc-example";
      ex.textContent = "💬 Contoh: " + fc.ex;

      card.appendChild(de);
      card.appendChild(id);
      card.appendChild(ex);

      if (quizMode) {
        const hint = document.createElement("div");
        hint.className = "subtext";
        hint.style.fontSize = "0.75rem";
        hint.textContent = "👆 Ketuk kartu untuk melihat arti & contoh kalimat";
        card.appendChild(hint);
        card.addEventListener("click", () => {
          card.classList.toggle("revealed");
        });
      }

      container.appendChild(card);
    });
  }

  document.getElementById("fcCategorySelect").addEventListener("change", renderFlashcards);

  document.getElementById("quizModeToggle").addEventListener("click", (e) => {
    quizMode = !quizMode;
    e.currentTarget.textContent = quizMode ? "👀 Tampilkan Semua" : "🙈 Mode Tebak Arti";
    renderFlashcards();
  });

  document.querySelectorAll("[data-toolkit-sub]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sub = btn.getAttribute("data-toolkit-sub");
      document.querySelectorAll("[data-toolkit-sub]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      document.getElementById("toolkitRedemittelPanel").style.display =
        sub === "redemittel" ? "block" : "none";
      document.getElementById("toolkitTryoutPanel").style.display =
        sub === "tryout" ? "block" : "none";
    });
  });

  // Tryout Calculator
  const lesenIds = ["trLesen1", "trLesen2", "trLesen3", "trLesen4", "trLesen5"];
  const lesenMax = [6, 6, 7, 7, 4];
  const hoerenIds = ["trHoeren1", "trHoeren2", "trHoeren3", "trHoeren4"];
  const hoerenMax = [10, 5, 7, 8];

  function populateTryoutInputs() {
    lesenIds.forEach((id, i) => {
      document.getElementById(id).value = state.tryoutBreakdown.lesen[i] || 0;
    });
    hoerenIds.forEach((id, i) => {
      document.getElementById(id).value = state.tryoutBreakdown.hoeren[i] || 0;
    });
    recalcTryoutPreview();
  }

  function recalcTryoutPreview() {
    const lVals = lesenIds.map((id, i) =>
      clamp(Math.round(Number(document.getElementById(id).value) || 0), 0, lesenMax[i])
    );
    const hVals = hoerenIds.map((id, i) =>
      clamp(Math.round(Number(document.getElementById(id).value) || 0), 0, hoerenMax[i])
    );

    const lSum = lVals.reduce((a, b) => a + b, 0);
    const hSum = hVals.reduce((a, b) => a + b, 0);
    const lScore = Math.round((lSum / 30) * 100);
    const hScore = Math.round((hSum / 30) * 100);

    const lBanner = document.getElementById("trLesenSummary");
    lBanner.textContent = `Skor Lesen: ${lScore}/100 (${lSum}/30 benar) — ${
      lScore >= 60 ? "Sudah Lulus ✨" : "Target lulus minimal 18 benar 🌱"
    }`;

    const onePlayCorrect = hVals[1] + hVals[2];
    const hBanner = document.getElementById("trHoerenSummary");
    hBanner.textContent = `Skor Hören: ${hScore}/100 (${hSum}/30 benar) — ${
      hScore >= 60 ? "Sudah Lulus ✨" : "Target lulus minimal 18 benar 🌱"
    } • Audio 1x Putar: ${onePlayCorrect}/12`;

    return { lVals, hVals, lScore, hScore };
  }

  [...lesenIds, ...hoerenIds].forEach((id) => {
    document.getElementById(id).addEventListener("input", recalcTryoutPreview);
  });

  document.getElementById("saveTryoutBtn").addEventListener("click", () => {
    const res = recalcTryoutPreview();
    state.tryoutBreakdown.lesen = res.lVals;
    state.tryoutBreakdown.hoeren = res.hVals;
    state.scores.lesen = res.lScore;
    state.scores.hoeren = res.hScore;
    saveState();
    renderDashboard();
    showToast(`💕 Skor tersimpan! Lesen ${res.lScore} • Hören ${res.hScore}`);
  });

  // Export & Import Backup (never exports API key!)
  document.getElementById("exportDataBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `goethe-b1-blossom-${getTodayLocalISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("⬇️ Cadangan progres berhasil diunduh 🌸");
  });

  document.getElementById("importDataInput").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        state = sanitizeState(parsed);
        saveState();
        applyTheme();
        populateTryoutInputs();
        renderDashboard();
        renderRoadmap();
        renderSchreiben();
        showToast("⬆️ Cadangan progres berhasil dimuat 💕");
      } catch (_) {
        showToast("File cadangan belum sesuai format.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // Register Service Worker & auto-reload smoothly when new version activates
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker.register("sw.js").then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }

  // Initial Boot
  applyTheme();
  updateAiStatusDot();
  updateCountdown();
  renderDashboard();
  renderRoadmap();
  renderSprechen1();
  renderSprechen2();
  renderSchreiben();
  renderFlashcards();
  populateTryoutInputs();
})();
