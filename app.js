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
    aiHistory: [],
    customGlossary: [],
    quizScores: {
      lesen: {},
      hoeren: {}
    }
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

    if (Array.isArray(obj.customGlossary)) {
      clean.customGlossary = obj.customGlossary.slice(0, 80).map((g) => ({
        word: String(g.word || "").slice(0, 90),
        theme: "custom",
        meaning: String(g.meaning || "").slice(0, 160),
        usage: String(g.usage || "").slice(0, 320),
        example: String(g.example || "").slice(0, 240),
        exampleId: String(g.exampleId || "").slice(0, 240)
      })).filter((g) => g.word);
    }

    if (obj.quizScores && typeof obj.quizScores === "object") {
      for (const mod of ["lesen", "hoeren"]) {
        if (obj.quizScores[mod] && typeof obj.quizScores[mod] === "object") {
          for (const [part, val] of Object.entries(obj.quizScores[mod])) {
            if (typeof part === "string" && part.length < 24 && typeof val === "object" && val) {
              clean.quizScores[mod][part] = {
                correct: clamp(Math.round(Number(val.correct) || 0), 0, 20),
                total: clamp(Math.round(Number(val.total) || 1), 1, 20)
              };
            }
          }
        }
      }
    }

    return clean;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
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
    showToast._tid = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // =========================================================================
  // BULLETPROOF GERMAN VOICE ENGINE (Cloud MP3 Audio + Safe iOS Fallback)
  // Works on Windows (even without German OS voice pack) AND iPad (even in Silent Mode!)
  // =========================================================================
  const ttsAudioEl = document.createElement("audio");
  ttsAudioEl.id = "globalGermanTtsAudio";
  ttsAudioEl.preload = "auto";
  ttsAudioEl.playsInline = true;
  ttsAudioEl.setAttribute("playsinline", "");
  ttsAudioEl.referrerPolicy = "no-referrer";
  ttsAudioEl.style.display = "none";
  document.body.appendChild(ttsAudioEl);

  let ttsSessionId = 0;

  // Unlock HTML5 Audio on first user touch/click for iPadOS Safari autoplay after async AI calls
  let audioUnlocked = false;
  function unlockHtml5AudioOnce() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      // Tiny silent WAV data URI to bless ttsAudioEl within a user gesture
      ttsAudioEl.src = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      const p = ttsAudioEl.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          ttsAudioEl.pause();
          ttsAudioEl.currentTime = 0;
        }).catch(() => {});
      }
    } catch (_) {}
  }
  document.addEventListener("touchstart", unlockHtml5AudioOnce, { once: true, passive: true });
  document.addEventListener("click", unlockHtml5AudioOnce, { once: true, passive: true });

  function splitIntoTtsChunks(rawText, maxLen) {
    const cleaned = String(rawText || "")
      .replace(/\(\+.*?\)/g, "")
      .replace(/[„“”"]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return [];
    if (cleaned.length <= maxLen) return [cleaned];

    const sentences = cleaned.match(/[^.!?;,:]+[.!?;,:]?/g) || [cleaned];
    const chunks = [];
    let current = "";

    sentences.forEach((part) => {
      const s = part.trim();
      if (!s) return;
      if ((current + " " + s).trim().length <= maxLen) {
        current = (current + " " + s).trim();
      } else {
        if (current) chunks.push(current);
        if (s.length <= maxLen) {
          current = s;
        } else {
          // Hard split very long clause by words
          const words = s.split(" ");
          let wBuf = "";
          words.forEach((w) => {
            if ((wBuf + " " + w).trim().length <= maxLen) {
              wBuf = (wBuf + " " + w).trim();
            } else {
              if (wBuf) chunks.push(wBuf);
              wBuf = w;
            }
          });
          current = wBuf;
        }
      }
    });
    if (current) chunks.push(current);
    return chunks;
  }

  function stopAllGermanSpeech() {
    ttsSessionId++;
    try {
      ttsAudioEl.pause();
      ttsAudioEl.removeAttribute("src");
    } catch (_) {}
    if ("speechSynthesis" in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
      window.speechSynthesis.cancel();
    }
  }

  function playSingleChunkMp3(chunkText, rate, mySession) {
    return new Promise((resolve, reject) => {
      if (mySession !== ttsSessionId) {
        resolve(false);
        return;
      }
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=de&q=${encodeURIComponent(chunkText)}`;
      ttsAudioEl.onended = () => resolve(true);
      ttsAudioEl.onerror = () => reject(new Error("MP3_TTS_FAILED"));
      ttsAudioEl.src = url;
      ttsAudioEl.playbackRate = rate || 0.96;
      const playPromise = ttsAudioEl.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch((err) => reject(err));
      }
    });
  }

  function fallbackWebSpeechAsync(text, rate, pitch, mySession) {
    return new Promise((resolve) => {
      if (mySession !== ttsSessionId || !("speechSynthesis" in window)) {
        resolve();
        return;
      }
      const runSpeak = () => {
        if (mySession !== ttsSessionId) {
          resolve();
          return;
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "de-DE";
        utter.rate = rate || 0.92;
        if (pitch) utter.pitch = pitch;
        const voices = window.speechSynthesis.getVoices();
        const deVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("de"));
        if (deVoice) utter.voice = deVoice;
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      };

      // Avoid synchronous cancel+speak bug on iOS Safari WebKit!
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
        setTimeout(runSpeak, 90);
      } else {
        runSpeak();
      }
    });
  }

  async function speakGermanAsync(text, opts) {
    const options = opts || {};
    stopAllGermanSpeech();
    const mySession = ttsSessionId;
    const chunks = splitIntoTtsChunks(text, 165);
    if (chunks.length === 0) return;

    const rate = options.rate || 0.96;
    try {
      for (let i = 0; i < chunks.length; i++) {
        if (mySession !== ttsSessionId) return;
        await playSingleChunkMp3(chunks[i], rate, mySession);
      }
    } catch (_) {
      // Offline or blocked: fall back to WebKit-safe speechSynthesis
      const cleanFull = chunks.join(" ");
      await fallbackWebSpeechAsync(cleanFull, rate, options.pitch || 1.0, mySession);
    }
  }

  function speakGerman(text) {
    speakGermanAsync(text, { rate: 0.96 });
  }

  // =========================================================================
  // INTERACTIVE CLICK-ANY-WORD POPUP ENGINE
  // =========================================================================
  const wpModal = document.getElementById("wordPopupModal");
  const wpWordTitle = document.getElementById("wpWordTitle");
  const wpMeaning = document.getElementById("wpMeaning");
  const wpUsageBox = document.getElementById("wpUsageBox");
  const wpExampleWrap = document.getElementById("wpExampleWrap");
  const wpExampleDe = document.getElementById("wpExampleDe");
  const wpExampleId = document.getElementById("wpExampleId");
  const wpSaveBtn = document.getElementById("wpSaveGlossaryBtn");

  let activePopupEntry = null;
  const runtimeWordCache = {};

  const nonGermanCommonWords = new Set([
    "und", "mit", "für", "von", "aus", "bei", "nach", "seit", "zum", "zur",
    "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer",
    "ich", "du", "er", "sie", "es", "wir", "ihr", "mir", "dir", "uns", "mich", "dich",
    "ist", "sind", "war", "hat", "haben", "wird", "kann", "muss", "soll", "will",
    "wie", "was", "wer", "wo", "wann", "oder", "aber", "auch", "noch", "schon", "sehr", "viel", "mehr",
    "indonesien", "poula", "anna", "mia", "clara", "sarah", "lena", "markus", "julia", "uhr",
    "vorteile", "nachteile", "idee", "bantuan", "contoh", "target", "poin", "slide"
  ]);

  function lookupLocalWord(rawWord) {
    const lower = rawWord.toLowerCase();
    const bank = DATA.wordPopupBank || {};

    let hit = bank[lower];
    if (!hit) {
      const stripped = lower.replace(/(?:en|st|et|te|ten|em|er|es|e|n|s)$/, "");
      if (stripped.length >= 4 && bank[stripped]) hit = bank[stripped];
      else if (stripped.length >= 4 && bank[stripped + "en"]) hit = bank[stripped + "en"];
    }
    if (hit && hit.ref && bank[hit.ref]) {
      hit = bank[hit.ref];
    }
    if (hit && hit.meaning) return hit;

    const allGl = [...(state.customGlossary || []), ...(DATA.glossary || [])];
    const glHit = allGl.find((g) => {
      const gw = g.word.toLowerCase();
      return gw === lower || gw.includes(lower);
    });
    if (glHit) {
      return {
        lemma: glHit.word,
        meaning: glHit.meaning,
        usage: glHit.usage,
        example: glHit.example,
        exampleId: glHit.exampleId || ""
      };
    }

    if (runtimeWordCache[lower]) return runtimeWordCache[lower];
    return null;
  }

  async function fetchWordExplanationDynamic(rawWord, sentenceContext) {
    const apiKey = getLocalAiKey();
    if (apiKey) {
      const sys = [
        "Anda adalah kamus kontekstual Goethe-Zertifikat B1 Bahasa Jerman -> Indonesia.",
        "Jelaskan kata bahasa Jerman yang diklik pengguna sesuai konteks kalimatnya.",
        "Balas HANYA dalam JSON murni:",
        "{",
        '  "lemma": "bentuk dasar kata (jika Nomen sertakan artikel der/die/das & jamak; jika Verb sertakan bentuk dasar)",',
        '  "meaning": "arti Bahasa Indonesia yang paling pas di kalimat tersebut",',
        '  "usage": "penjelasan singkat kenapa kata ini dipakai, nuansanya di level B1, dan pasangan kata (kolokasi) yang tepat",',
        '  "example": "1 contoh kalimat sederhana level B1 memakai kata ini",',
        '  "exampleId": "terjemahan bahasa Indonesia contoh kalimat tersebut"',
        "}"
      ].join("\n");

      const prompt = `Kata yang diklik: "${rawWord}"\nKalimat konteks: "${sentenceContext}"`;

      if (apiKey.startsWith("sk-or-")) {
        const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash",
            messages: [
              { role: "system", content: sys },
              { role: "user", content: prompt }
            ],
            temperature: 0.2
          })
        });
        if (r.ok) {
          const d = await r.json();
          return extractJsonBlock(d?.choices?.[0]?.message?.content || "");
        }
      } else {
        for (const m of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: sys }] },
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.2, responseMimeType: "application/json" }
            })
          });
          if (r.ok) {
            const d = await r.json();
            return extractJsonBlock(d?.candidates?.[0]?.content?.parts?.[0]?.text || "");
          }
        }
      }
    }

    // Free zero-key fallback via public MyMemory dictionary API
    const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(rawWord)}&langpair=de|id`;
    const mmResp = await fetch(mmUrl);
    if (mmResp.ok) {
      const mmData = await mmResp.json();
      const translated = mmData?.responseData?.translatedText || rawWord;
      return {
        lemma: rawWord,
        meaning: translated,
        usage: "Aktifkan tombol '✨ AI' di pojok kanan atas untuk mendapatkan bedah mendalam kolokasi & alasan pemakaian kata ini di level B1 🌸",
        example: sentenceContext,
        exampleId: ""
      };
    }

    throw new Error("Offline");
  }

  function populateWordModal(entry) {
    activePopupEntry = entry;
    wpWordTitle.textContent = entry.lemma || "";
    wpMeaning.textContent = "🇮🇩 Arti: " + (entry.meaning || "");
    wpUsageBox.textContent = "";
    const b = document.createElement("strong");
    b.textContent = "💡 Cara Pakai & Nuansa B1: ";
    wpUsageBox.appendChild(b);
    wpUsageBox.appendChild(document.createTextNode(entry.usage || ""));

    if (entry.example) {
      wpExampleWrap.style.display = "block";
      wpExampleDe.textContent = "„" + entry.example + "“";
      wpExampleId.textContent = entry.exampleId ? "→ " + entry.exampleId : "";
    } else {
      wpExampleWrap.style.display = "none";
    }
  }

  async function openWordPopup(rawWord, sentenceContext) {
    const cleanWord = rawWord.replace(/[^\p{L}-]/gu, "");
    if (!cleanWord) return;

    wpModal.classList.add("open");
    const localHit = lookupLocalWord(cleanWord);
    if (localHit) {
      populateWordModal(localHit);
      return;
    }

    wpWordTitle.textContent = cleanWord;
    wpMeaning.textContent = "⏳ Mencari arti & cara pemakaian tepat...";
    wpUsageBox.textContent = "Sebentar ya, sedang membedah konteks kalimatnya 🌸";
    wpExampleWrap.style.display = "none";
    activePopupEntry = null;

    try {
      const fetched = await fetchWordExplanationDynamic(cleanWord, sentenceContext);
      const normalized = {
        lemma: String(fetched.lemma || cleanWord).slice(0, 90),
        meaning: String(fetched.meaning || "-").slice(0, 180),
        usage: String(fetched.usage || "").slice(0, 360),
        example: String(fetched.example || sentenceContext || "").slice(0, 240),
        exampleId: String(fetched.exampleId || "").slice(0, 240)
      };
      runtimeWordCache[cleanWord.toLowerCase()] = normalized;
      populateWordModal(normalized);
    } catch (_) {
      populateWordModal({
        lemma: cleanWord,
        meaning: "Hubungkan ke internet atau aktifkan ✨ AI untuk melihat arti kata ini.",
        usage: "Ketuk tombol 🔊 Lafal di atas untuk mendengarkan cara pengucapan bahasa Jermannya.",
        example: sentenceContext,
        exampleId: ""
      });
    }
  }

  document.getElementById("wpCloseBtn").addEventListener("click", () => {
    wpModal.classList.remove("open");
  });
  wpModal.addEventListener("click", (e) => {
    if (e.target === wpModal) wpModal.classList.remove("open");
  });

  document.getElementById("wpSpeakBtn").addEventListener("click", () => {
    const targetWord = activePopupEntry ? activePopupEntry.lemma.split("(")[0].split(",")[0] : wpWordTitle.textContent;
    speakGerman(targetWord);
  });

  wpSaveBtn.addEventListener("click", () => {
    if (!activePopupEntry) return;
    const added = mergeVocabIntoCustomGlossary([
      {
        word: activePopupEntry.lemma,
        theme: "custom",
        meaning: activePopupEntry.meaning,
        usage: activePopupEntry.usage,
        example: activePopupEntry.example || "",
        exampleId: activePopupEntry.exampleId || ""
      }
    ]);
    showToast(
      added > 0
        ? "⭐ Tersimpan ke menu Glosarium → Dari Koreksiku!"
        : "Kata ini sudah ada di Glosariummu 💕"
    );
  });

  // Converts any German text string into safe interactive clickable word spans
  function renderInteractiveGermanText(container, text) {
    container.textContent = "";
    const fullStr = String(text || "");
    const parts = fullStr.split(/([\p{L}]{3,})/gu);

    parts.forEach((part) => {
      if (/^[\p{L}]{3,}$/u.test(part) && !nonGermanCommonWords.has(part.toLowerCase())) {
        const span = document.createElement("span");
        span.className = "de-word-token";
        span.textContent = part;
        span.addEventListener("click", (ev) => {
          ev.stopPropagation();
          openWordPopup(part, fullStr);
        });
        container.appendChild(span);
      } else {
        container.appendChild(document.createTextNode(part));
      }
    });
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
  // DEEP PEDAGOGICAL AI EXAMINER (TEXT + MULTIMODAL REAL VOICE AUDIO)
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

  function buildExaminerSystemPrompt(isAudioSprechen) {
    return [
      "Anda adalah penguji resmi sekaligus mentor privat Goethe-Zertifikat B1 yang hangat, sabar, dan sangat detail menjelaskan ALASAN di balik setiap perbaikan bahasa Jerman.",
      isAudioSprechen
        ? "Peserta mengirimkan REKAMAN SUARA ASLI bahasa Jerman untuk modul Sprechen. Dengarkan rekaman audio ini dengan saksama: salin transkrip yang benar-benar diucapkan peserta, evaluasi pelafalan (Aussprache: vokal Umlaut ä/ö/ü, ch, sch, r, penekanan kata), intonasi kalimat, kelancaran/jeda, ketercapaian poin tugas, serta pilihan kosakata & tata bahasa."
        : "Peserta mengirimkan teks latihan modul Schreiben/Sprechen. Evaluasi secara mendalam seperti guru privat terbaik.",
      "PENTING — Peserta ingin benar-benar paham KENAPA tulisannya/ucapannya diperbaiki:",
      "1. Jelaskan pada bagian 'whatWasSuboptimal': apa yang masih kurang maksimal dari kalimat asli peserta (misal: masih terdengar terjemahan harfiah Indonesia/Inggris, kurang spesifik menjawab kata kunci soal seperti 'genau', atau struktur kalimatnya masih patah-patah level A1/A2).",
      "2. Pada setiap item 'corrections', WAJIB bedah terpisah:",
      "   - 'structureWhy': Kenapa susunan kalimat / tata bahasanya diatur seperti versi perbaikan (misal posisi kata kerja ke-2 vs paling ujung sesudah weil/dass/damit, kata ganti refleksif mich/uns, atau akhiran kasus Akkusativ/Dativ).",
      "   - 'wordChoiceWhy': Kenapa kosakata/frasa itu yang dipilih menggantikan kata lama, APA ARTI PERSISNYA dalam Bahasa Indonesia, dan bagaimana pasangan kata (kolokasi) pemakaian yang tepat.",
      "3. Ekstrak 2-4 kosakata/frasa B1 terbaik dari saran perbaikan Anda ke dalam array 'vocabToSave' agar otomatis masuk ke Glosarium Pribadi peserta.",
      "4. ATURAN KHUSUS TUTOR GOETHE-INSTITUT JAKARTA (wajib dicek pada Schreiben):",
      "   - Sesudah koma sapaan ('Liebe Anna,' atau 'Sehr geehrte Frau Winter,'), kata pertama pada kalimat pembuka di bawahnya WAJIB diawali huruf kecil (kecuali Nomen atau 'Sie').",
      "   - Perhatikan variasi awal kalimat (Vorfeld): ingatkan jika terlalu banyak kalimat selalu diawali 'Ich ...' (sarankan variasi seperti 'Am Samstag...', 'Deshalb...', 'Außerdem...').",
      "   - Untuk Schreiben Aufgabe 1, sarankan Präteritum untuk sein/haben/Modalverben (war, hatte, konnte) dan Perfekt untuk kata kerja lainnya.",
      "   - Untuk Schreiben Aufgabe 2, pastikan peserta tidak menyalin mentah kalimat soal.",
      "   - Untuk Schreiben Aufgabe 3, wajib konsisten Sie-Form, tidak perlu tanggal/alamat pengirim, dan di bawah 'Mit freundlichen Grüßen' (tanpa koma) disarankan menulis Nama Depan & Belakang.",
      "Nilai skala 0-100 dari 4 kriteria resmi masing-masing maksimal 25 poin (erfuellung, kohaerenz, wortschatz, strukturen; untuk audio Sprechen masukkan kualitas Aussprache & kelancaran ke dalam penilaian dan jelaskan khusus di 'pronunciationFeedback').",
      "WAJIB balas HANYA dalam format JSON murni dengan skema persis berikut:",
      "{",
      '  "erfuellung": 20,',
      '  "erfuellungNote": "penjelasan singkat ramah",',
      '  "kohaerenz": 18,',
      '  "kohaerenzNote": "penjelasan singkat ramah",',
      '  "wortschatz": 17,',
      '  "wortschatzNote": "penjelasan singkat ramah",',
      '  "strukturen": 16,',
      '  "strukturenNote": "penjelasan singkat ramah (atau Aussprache & Struktur untuk audio)",',
      '  "praise": "pujian tulus atas hal spesifik yang sudah dilakukan dengan baik",',
      '  "whatWasSuboptimal": "penjelasan jujur namun hangat tentang apa yang membuat kalimat asli belum maksimal di level B1 dan bagaimana cara meningkatkannya",',
      '  "heardTranscript": "khusus jika input berupa audio: tulis transkrip persis ucapan bahasa Jerman yang Anda dengar dari audio (kosongkan jika input teks)",',
      '  "pronunciationFeedback": "khusus jika input berupa audio: evaluasi detail pelafalan kata, intonasi, tempo, dan jeda suara peserta (kosongkan jika input teks)",',
      '  "corrections": [',
      "    {",
      '      "wrong": "kalimat/potongan asli peserta",',
      '      "right": "kalimat/potongan B1 alami yang disarankan",',
      '      "structureWhy": "penjelasan mudah kenapa susunan kata & grammar-nya disusun seperti itu",',
      '      "wordChoiceWhy": "penjelasan kenapa kosakata itu dipilih, apa arti persisnya, dan bedanya dengan kata yang dipakai peserta"',
      "    }",
      "  ],",
      '  "improvedText": "versi utuh bahasa Jerman level B1 alami (skor 90+) yang tetap mempertahankan cerita/ide asli peserta",',
      '  "vocabToSave": [',
      "    {",
      '      "word": "die Aufgabe, -n / sich kümmern um (+ Akk.)",',
      '      "meaning": "arti bahasa Indonesia yang akurat",',
      '      "usage": "cara pemakaian & pasangan kata yang tepat",',
      '      "example": "contoh kalimat B1 alami",',
      '      "exampleId": "terjemahan contoh kalimat"',
      "    }",
      "  ]",
      "}"
    ].join("\n");
  }

  async function callGoetheAiExaminer({ mode, taskTitle, taskSituation, taskPoints, studentText, audioBase64, audioMimeType }) {
    const apiKey = getLocalAiKey();
    if (!apiKey) {
      throw new Error("NO_API_KEY");
    }

    const isAudio = Boolean(audioBase64);
    const systemInstruction = buildExaminerSystemPrompt(isAudio);

    const taskContext = [
      `Modul Ujian: Goethe-Zertifikat B1 ${mode}`,
      `Judul Soal: ${taskTitle}`,
      `Situasi Soal: ${taskSituation}`,
      `Poin Panduan Wajib: ${taskPoints.join(" | ")}`,
      isAudio
        ? `Instruksi: Dengarkan rekaman audio bahasa Jerman terlampir dari peserta, transkripsikan, dan nilai secara objektif sebagai penguji lisan Goethe B1.`
        : `Jumlah Kata Peserta: ${countWords(studentText)} kata\n\nTeks Bahasa Jerman Peserta:\n${studentText}`
    ].join("\n");

    if (apiKey.startsWith("sk-or-")) {
      const userContent = isAudio
        ? [
            { type: "text", text: taskContext },
            {
              type: "input_audio",
              input_audio: {
                data: audioBase64,
                format: audioMimeType.includes("mp4") ? "mp4" : audioMimeType.includes("wav") ? "wav" : "mp3"
              }
            }
          ]
        : taskContext;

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
            { role: "user", content: userContent }
          ],
          temperature: 0.25
        })
      });
      if (!resp.ok) throw new Error(`OpenRouter HTTP ${resp.status}`);
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content || "";
      return normalizeAiResult(extractJsonBlock(content));
    }

    // Official Google Gemini Multimodal API (supports text & inline audio natively!)
    const geminiModels = ["gemini-2.5-flash", "gemini-2.0-flash"];
    let lastErr = null;

    const userParts = [{ text: taskContext }];
    if (isAudio) {
      userParts.push({
        inlineData: {
          mimeType: audioMimeType || "audio/mp4",
          data: audioBase64
        }
      });
    }

    for (const modelName of geminiModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts: userParts }],
            generationConfig: {
              temperature: 0.25,
              responseMimeType: "application/json"
            }
          })
        });
        if (!resp.ok) {
          const errBody = await resp.text();
          lastErr = new Error(`Gemini (${modelName}): ${resp.status} ${errBody.slice(0, 140)}`);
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
      ? raw.corrections.slice(0, 10).map((c) => ({
          wrong: String(c.wrong || "").slice(0, 300),
          right: String(c.right || "").slice(0, 300),
          structureWhy: String(c.structureWhy || c.reason || "").slice(0, 450),
          wordChoiceWhy: String(c.wordChoiceWhy || "").slice(0, 450)
        }))
      : [];

    const vocabToSave = Array.isArray(raw.vocabToSave)
      ? raw.vocabToSave.slice(0, 6).map((v) => ({
          word: String(v.word || "").slice(0, 90),
          theme: "custom",
          meaning: String(v.meaning || "").slice(0, 160),
          usage: String(v.usage || "").slice(0, 320),
          example: String(v.example || "").slice(0, 240),
          exampleId: String(v.exampleId || "").slice(0, 240)
        })).filter((v) => v.word && v.meaning)
      : [];

    return {
      totalScore: total,
      erfuellung: erf,
      erfuellungNote: String(raw.erfuellungNote || "").slice(0, 280),
      kohaerenz: koh,
      kohaerenzNote: String(raw.kohaerenzNote || "").slice(0, 280),
      wortschatz: wor,
      wortschatzNote: String(raw.wortschatzNote || "").slice(0, 280),
      strukturen: str,
      strukturenNote: String(raw.strukturenNote || "").slice(0, 280),
      praise: String(raw.praise || "Kerja bagus! Terus pertahankan semangat belajarnya 🌸").slice(0, 450),
      whatWasSuboptimal: String(raw.whatWasSuboptimal || "").slice(0, 650),
      heardTranscript: String(raw.heardTranscript || "").slice(0, 2500),
      pronunciationFeedback: String(raw.pronunciationFeedback || "").slice(0, 650),
      corrections,
      improvedText: String(raw.improvedText || "").slice(0, 2600),
      vocabToSave,
      isOfflineEstimate: false
    };
  }

  function mergeVocabIntoCustomGlossary(vocabList) {
    if (!Array.isArray(vocabList) || vocabList.length === 0) return 0;
    let added = 0;
    vocabList.forEach((item) => {
      const exists = state.customGlossary.some(
        (g) => g.word.toLowerCase() === item.word.toLowerCase()
      );
      if (!exists) {
        state.customGlossary.unshift(item);
        added++;
      }
    });
    state.customGlossary = state.customGlossary.slice(0, 80);
    saveState();
    renderGlossary();
    return added;
  }

  // Offline Instant Smart Analyzer (Deep Pedagogical Explanations!)
  function runOfflineQuickCheck(task, partKey, text) {
    const words = countWords(text);
    const corrections = [];
    const lower = text.toLowerCase();

    const rules = [
      {
        re: /\bnight\b/i,
        wrong: "night",
        right: "nicht",
        structureWhy: "Kata negasi 'nicht' diletakkan sebelum keterangan/kata sifat atau menjelang kata kerja Partizip II di akhir.",
        wordChoiceWhy: "'night' adalah bahasa Inggris (malam). Dalam bahasa Jerman, kata 'tidak' adalah 'nicht' (misal: Wir haben uns lange nicht gesehen = Kita sudah lama tidak bertemu)."
      },
      {
        re: /\bausgaben\b/,
        wrong: "ausgaben / Ausgaben",
        right: "Aufgaben",
        structureWhy: "Sebagai kata benda jamak (Plural), 'Aufgaben' ditulis dengan huruf depan kapital.",
        wordChoiceWhy: "'die Ausgabe' berarti pengeluaran uang/biaya, sedangkan 'die Aufgabe' berarti tugas pekerjaan! Pasangan kata alaminya: 'viele Aufgaben erledigen / haben'."
      },
      {
        re: /\bgesichte\b/i,
        wrong: "gesichte",
        right: "Geschichten",
        structureWhy: "Bentuk jamak dari 'die Geschichte' adalah 'Geschichten' dengan huruf depan kapital.",
        wordChoiceWhy: "'Gesichter' artinya wajah-wajah, sedangkan 'Geschichten' artinya cerita/kisah. Untuk arti 'bercerita kepadaku', pasangan kata yang tepat adalah 'mir viele Geschichten erzählen'."
      },
      {
        re: /\bdamit\s+(?:will|möchte|habe|kann|soll|muss)\b/i,
        wrong: "damit + kata kerja posisi ke-2",
        right: "deshalb + kata kerja (untuk arti 'makanya')",
        structureWhy: "Jika memakai 'damit', kata kerja wajib di paling ujung kalimat. Namun jika ingin menyatakan akibat ('jadi/makanya'), gunakan 'deshalb' diikuti kata kerja.",
        wordChoiceWhy: "'damit' artinya 'supaya/agar' (tujuan). Kalau maksudmu 'karena itu aku ingin bertemu', kata yang tepat adalah 'deshalb' (= oleh karena itu / makanya)."
      },
      {
        re: /\bhofe\b/i,
        wrong: "hofe",
        right: "hoffe",
        structureWhy: "Konjugasi orang pertama tunggal (ich) dari kata kerja 'hoffen' diikuti koma sebelum anak kalimat ', dass ...'.",
        wordChoiceWhy: "'ich hoffe' (= aku berharap) ditulis memakai dua huruf 'f' supaya bunyi vokal 'o'-nya pendek dan tepat."
      },
      {
        re: /\bgruße\b/i,
        wrong: "Gruße",
        right: "Grüße",
        structureWhy: "Ungkapan salam penutup menggunakan bentuk jamak dari 'der Gruß'.",
        wordChoiceWhy: "Bentuk jamaknya wajib memakai Umlaut ü: 'Liebe Grüße' (= Salam hangat/sayang, untuk teman akrab)."
      },
      {
        re: /\bdu\s+(?:die\s+)?zeit\s+hat\b/i,
        wrong: "du ... hat",
        right: "du Zeit hast",
        structureWhy: "Di dalam anak kalimat 'dass', kata kerja ditaruh di paling belakang dan tetap harus dikonjugasikan sesuai subjeknya ('du' -> 'hast').",
        wordChoiceWhy: "'Zeit haben' (tanpa artikel 'die') artinya 'punya waktu luang'. Untuk subjek 'du', bentuknya adalah 'hast', sedangkan 'hat' hanya untuk er/sie/es."
      },
      {
        re: /\b(?:erfahrung|arbeite|arbeit|mittagessen|langepause|pause|wochenende|kollegen|zeit)\b/,
        wrong: "Kata benda ditulis huruf kecil",
        right: "Erfahrung, Arbeit, Mittagspause, Wochenende, Kollegen, Zeit",
        structureWhy: "Aturan baku ejaan bahasa Jerman (Großschreibung): semua kata benda (Nomen) di tengah kalimat sekalipun wajib memakai huruf depan kapital.",
        wordChoiceWhy: "Penguji Goethe menghitung konsistensi huruf kapital Nomen dalam penilaian kriteria 'Strukturen'."
      }
    ];

    rules.forEach((r) => {
      if (r.re.test(text)) corrections.push(r);
    });

    const connectors = ["weil", "obwohl", "deshalb", "trotzdem", "damit", "zwar", "einerseits", "wenn", "dass", "da", "denn", "nämlich", "wegen", "sowohl", "weder"];
    const usedConn = connectors.filter((c) => new RegExp(`\\b${c}\\b`, "i").test(lower));

    // GI Jakarta Rule 1: Comma after salutation -> next word must be lowercase (unless Sie or Noun)
    const salutationUpperMatch = text.match(/^(?:Liebe[r]?|Hallo|Sehr geehrte[r]?)\s+[^\n,]+,\s*\n+\s*([A-ZÄÖÜ][a-zäöüß]+)/);
    if (salutationUpperMatch) {
      const firstWord = salutationUpperMatch[1];
      const allowedCap = new Set(["Sie", "Ihr", "Ihre", "Ihnen", "Ich"]);
      if (firstWord === "Ich" || !allowedCap.has(firstWord)) {
        corrections.push({
          wrong: `Huruf besar '${firstWord}' sesudah koma sapaan`,
          right: `${firstWord.toLowerCase()}... (huruf depan kecil sesudah koma sapaan)`,
          structureWhy: "Aturan resmi ejaan surat Jerman (modul GI Jakarta): karena sapaan diakhiri tanda koma (,), kalimat di baris bawahnya masih lanjutan kalimat sehingga wajib diawali huruf kecil (kecuali kata benda atau sapaan formal 'Sie').",
          wordChoiceWhy: `Contoh benar: 'Liebe Anna, wie geht es dir?' atau 'Sehr geehrte Frau Winter, ich bitte Sie...'`
        });
      }
    }

    // GI Jakarta Rule 2: Repetitive 'Ich ' sentence starters
    const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
    const ichStarters = sentences.filter((s) => /^Ich\b/.test(s)).length;
    if (ichStarters >= 4) {
      corrections.push({
        wrong: `${ichStarters} kalimat diawali kata 'Ich' berturut-turut`,
        right: "Variasikan awal kalimat (Am Wochenende habe ich... / Außerdem möchte ich...)",
        structureWhy: "Tips 'Besser formulieren' GI Jakarta: jika menaruh keterangan waktu atau konektor di posisi 1, kata kerja tetap di posisi 2 diikuti subjek 'ich' (Inversi).",
        wordChoiceWhy: "Teks dengan pembuka kalimat bervariasi mendapat poin Kohärenz & Strukturen jauh lebih tinggi daripada mengulang 'Ich...' di setiap kalimat."
      });
    }

    if (partKey === "aufgabe3" && !/\bsie\b/.test(text)) {
      corrections.push({
        wrong: "Belum memakai sapaan sopan 'Sie'",
        right: "Sehr geehrte(r) ... / Ich bitte Sie ... / Mit freundlichen Grüßen",
        structureWhy: "Kata ganti formal 'Sie' dan kepemilikannya 'Ihr/Ihre' selalu ditulis dengan huruf depan S/I kapital.",
        wordChoiceWhy: "Aufgabe 3 ditujukan kepada pihak resmi (atasan, pengajar, pemilik apartemen), sehingga sapaan akrab 'du' dianggap kurang sopan."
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
      erfuellungNote: `Jumlah kata: ${words} kata (target ideal ${task.minWords}–${task.maxWords} kata).`,
      kohaerenz: koh,
      kohaerenzNote: usedConn.length
        ? `Kata hubung dipakai (${usedConn.length}): ${usedConn.join(", ")}.`
        : "Tambahkan kata hubung B1 seperti weil, deshalb, obwohl, dass agar kalimat mengalir.",
      wortschatz: wor,
      wortschatzNote: corrections.length === 0 ? "Pilihan kata dasar sudah rapi." : `Ada ${corrections.length} catatan pemilihan kata/ejaan di bawah.`,
      strukturen: str,
      strukturenNote: "Pastikan kata kerja berada di ujung setelah weil/dass/obwohl & huruf kapital Nomen.",
      praise: "⚡ Cek Kilat Offline selesai! Untuk bedah penuh tiap kalimat oleh AI Penguji Goethe, ketuk tombol '✨ Nilai Tulisan Saya Sekarang' ya 🌸",
      whatWasSuboptimal: "Pastikan setiap poin pada soal dijawab dengan minimal 1 detail konkret (contoh: sebut bidang pekerjaanmu, alasan spesifik, dan waktu/tempat ajakan bertemu) serta hindari menerjemahkan kata demi kata dari bahasa Indonesia/Inggris.",
      heardTranscript: "",
      pronunciationFeedback: "",
      corrections,
      improvedText: task.sampleAnswer || "",
      vocabToSave: [],
      isOfflineEstimate: true
    };
  }

  function renderAiResultCard(containerEl, resultObj, moduleLabel, addedVocabCount) {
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
      : `🌸 Penilaian Penguji AI Goethe • ${moduleLabel}`;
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

    // Audio Heard Transcript + Pronunciation Evaluation (for Sprechen Voice!)
    if (resultObj.heardTranscript || resultObj.pronunciationFeedback) {
      const audioBox = document.createElement("div");
      audioBox.className = "diagnosis-banner";
      if (resultObj.heardTranscript) {
        const trHead = document.createElement("div");
        trHead.className = "corr-detail-label";
        trHead.textContent = "🎧 Apa yang Didengar Penguji dari Suaramu:";
        const trBody = document.createElement("div");
        trBody.style.fontStyle = "italic";
        trBody.style.marginTop = "3px";
        trBody.textContent = `„${resultObj.heardTranscript}“`;
        audioBox.appendChild(trHead);
        audioBox.appendChild(trBody);
      }
      if (resultObj.pronunciationFeedback) {
        const prHead = document.createElement("div");
        prHead.className = "corr-detail-label";
        prHead.style.marginTop = resultObj.heardTranscript ? "8px" : "0";
        prHead.textContent = "🗣️ Evaluasi Pelafalan (Aussprache), Intonasi & Kelancaran:";
        const prBody = document.createElement("div");
        prBody.style.marginTop = "3px";
        prBody.textContent = resultObj.pronunciationFeedback;
        audioBox.appendChild(prHead);
        audioBox.appendChild(prBody);
      }
      wrap.appendChild(audioBox);
    }

    // What was suboptimal overall
    if (resultObj.whatWasSuboptimal) {
      const diag = document.createElement("div");
      diag.className = "diagnosis-banner";
      const dTitle = document.createElement("div");
      dTitle.className = "corr-detail-label";
      dTitle.textContent = "🧐 Apa yang Masih Kurang Maksimal & Cara Menaikkannya:";
      const dBody = document.createElement("div");
      dBody.style.marginTop = "4px";
      dBody.textContent = resultObj.whatWasSuboptimal;
      diag.appendChild(dTitle);
      diag.appendChild(dBody);
      wrap.appendChild(diag);
    }

    // 4 Criteria Grid
    const grid = document.createElement("div");
    grid.className = "ai-criteria-grid";
    const crits = [
      { name: "Erfüllung (Isi)", val: resultObj.erfuellung, note: resultObj.erfuellungNote },
      { name: "Kohärenz (Alur)", val: resultObj.kohaerenz, note: resultObj.kohaerenzNote },
      { name: "Wortschatz (Kata)", val: resultObj.wortschatz, note: resultObj.wortschatzNote },
      { name: "Strukturen / Lafal", val: resultObj.strukturen, note: resultObj.strukturenNote }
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

    // Deep 4-Layer Sentence Corrections
    if (resultObj.corrections && resultObj.corrections.length > 0) {
      const corrTitle = document.createElement("div");
      corrTitle.style.fontWeight = "800";
      corrTitle.style.fontSize = "0.9rem";
      corrTitle.style.marginTop = "16px";
      corrTitle.textContent = "🔍 Bedah Mendalam: Kenapa Susunan & Katanya Diperbaiki?";
      wrap.appendChild(corrTitle);

      resultObj.corrections.forEach((c) => {
        const item = document.createElement("div");
        item.className = "corr-item";

        const w = document.createElement("div");
        w.className = "corr-wrong";
        w.textContent = "❌ Kalimatmu: " + c.wrong;

        const rRow = document.createElement("div");
        rRow.style.display = "flex";
        rRow.style.justifyContent = "space-between";
        rRow.style.alignItems = "center";
        rRow.style.gap = "8px";
        rRow.style.marginTop = "4px";

        const r = document.createElement("div");
        r.className = "corr-right";
        const rPrefix = document.createElement("span");
        rPrefix.textContent = "✅ Saran B1: ";
        r.appendChild(rPrefix);
        const rInteractive = document.createElement("span");
        renderInteractiveGermanText(rInteractive, c.right);
        r.appendChild(rInteractive);

        const tts = document.createElement("button");
        tts.type = "button";
        tts.className = "tts-btn";
        tts.textContent = "🔊";
        tts.title = "Dengarkan cara baca kalimat ini";
        tts.addEventListener("click", () => speakGerman(c.right));

        rRow.appendChild(r);
        rRow.appendChild(tts);

        item.appendChild(w);
        item.appendChild(rRow);

        if (c.structureWhy) {
          const sBox = document.createElement("div");
          sBox.className = "corr-detail-box";
          const sLbl = document.createElement("span");
          sLbl.className = "corr-detail-label";
          sLbl.textContent = "🧱 Kenapa susunannya begitu: ";
          sBox.appendChild(sLbl);
          sBox.appendChild(document.createTextNode(c.structureWhy));
          item.appendChild(sBox);
        }

        if (c.wordChoiceWhy) {
          const wBox = document.createElement("div");
          wBox.className = "corr-detail-box";
          const wLbl = document.createElement("span");
          wLbl.className = "corr-detail-label";
          wLbl.textContent = "📖 Pilihan kata & artinya: ";
          wBox.appendChild(wLbl);
          wBox.appendChild(document.createTextNode(c.wordChoiceWhy));
          item.appendChild(wBox);
        }

        wrap.appendChild(item);
      });
    }

    // Improved Natural B1 Version + Listen Button
    if (resultObj.improvedText) {
      const impHead = document.createElement("div");
      impHead.style.display = "flex";
      impHead.style.justifyContent = "space-between";
      impHead.style.alignItems = "center";
      impHead.style.marginTop = "16px";

      const impTitle = document.createElement("div");
      impTitle.style.fontWeight = "800";
      impTitle.style.fontSize = "0.88rem";
      impTitle.textContent = resultObj.isOfflineEstimate
        ? "✨ Contoh Jawaban Standar Skor 95+:"
        : "✨ Versi Utuh Alami B1 (Tetap Memakai Ide Ceritamu):";

      const playAllBtn = document.createElement("button");
      playAllBtn.type = "button";
      playAllBtn.className = "tts-btn";
      playAllBtn.textContent = "🔊 Dengarkan";
      playAllBtn.addEventListener("click", () => speakGerman(resultObj.improvedText));

      impHead.appendChild(impTitle);
      impHead.appendChild(playAllBtn);
      wrap.appendChild(impHead);

      const mbox = document.createElement("div");
      mbox.className = "model-box";
      renderInteractiveGermanText(mbox, resultObj.improvedText);
      wrap.appendChild(mbox);
    }

    // Saved Vocab Notification
    if (addedVocabCount > 0) {
      const vBanner = document.createElement("div");
      vBanner.className = "kpi-target-banner";
      vBanner.style.marginTop = "12px";
      vBanner.style.cursor = "pointer";
      vBanner.textContent = `⭐ ${addedVocabCount} kosakata penting dari koreksi ini sudah otomatis disimpan ke menu 📖 Glosarium → 'Dari Koreksiku'! (Ketuk untuk lihat)`;
      vBanner.addEventListener("click", () => {
        switchTab("toolkit");
        activeGlTheme = "custom";
        document.querySelectorAll("[data-gl-theme]").forEach((b) =>
          b.classList.toggle("active", b.getAttribute("data-gl-theme") === "custom")
        );
        renderGlossary();
      });
      wrap.appendChild(vBanner);
    }

    containerEl.appendChild(wrap);
  }

  // =========================================================================
  // LESEN (SET 1 & SET 2 GI JAKARTA) & HÖREN (SET 1 & SET 2 GI JAKARTA)
  // =========================================================================
  const PRACTICE = window.GOETHE_B1_PRACTICE || { lesen: {}, hoeren: {}, lesenSet2: {}, hoerenSet2: {} };

  let activeLesenSet = "lesen";
  let activeLesenPart = "teil1";
  const lesenSelections = {};
  const lesenSubmitted = {};

  function getLesenStateKey() {
    return activeLesenSet === "lesen" ? activeLesenPart : "set2_" + activeLesenPart;
  }

  function getActiveLesenData() {
    const setObj = PRACTICE[activeLesenSet] || PRACTICE.lesen || {};
    return setObj[activeLesenPart];
  }

  function computeAggregateQuizScore(mod) {
    const entries = Object.values(state.quizScores[mod] || {});
    if (entries.length === 0) return null;
    let corr = 0;
    let tot = 0;
    entries.forEach((e) => {
      corr += e.correct;
      tot += e.total;
    });
    return tot > 0 ? Math.round((corr / tot) * 100) : null;
  }

  function renderQuizQuestionList(boxEl, questions, selMap, isGraded, onSelect) {
    boxEl.textContent = "";
    questions.forEach((q) => {
      const card = document.createElement("div");
      card.className = "quiz-q-card";

      const promptDiv = document.createElement("div");
      promptDiv.className = "quiz-q-prompt";
      renderInteractiveGermanText(promptDiv, q.prompt);
      card.appendChild(promptDiv);

      const optList = document.createElement("div");
      optList.className = "quiz-opt-list";

      q.options.forEach((optText, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quiz-opt-btn";

        const chosen = selMap[q.id];
        if (!isGraded) {
          if (chosen === idx) btn.classList.add("selected");
        } else {
          if (idx === q.answer) btn.classList.add("correct");
          else if (chosen === idx && chosen !== q.answer) btn.classList.add("wrong");
        }

        btn.textContent = optText;
        btn.addEventListener("click", () => {
          if (isGraded) return;
          onSelect(q.id, idx);
        });
        optList.appendChild(btn);
      });

      card.appendChild(optList);

      if (isGraded) {
        const exp = document.createElement("div");
        exp.className = "quiz-explain";
        const isRight = selMap[q.id] === q.answer;
        const statusPrefix = document.createElement("strong");
        statusPrefix.style.color = isRight ? "var(--mint-text)" : "var(--coral)";
        statusPrefix.textContent = isRight ? "✅ Tepat! " : "💡 Pembahasan: ";
        exp.appendChild(statusPrefix);
        exp.appendChild(document.createTextNode(q.explanation));
        card.appendChild(exp);
      }

      boxEl.appendChild(card);
    });
  }

  function renderLesen() {
    const data = getActiveLesenData();
    if (!data) return;
    const sKey = getLesenStateKey();

    document.getElementById("lesenPartTitle").textContent = "📖 " + data.title;
    document.getElementById("lesenPartDesc").textContent = data.instruction;
    document.getElementById("lesenTimeBadge").textContent = data.timeHint.replace("Rekomendasi waktu: ", "");
    renderInteractiveGermanText(document.getElementById("lesenPassageTitle"), data.passageTitle);

    const bodyEl = document.getElementById("lesenPassageBody");
    bodyEl.textContent = "";
    data.passage.forEach((para) => {
      const p = document.createElement("p");
      p.className = "passage-para";
      renderInteractiveGermanText(p, para);
      bodyEl.appendChild(p);
    });

    if (!lesenSelections[sKey]) lesenSelections[sKey] = {};
    const selMap = lesenSelections[sKey];
    const isGraded = Boolean(lesenSubmitted[sKey]);

    renderQuizQuestionList(
      document.getElementById("lesenQuestionsBox"),
      data.questions,
      selMap,
      isGraded,
      (qId, idx) => {
        selMap[qId] = idx;
        renderLesen();
      }
    );

    const banner = document.getElementById("lesenScoreBanner");
    if (isGraded) {
      const correctCount = data.questions.filter((q) => selMap[q.id] === q.answer).length;
      const pct = Math.round((correctCount / data.questions.length) * 100);
      banner.style.display = "block";
      banner.textContent = `🌸 Skor Bagian Ini: ${correctCount}/${data.questions.length} benar (${pct}%) — ${
        pct >= 60 ? "Sudah Lulus Standar B1 ✨" : "Pelajari pembahasan di atas lalu coba lagi ya 🌱"
      }`;
    } else {
      banner.style.display = "none";
    }
  }

  document.querySelectorAll("[data-lesen-set]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeLesenSet = btn.getAttribute("data-lesen-set");
      document.querySelectorAll("[data-lesen-set]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderLesen();
    });
  });

  document.querySelectorAll("[data-lesen-part]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeLesenPart = btn.getAttribute("data-lesen-part");
      document.querySelectorAll("[data-lesen-part]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderLesen();
    });
  });

  document.getElementById("checkLesenBtn").addEventListener("click", () => {
    const data = getActiveLesenData();
    const sKey = getLesenStateKey();
    const selMap = lesenSelections[sKey] || {};
    const answered = data.questions.filter((q) => selMap[q.id] !== undefined).length;
    if (answered < data.questions.length) {
      showToast(`Jawab semua soal dulu ya (${answered}/${data.questions.length} terjawab) 🌸`);
      return;
    }
    lesenSubmitted[sKey] = true;
    const correctCount = data.questions.filter((q) => selMap[q.id] === q.answer).length;
    state.quizScores.lesen[sKey] = {
      correct: correctCount,
      total: data.questions.length
    };
    const agg = computeAggregateQuizScore("lesen");
    if (agg !== null) state.scores.lesen = agg;
    saveState();
    renderDashboard();
    renderLesen();
    showToast(`📖 Lesen diperiksa! Benar ${correctCount}/${data.questions.length}`);
  });

  document.getElementById("resetLesenBtn").addEventListener("click", () => {
    const sKey = getLesenStateKey();
    lesenSelections[sKey] = {};
    lesenSubmitted[sKey] = false;
    renderLesen();
  });

  // HÖREN INTERACTIVE MULTI-SPEAKER PLAYER (SET 1 & SET 2 GI JAKARTA)
  let activeHoerenSet = "hoeren";
  let activeHoerenPart = "teil1";
  const hoerenSelections = {};
  const hoerenSubmitted = {};
  const hoerenPlayCounts = {};
  let isHoerenPlaying = false;
  let hoerenStopRequested = false;

  function getHoerenStateKey() {
    return activeHoerenSet === "hoeren" ? activeHoerenPart : "set2_" + activeHoerenPart;
  }

  function getActiveHoerenData() {
    const setObj = PRACTICE[activeHoerenSet] || PRACTICE.hoeren || {};
    return setObj[activeHoerenPart];
  }

  function stopHoerenAudio() {
    hoerenStopRequested = true;
    isHoerenPlaying = false;
    stopAllGermanSpeech();
    const playBtn = document.getElementById("hoerenPlayBtn");
    if (playBtn) playBtn.textContent = "▶ Putar Audio";
    const st = document.getElementById("hoerenSpeakerStatus");
    if (st) st.textContent = "Audio siap diputar.";
  }

  async function speakSegmentAsync(seg) {
    if (hoerenStopRequested) return;
    const rate = seg.gender === "male" ? 0.92 : 0.98;
    const pitch = seg.gender === "male" ? 0.86 : 1.08;
    await speakGermanAsync(seg.text, { rate, pitch });
    if (!hoerenStopRequested) {
      await new Promise((r) => setTimeout(r, 420));
    }
  }

  async function playHoerenExamSequence() {
    const data = getActiveHoerenData();
    if (!data) return;
    const hKey = getHoerenStateKey();

    if (isHoerenPlaying) {
      stopHoerenAudio();
      return;
    }

    const used = hoerenPlayCounts[hKey] || 0;
    const isGraded = Boolean(hoerenSubmitted[hKey]);
    if (!isGraded && used >= data.maxPlays) {
      showToast(`Sesuai aturan ujian Goethe, bagian ini maksimal ${data.maxPlays}x putar! Periksa jawaban dulu untuk putar bebas 🌸`);
      return;
    }

    if (!isGraded) {
      hoerenPlayCounts[hKey] = used + 1;
    }
    updateHoerenPlaysBadge();

    isHoerenPlaying = true;
    hoerenStopRequested = false;
    document.getElementById("hoerenPlayBtn").textContent = "⏸ Sedang Memutar...";

    for (let i = 0; i < data.segments.length; i++) {
      if (hoerenStopRequested) break;
      const seg = data.segments[i];
      document.getElementById("hoerenSpeakerStatus").textContent =
        `🎙️ Sedang berbicara: ${seg.speaker} (${i + 1}/${data.segments.length})`;
      await speakSegmentAsync(seg);
    }

    if (!hoerenStopRequested) {
      isHoerenPlaying = false;
      document.getElementById("hoerenPlayBtn").textContent = "▶ Putar Audio";
      document.getElementById("hoerenSpeakerStatus").textContent =
        "Selesai diputar ✨ Pilih jawabanmu di bawah!";
    }
  }

  function updateHoerenPlaysBadge() {
    const data = getActiveHoerenData();
    if (!data) return;
    const hKey = getHoerenStateKey();
    const badge = document.getElementById("hoerenPlaysBadge");
    if (hoerenSubmitted[hKey]) {
      badge.textContent = "Mode Review Bebas ✨";
      return;
    }
    const left = Math.max(0, data.maxPlays - (hoerenPlayCounts[hKey] || 0));
    badge.textContent = `Sisa putar: ${left}x (Maks ${data.maxPlays}x)`;
    badge.classList.toggle("urgent", left === 0);
  }

  function renderHoeren() {
    stopHoerenAudio();
    const data = getActiveHoerenData();
    if (!data) return;
    const hKey = getHoerenStateKey();

    document.getElementById("hoerenPartTitle").textContent = "🎧 " + data.title;
    document.getElementById("hoerenPartDesc").textContent = data.instruction;
    document.getElementById("hoerenSpeakerStatus").textContent =
      "Baca dulu pertanyaan di bawah sebelum menekan Putar Audio 🌸";
    updateHoerenPlaysBadge();

    if (!hoerenSelections[hKey]) hoerenSelections[hKey] = {};
    const selMap = hoerenSelections[hKey];
    const isGraded = Boolean(hoerenSubmitted[hKey]);

    renderQuizQuestionList(
      document.getElementById("hoerenQuestionsBox"),
      data.questions,
      selMap,
      isGraded,
      (qId, idx) => {
        selMap[qId] = idx;
        renderHoerenQuestionsOnly();
      }
    );

    renderHoerenTranscriptAndBanner();
  }

  function renderHoerenQuestionsOnly() {
    const data = getActiveHoerenData();
    const hKey = getHoerenStateKey();
    const selMap = hoerenSelections[hKey] || {};
    const isGraded = Boolean(hoerenSubmitted[hKey]);
    renderQuizQuestionList(
      document.getElementById("hoerenQuestionsBox"),
      data.questions,
      selMap,
      isGraded,
      (qId, idx) => {
        selMap[qId] = idx;
        renderHoerenQuestionsOnly();
      }
    );
  }

  function renderHoerenTranscriptAndBanner() {
    const data = getActiveHoerenData();
    const hKey = getHoerenStateKey();
    const selMap = hoerenSelections[hKey] || {};
    const isGraded = Boolean(hoerenSubmitted[hKey]);

    const banner = document.getElementById("hoerenScoreBanner");
    const trDetails = document.getElementById("hoerenTranscriptDetails");
    const trBody = document.getElementById("hoerenTranscriptBody");

    if (isGraded) {
      const correctCount = data.questions.filter((q) => selMap[q.id] === q.answer).length;
      const pct = Math.round((correctCount / data.questions.length) * 100);
      banner.style.display = "block";
      banner.textContent = `🌸 Skor Hören Bagian Ini: ${correctCount}/${data.questions.length} benar (${pct}%) — ${
        pct >= 60 ? "Pendengaranmu tajam! ✨" : "Buka transkrip di bawah sambil putar ulang audionya ya 🌱"
      }`;

      trDetails.style.display = "block";
      trBody.textContent = "";
      data.segments.forEach((seg) => {
        const p = document.createElement("p");
        p.className = "passage-para";
        const spk = document.createElement("strong");
        spk.style.color = "var(--accent-strong)";
        spk.textContent = seg.speaker + ": ";
        p.appendChild(spk);
        const spanTxt = document.createElement("span");
        renderInteractiveGermanText(spanTxt, seg.text);
        p.appendChild(spanTxt);
        trBody.appendChild(p);
      });
    } else {
      banner.style.display = "none";
      trDetails.style.display = "none";
      trDetails.open = false;
    }
  }

  document.querySelectorAll("[data-hoeren-set]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeHoerenSet = btn.getAttribute("data-hoeren-set");
      document.querySelectorAll("[data-hoeren-set]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderHoeren();
    });
  });

  document.querySelectorAll("[data-hoeren-part]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeHoerenPart = btn.getAttribute("data-hoeren-part");
      document.querySelectorAll("[data-hoeren-part]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderHoeren();
    });
  });

  document.getElementById("hoerenPlayBtn").addEventListener("click", playHoerenExamSequence);
  document.getElementById("hoerenStopBtn").addEventListener("click", stopHoerenAudio);

  document.getElementById("checkHoerenBtn").addEventListener("click", () => {
    const data = getActiveHoerenData();
    const hKey = getHoerenStateKey();
    const selMap = hoerenSelections[hKey] || {};
    const answered = data.questions.filter((q) => selMap[q.id] !== undefined).length;
    if (answered < data.questions.length) {
      showToast(`Jawab semua nomor dulu ya (${answered}/${data.questions.length} terjawab) 🌸`);
      return;
    }
    stopHoerenAudio();
    hoerenSubmitted[hKey] = true;
    const correctCount = data.questions.filter((q) => selMap[q.id] === q.answer).length;
    state.quizScores.hoeren[hKey] = {
      correct: correctCount,
      total: data.questions.length
    };
    const agg = computeAggregateQuizScore("hoeren");
    if (agg !== null) state.scores.hoeren = agg;
    saveState();
    renderDashboard();
    updateHoerenPlaysBadge();
    renderHoerenQuestionsOnly();
    renderHoerenTranscriptAndBanner();
    showToast(`🎧 Hören diperiksa! Benar ${correctCount}/${data.questions.length} (Transkrip terbuka!)`);
  });

  document.getElementById("resetHoerenBtn").addEventListener("click", () => {
    stopHoerenAudio();
    const hKey = getHoerenStateKey();
    hoerenSelections[hKey] = {};
    hoerenSubmitted[hKey] = false;
    hoerenPlayCounts[hKey] = 0;
    renderHoeren();
  });

  // =========================================================================
  // SPRECHEN MODULE + REAL VOICE RECORDER (MediaRecorder iPad & Android/PC)
  // =========================================================================
  createTimer("spTimer1Display", "spTimer1Start", "spTimer1Reset", 210);
  createTimer("spTimer2Display", "spTimer2Start", "spTimer2Reset", 210);

  const initialDayOffset = Math.max(0, getActiveRoadmapDay().day - 1);
  let activeSpMode = "teil1";
  let activeSpEvalTarget = "exam"; // "exam" or "free"
  let sp1Index = initialDayOffset % DATA.sprechenTeil1.length;
  let sp2Index = initialDayOffset % DATA.sprechenTeil2.length;
  let sp3Index = initialDayOffset % (DATA.sprechenTeil3 ? DATA.sprechenTeil3.length : 1);

  function updateRecorderTopicBanner() {
    const el = document.getElementById("recActiveTopicText");
    if (!el) return;
    if (activeSpEvalTarget === "free") {
      el.textContent = "Cerita Bebas / Ringkasan Podcast Jerman (2–3 menit pakai kalimat sendiri, dinilai kelancaran, lafal & konektor B1).";
      return;
    }
    if (activeSpMode === "teil1") {
      const item = DATA.sprechenTeil1[sp1Index];
      el.textContent = `[Teil 1 Diskusi] ${item.title}`;
    } else if (activeSpMode === "teil2") {
      const item = DATA.sprechenTeil2[sp2Index];
      el.textContent = `[Teil 2 Presentasi 5 Slide] ${item.title}`;
    } else {
      const item = DATA.sprechenTeil3[sp3Index];
      el.textContent = `[Teil 3 Feedback & Q&A] ${item.title} — Berikan pujian positif + 1 Indirekte Frage + jawab pertanyaan Partner (du) & Penguji (Sie)!`;
    }
  }

  function renderSprechen1() {
    const item = DATA.sprechenTeil1[sp1Index];
    renderInteractiveGermanText(document.getElementById("sp1Title"), item.title);
    renderInteractiveGermanText(document.getElementById("sp1Situation"), item.situation);
    const ul = document.getElementById("sp1Points");
    ul.textContent = "";
    item.points.forEach((pt) => {
      const li = document.createElement("li");
      renderInteractiveGermanText(li, pt);
      ul.appendChild(li);
    });
    updateRecorderTopicBanner();
  }

  function renderSprechen2() {
    const item = DATA.sprechenTeil2[sp2Index];
    renderInteractiveGermanText(document.getElementById("sp2Title"), item.title);
    renderInteractiveGermanText(document.getElementById("sp2Prompt"), item.prompt);
    renderInteractiveGermanText(document.getElementById("sp2Hints"), "💡 Ide Bantuan: " + item.hints);
    updateRecorderTopicBanner();
  }

  document.getElementById("sp1NextBtn").addEventListener("click", () => {
    sp1Index = (sp1Index + 1) % DATA.sprechenTeil1.length;
    resetRoleplaySession();
    renderSprechen1();
  });

  // =========================================================================
  // MIA VIRTUAL DIALOGUE PARTNER (PAIR ROLEPLAY FOR SOLO LEARNERS!)
  // =========================================================================
  let rpHistory = []; // { role: "mia" | "user", de: string, id?: string, tip?: string }
  let rpTurnCount = 0;
  let rpRecorder = null;
  let rpRecStream = null;
  let rpRecChunks = [];

  const rpChatLog = document.getElementById("rpChatLog");
  const rpTurnBadge = document.getElementById("rpTurnBadge");
  const rpStartBtn = document.getElementById("rpStartBtn");
  const rpMicReplyBtn = document.getElementById("rpMicReplyBtn");
  const rpFinishGradeBtn = document.getElementById("rpFinishGradeBtn");
  const rpResetBtn = document.getElementById("rpResetBtn");
  const rpTextFallbackWrap = document.getElementById("rpTextFallbackWrap");
  const rpTextReplyInput = document.getElementById("rpTextReplyInput");
  const rpResultBox = document.getElementById("rpResultBox");

  function stopRpStream() {
    if (rpRecStream) {
      rpRecStream.getTracks().forEach((t) => t.stop());
      rpRecStream = null;
    }
  }

  function resetRoleplaySession() {
    if (rpRecorder && rpRecorder.state === "recording") {
      rpRecorder.stop();
    }
    stopRpStream();
    rpHistory = [];
    rpTurnCount = 0;
    rpChatLog.textContent = "";
    rpChatLog.style.display = "none";
    rpResultBox.textContent = "";
    rpTurnBadge.textContent = "Siap Dialog";
    rpStartBtn.style.display = "inline-flex";
    rpMicReplyBtn.style.display = "none";
    rpMicReplyBtn.textContent = "🎙️ Bicara Balas Mia";
    rpMicReplyBtn.disabled = false;
    rpFinishGradeBtn.style.display = "none";
    rpResetBtn.style.display = "none";
    rpTextFallbackWrap.style.display = "none";
  }

  function appendRoleplayBubble(msg) {
    rpChatLog.style.display = "flex";
    const bubble = document.createElement("div");
    bubble.className = "rp-bubble " + (msg.role === "mia" ? "partner" : "user");

    const head = document.createElement("div");
    head.className = "rp-speaker";
    const nameSpan = document.createElement("span");
    nameSpan.textContent = msg.role === "mia" ? "👩‍💼 Mia (Partner Ujian)" : "🌸 Poula (Kamu)";
    head.appendChild(nameSpan);

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "tts-btn";
    playBtn.style.padding = "2px 7px";
    playBtn.style.fontSize = "0.74rem";
    playBtn.textContent = "🔊 Putar";
    playBtn.addEventListener("click", () => speakGerman(msg.de));
    head.appendChild(playBtn);

    bubble.appendChild(head);

    const textDiv = document.createElement("div");
    renderInteractiveGermanText(textDiv, msg.de);
    bubble.appendChild(textDiv);

    if (msg.id && msg.role === "mia") {
      const det = document.createElement("details");
      det.style.marginTop = "5px";
      const sum = document.createElement("summary");
      sum.style.cursor = "pointer";
      sum.style.fontSize = "0.75rem";
      sum.style.color = "var(--text-muted)";
      sum.textContent = "🇮🇩 Intip arti ucapan Mia";
      const idBody = document.createElement("div");
      idBody.style.fontSize = "0.77rem";
      idBody.style.color = "var(--text-muted)";
      idBody.style.marginTop = "2px";
      idBody.textContent = msg.id;
      det.appendChild(sum);
      det.appendChild(idBody);
      bubble.appendChild(det);
    }

    if (msg.tip && msg.role === "user") {
      const tipBox = document.createElement("div");
      tipBox.className = "rp-mini-tip";
      tipBox.textContent = "💡 Catatan Kilat: " + msg.tip;
      bubble.appendChild(tipBox);
    }

    rpChatLog.appendChild(bubble);
    rpChatLog.scrollTop = rpChatLog.scrollHeight;
  }

  function startRoleplayWithMia() {
    resetRoleplaySession();
    const item = DATA.sprechenTeil1[sp1Index];
    const openingDe = `Hallo Poula! Wir müssen ja zusammen planen: ${item.title}. Wollen wir kurz überlegen, wie wir das machen? ${item.points[0]} Was schlägst du vor?`;
    const openingId = `Halo Poula! Kita perlu merencanakan bersama: ${item.title}. Yuk kita pikirkan bagaimana mengaturnya. ${item.points[0]} Apa usulanmu?`;

    const firstMsg = { role: "mia", de: openingDe, id: openingId };
    rpHistory.push(firstMsg);
    appendRoleplayBubble(firstMsg);
    speakGerman(openingDe);

    rpStartBtn.style.display = "none";
    rpMicReplyBtn.style.display = "inline-flex";
    rpFinishGradeBtn.style.display = "inline-flex";
    rpResetBtn.style.display = "inline-flex";
    rpTextFallbackWrap.style.display = "block";
    rpTurnBadge.textContent = "Giliran 1 / 4";
  }

  async function requestMiaNextTurn({ userText, audioBase64, audioMimeType }) {
    const item = DATA.sprechenTeil1[sp1Index];
    const apiKey = getLocalAiKey();

    // Guided fallback if user hasn't activated AI key yet
    if (!apiKey) {
      const nextPtIdx = Math.min(rpTurnCount + 1, item.points.length - 1);
      const isLast = rpTurnCount + 1 >= item.points.length;
      const fallbackDe = isLast
        ? "Super, damit bin ich total einverstanden! Dann machen wir das genau so. Ich freue mich schon darauf!"
        : `Das klingt nach einer guten Idee! Lass uns noch den nächsten Punkt besprechen: ${item.points[nextPtIdx]} Wie wäre dein Vorschlag dazu?`;
      return {
        userTranscript: userText || "(Rekaman suara tersimpan — aktifkan tombol ✨ AI di atas agar Mia bisa mendengar detail kata-katamu!)",
        quickTip: "Aktifkan tombol ✨ AI di pojok kanan atas untuk mendapatkan koreksi langsung setiap giliran 🌸",
        miaReplyDe: fallbackDe,
        miaReplyId: isLast
          ? "Bagus sekali, aku sangat setuju! Kalau begitu kita jalankan persis seperti itu ya."
          : `Kedengarannya ide bagus! Yuk bahas poin berikutnya: ${item.points[nextPtIdx]} Bagaimana usulanmu?`
      };
    }

    const historyTranscript = rpHistory
      .map((h) => `${h.role === "mia" ? "Mia" : "Poula"}: ${h.de}`)
      .join("\n");

    const sys = [
      "Anda berperan sebagai Mia, teman pasangan ujian Goethe-Zertifikat B1 Sprechen Teil 1 (Gemeinsam etwas planen) yang ramah dan alami.",
      `Topik diskusi: ${item.title} — ${item.situation}`,
      `4 Poin yang harus disepakati bersama: ${item.points.map((p, i) => `${i + 1}) ${p}`).join(" | ")}`,
      `Saat ini giliran ke-${rpTurnCount + 1} dari sekitar 4 giliran.`,
      "Tugas Anda:",
      "1. Jika input berupa audio, transkripsikan persis kalimat bahasa Jerman yang diucapkan Poula ke 'userTranscript'. Jika input teks, salin teksnya.",
      "2. Berikan 1 kalimat 'quickTip' (Bahasa Indonesia ramah): apresiasi + koreksi singkat jika ada salah kata/grammar/pelafalan pada ucapan Poula barusan.",
      "3. Buat balasan alami bahasa Jerman level B1 sebagai Mia di 'miaReplyDe' (maksimal 2-3 kalimat pendek agar seperti obrolan nyata):",
      "   - Tanggapi usul Poula dengan hangat (pada giliran ke-1 atau ke-2 boleh sesekali menawar waktu/opsi lain dengan sopan agar Poula berlatih bernegosiasi!).",
      "   - Ajak bahas poin berikutnya dari ke-4 poin di atas yang belum selesai, atau simpulkan kesepakatan jika semua poin sudah terbahas.",
      "4. Sertakan terjemahan Bahasa Indonesia balasan Mia di 'miaReplyId'.",
      "WAJIB balas HANYA dalam JSON murni:",
      "{",
      '  "userTranscript": "...",',
      '  "quickTip": "...",',
      '  "miaReplyDe": "...",',
      '  "miaReplyId": "..."',
      "}"
    ].join("\n");

    const contextPrompt = `Riwayat percakapan sejauh ini:\n${historyTranscript}\n\n${
      audioBase64
        ? "Dengarkan rekaman suara balasan Poula berikut lalu balas sebagai Mia:"
        : `Balasan Poula: "${userText}"`
    }`;

    if (apiKey.startsWith("sk-or-")) {
      const userContent = audioBase64
        ? [
            { type: "text", text: contextPrompt },
            {
              type: "input_audio",
              input_audio: {
                data: audioBase64,
                format: audioMimeType.includes("mp4") ? "mp4" : audioMimeType.includes("wav") ? "wav" : "mp3"
              }
            }
          ]
        : contextPrompt;

      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: [
            { role: "system", content: sys },
            { role: "user", content: userContent }
          ],
          temperature: 0.35
        })
      });
      if (!r.ok) throw new Error("OpenRouter error");
      const d = await r.json();
      return extractJsonBlock(d?.choices?.[0]?.message?.content || "");
    }

    const parts = [{ text: contextPrompt }];
    if (audioBase64) {
      parts.push({
        inlineData: {
          mimeType: audioMimeType || "audio/mp4",
          data: audioBase64
        }
      });
    }

    for (const modelName of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0.35, responseMimeType: "application/json" }
        })
      });
      if (r.ok) {
        const d = await r.json();
        return extractJsonBlock(d?.candidates?.[0]?.content?.parts?.[0]?.text || "");
      }
    }
    throw new Error("Gemini roleplay error");
  }

  async function processUserRoleplayTurn(payload) {
    rpMicReplyBtn.disabled = true;
    rpMicReplyBtn.textContent = "🎧 Mia sedang mendengarkan...";
    try {
      const turnRes = await requestMiaNextTurn(payload);
      rpTurnCount++;

      const uMsg = {
        role: "user",
        de: String(turnRes.userTranscript || payload.userText || "").slice(0, 600),
        tip: String(turnRes.quickTip || "").slice(0, 320)
      };
      rpHistory.push(uMsg);
      appendRoleplayBubble(uMsg);

      const mMsg = {
        role: "mia",
        de: String(turnRes.miaReplyDe || "Super, wie machen wir weiter?").slice(0, 600),
        id: String(turnRes.miaReplyId || "").slice(0, 400)
      };
      rpHistory.push(mMsg);
      appendRoleplayBubble(mMsg);
      speakGerman(mMsg.de);

      rpTurnBadge.textContent = `Giliran ${Math.min(rpTurnCount + 1, 4)} / 4`;
      if (rpTurnCount >= 4) {
        showToast("🎉 Ke-4 giliran sudah lengkap! Klik '🏆 Selesai & Nilai' untuk lihat skor akhirmu!");
      }
    } catch (err) {
      showToast("Gagal menyambung ke Mia. Cek internet atau tombol ✨ AI di atas ya.");
    } finally {
      rpMicReplyBtn.disabled = false;
      rpMicReplyBtn.textContent = "🎙️ Bicara Balas Mia";
    }
  }

  rpStartBtn.addEventListener("click", startRoleplayWithMia);
  rpResetBtn.addEventListener("click", resetRoleplaySession);

  rpMicReplyBtn.addEventListener("click", async () => {
    if (rpRecorder && rpRecorder.state === "recording") {
      rpRecorder.stop();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      showToast("Gunakan kolom ketik di bawah jika browser belum mendukung mikrofon langsung.");
      return;
    }

    try {
      stopAllGermanSpeech();
      rpRecStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeCandidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
      const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      rpRecorder = supportedMime
        ? new MediaRecorder(rpRecStream, { mimeType: supportedMime })
        : new MediaRecorder(rpRecStream);

      rpRecChunks = [];
      rpMicReplyBtn.textContent = "⏹️ Selesai Bicara & Kirim ke Mia";

      rpRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) rpRecChunks.push(ev.data);
      };

      rpRecorder.onstop = async () => {
        const finalMime = (rpRecorder.mimeType || supportedMime || "audio/mp4").split(";")[0];
        stopRpStream();
        if (rpRecChunks.length > 0) {
          const blob = new Blob(rpRecChunks, { type: finalMime });
          const b64 = await blobToBase64(blob);
          await processUserRoleplayTurn({ audioBase64: b64, audioMimeType: finalMime });
        } else {
          rpMicReplyBtn.textContent = "🎙️ Bicara Balas Mia";
        }
      };

      rpRecorder.start(400);
    } catch (_) {
      stopRpStream();
      showToast("Izinkan akses Mikrofon di Safari/iPad dulu ya 🌸");
    }
  });

  document.getElementById("rpSendTextBtn").addEventListener("click", async () => {
    const val = rpTextReplyInput.value.trim();
    if (!val) return;
    rpTextReplyInput.value = "";
    await processUserRoleplayTurn({ userText: val });
  });

  rpFinishGradeBtn.addEventListener("click", async () => {
    const userTurns = rpHistory.filter((h) => h.role === "user");
    if (userTurns.length === 0) {
      showToast("Balas ucapan Mia minimal 1–2 kali dulu sebelum dinilai ya 🌸");
      return;
    }
    if (!getLocalAiKey()) {
      openAiModal(() => rpFinishGradeBtn.click());
      return;
    }

    rpFinishGradeBtn.disabled = true;
    rpFinishGradeBtn.textContent = "⏳ Menilai...";
    try {
      const item = DATA.sprechenTeil1[sp1Index];
      const fullDialogue = rpHistory
        .map((h) => `${h.role === "mia" ? "Partner (Mia)" : "Peserta (Poula)"}: ${h.de}`)
        .join("\n");

      const res = await callGoetheAiExaminer({
        mode: "Sprechen Teil 1 Paarprüfung (Dialog Berpasangan dengan Mia)",
        taskTitle: item.title,
        taskSituation: item.situation,
        taskPoints: item.points,
        studentText: fullDialogue
      });
      state.scores.sprechen = res.totalScore;
      const addedVocab = mergeVocabIntoCustomGlossary(res.vocabToSave);
      saveState();
      renderDashboard();
      renderAiResultCard(rpResultBox, res, "Dialog Sprechen Teil 1", addedVocab);
      showToast(`🏆 Dialog selesai dinilai: ${res.totalScore}/100!`);
    } catch (_) {
      showToast("Gagal menilai dialog. Cek koneksi internet & tombol ✨ AI.");
    } finally {
      rpFinishGradeBtn.disabled = false;
      rpFinishGradeBtn.textContent = "🏆 Selesai & Nilai";
    }
  });

  function renderSprechen3() {
    if (!DATA.sprechenTeil3 || DATA.sprechenTeil3.length === 0) return;
    const item = DATA.sprechenTeil3[sp3Index % DATA.sprechenTeil3.length];
    renderInteractiveGermanText(document.getElementById("sp3Title"), item.title);
    renderInteractiveGermanText(document.getElementById("sp3PartnerText"), item.partnerPresentation);
    renderInteractiveGermanText(document.getElementById("sp3PartnerQ"), item.partnerQuestionToUserDe);
    renderInteractiveGermanText(document.getElementById("sp3ExaminerQ"), item.examinerQuestionDe);
    updateRecorderTopicBanner();
  }

  document.getElementById("sp2NextBtn").addEventListener("click", () => {
    sp2Index = (sp2Index + 1) % DATA.sprechenTeil2.length;
    renderSprechen2();
  });

  document.getElementById("sp3NextBtn").addEventListener("click", () => {
    sp3Index = (sp3Index + 1) % DATA.sprechenTeil3.length;
    stopAllGermanSpeech();
    renderSprechen3();
  });

  document.getElementById("sp3PlayMiaBtn").addEventListener("click", () => {
    const item = DATA.sprechenTeil3[sp3Index % DATA.sprechenTeil3.length];
    speakGerman(item.partnerPresentation);
  });

  document.getElementById("sp3PlayQuestionsBtn").addEventListener("click", async () => {
    const item = DATA.sprechenTeil3[sp3Index % DATA.sprechenTeil3.length];
    await speakGermanAsync(
      `Frage von deiner Partnerin: ${item.partnerQuestionToUserDe} Und Frage von der Prüferin: ${item.examinerQuestionDe}`,
      { rate: 0.95 }
    );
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
      document.getElementById("sprechenTeil3Panel").style.display =
        activeSpMode === "teil3" ? "block" : "none";
      updateRecorderTopicBanner();
    });
  });

  document.querySelectorAll("[data-sp-eval-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSpEvalTarget = btn.getAttribute("data-sp-eval-target");
      document.querySelectorAll("[data-sp-eval-target]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      updateRecorderTopicBanner();
    });
  });

  // Live Audio Recording State
  let mediaRecorder = null;
  let recStream = null;
  let recChunks = [];
  let recSeconds = 0;
  let recTimerId = null;
  let recordedAudioBase64 = null;
  let recordedAudioMime = "";
  let currentAudioUrl = null;

  const recToggleBtn = document.getElementById("recToggleBtn");
  const recDot = document.getElementById("recDot");
  const recTimeLabel = document.getElementById("recTimeLabel");
  const recStatusText = document.getElementById("recStatusText");
  const spAudioPlayer = document.getElementById("spAudioPlayer");
  const gradeAudioBtn = document.getElementById("gradeSprechenAudioBtn");

  function formatRecSec(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function stopMicStream() {
    if (recStream) {
      recStream.getTracks().forEach((t) => t.stop());
      recStream = null;
    }
    if (recTimerId) {
      clearInterval(recTimerId);
      recTimerId = null;
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = String(reader.result || "");
        const commaIdx = dataUrl.indexOf(",");
        resolve(commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function setReadyAudioBlob(blob, mimeHint) {
    if (blob.size > 18 * 1024 * 1024) {
      showToast("Ukuran audio terlalu besar (maksimal ~5 menit).");
      return;
    }
    const cleanMime = (mimeHint || blob.type || "audio/mp4").split(";")[0].trim() || "audio/mp4";
    recordedAudioMime = cleanMime;
    recordedAudioBase64 = await blobToBase64(blob);

    if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = URL.createObjectURL(blob);
    spAudioPlayer.src = currentAudioUrl;
    spAudioPlayer.style.display = "block";
    gradeAudioBtn.disabled = false;
    recStatusText.textContent = "Rekaman siap dinilai AI ✨";
  }

  recToggleBtn.addEventListener("click", async () => {
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder.stop();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      showToast("Browser belum mendukung rekam langsung; gunakan tombol 📂 Pilih Audio ya.");
      return;
    }

    try {
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeCandidates = [
        "audio/mp4",
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus"
      ];
      const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      mediaRecorder = supportedMime
        ? new MediaRecorder(recStream, { mimeType: supportedMime })
        : new MediaRecorder(recStream);

      recChunks = [];
      recSeconds = 0;
      recTimeLabel.textContent = "00:00";
      recDot.classList.add("recording");
      recStatusText.textContent = "Sedang merekam suaramu...";
      recToggleBtn.textContent = "⏹️ Selesai Rekam";

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
      };

      mediaRecorder.onstop = async () => {
        const finalMime = mediaRecorder.mimeType || supportedMime || "audio/mp4";
        stopMicStream();
        recDot.classList.remove("recording");
        recToggleBtn.textContent = "🎙️ Rekam Ulang";
        if (recChunks.length > 0) {
          const blob = new Blob(recChunks, { type: finalMime });
          await setReadyAudioBlob(blob, finalMime);
          showToast("🎙️ Rekaman selesai! Klik tombol hijau untuk dinilai AI 🌸");
        }
      };

      mediaRecorder.start(400);
      recTimerId = setInterval(() => {
        recSeconds++;
        recTimeLabel.textContent = formatRecSec(recSeconds);
        if (recSeconds >= 270 && mediaRecorder.state === "recording") {
          mediaRecorder.stop();
        }
      }, 1000);
    } catch (err) {
      stopMicStream();
      showToast("Izinkan akses Mikrofon di Safari/iPad dulu ya, atau pakai 📂 Pilih Audio.");
    }
  });

  document.getElementById("audioUploadInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    await setReadyAudioBlob(file, file.type || "audio/mp4");
    recTimeLabel.textContent = "Audio";
    showToast("📂 File rekaman siap didengar Penguji AI!");
    e.target.value = "";
  });

  document.getElementById("clearSpAudioBtn").addEventListener("click", () => {
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder.stop();
    }
    stopMicStream();
    recordedAudioBase64 = null;
    recordedAudioMime = "";
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
    spAudioPlayer.removeAttribute("src");
    spAudioPlayer.style.display = "none";
    gradeAudioBtn.disabled = true;
    recTimeLabel.textContent = "00:00";
    recStatusText.textContent = "Siap merekam";
    recToggleBtn.textContent = "🎙️ Mulai Rekam Suara";
    document.getElementById("spAiResultBox").textContent = "";
  });

  function buildCurrentSprechenTaskMeta() {
    if (activeSpEvalTarget === "free") {
      return {
        mode: "Sprechen Freies Erzählen (Cerita Bebas / Podcast)",
        taskTitle: "Cerita Bebas / Podcast Jerman",
        taskSituation: "Peserta menceritakan kembali topik podcast Jerman atau pengalaman sehari-hari secara bebas selama 1-3 menit untuk melatih kelancaran B1.",
        taskPoints: ["Ceritakan isi/topik dengan runtut", "Gunakan kata hubung B1 (weil, obwohl, deshalb, dass)", "Pelafalan & intonasi jelas"]
      };
    }
    if (activeSpMode === "teil1") {
      const item = DATA.sprechenTeil1[sp1Index];
      return {
        mode: "Sprechen Teil 1 (Gemeinsam planen)",
        taskTitle: item.title,
        taskSituation: item.situation,
        taskPoints: item.points
      };
    }
    if (activeSpMode === "teil3") {
      const item = DATA.sprechenTeil3[sp3Index % DATA.sprechenTeil3.length];
      return {
        mode: "Sprechen Teil 3 (Rückmeldung geben, Indirekte Frage stellen & auf Fragen reagieren)",
        taskTitle: item.title,
        taskSituation: `Presentasi Partner: "${item.partnerPresentation}" | Pertanyaan Partner (du): "${item.partnerQuestionToUserDe}" | Pertanyaan Penguji (Sie): "${item.examinerQuestionDe}"`,
        taskPoints: [
          "Berikan pujian/Rückmeldung positif atas presentasi partner (du-Form)",
          "Ajukan 1 pertanyaan relevan (diutamakan Indirekte Frage seperti Kannst du mir sagen, ob/warum...)",
          "Jawab pertanyaan dari Partner (du-Form) & dari Penguji (wajib sopan Sie-Form!)"
        ]
      };
    }
    const item = DATA.sprechenTeil2[sp2Index];
    return {
      mode: "Sprechen Teil 2 (Präsentation 5 Slide)",
      taskTitle: item.title,
      taskSituation: item.prompt,
      taskPoints: ["Einleitung", "Persönliche Erfahrung", "Situation im Heimatland", "Vor- und Nachteile + Meinung", "Abschluss"]
    };
  }

  async function triggerSprechenAudioGrade() {
    if (!recordedAudioBase64) {
      showToast("Rekam suaramu dulu sebelum dikirim ke Penguji AI ya 🌸");
      return;
    }
    if (!getLocalAiKey()) {
      openAiModal(triggerSprechenAudioGrade);
      return;
    }

    const box = document.getElementById("spAiResultBox");
    gradeAudioBtn.disabled = true;
    gradeAudioBtn.textContent = "🎧 Penguji AI sedang mendengarkan suaramu...";

    try {
      const meta = buildCurrentSprechenTaskMeta();
      const res = await callGoetheAiExaminer({
        ...meta,
        audioBase64: recordedAudioBase64,
        audioMimeType: recordedAudioMime
      });

      state.scores.sprechen = res.totalScore;
      const addedVocab = mergeVocabIntoCustomGlossary(res.vocabToSave);
      saveState();
      renderDashboard();
      renderAiResultCard(box, res, "Sprechen (Audio Asli)", addedVocab);
      showToast(`🌸 Rekaman suaramu selesai dinilai: ${res.totalScore}/100!`);
    } catch (err) {
      showToast("Gagal memproses audio. Pastikan internet lancar & kunci Gemini AI aktif.");
    } finally {
      gradeAudioBtn.disabled = false;
      gradeAudioBtn.textContent = "✨ Kirim Rekaman Suara untuk Dinilai AI";
    }
  }

  gradeAudioBtn.addEventListener("click", triggerSprechenAudioGrade);

  // Optional Text Transcript Sprechen Grading
  const spEditor = document.getElementById("spTranscriptEditor");
  spEditor.value = state.drafts.sprechen || "";
  spEditor.addEventListener("input", () => {
    state.drafts.sprechen = spEditor.value;
    saveState();
  });

  async function triggerSprechenTextGrade() {
    const text = spEditor.value.trim();
    if (!text) {
      showToast("Isi dulu transkrip teksnya atau gunakan tombol Rekam Suara di atas 🌸");
      return;
    }
    if (!getLocalAiKey()) {
      openAiModal(triggerSprechenTextGrade);
      return;
    }
    const btn = document.getElementById("gradeSprechenAiBtn");
    const box = document.getElementById("spAiResultBox");
    btn.disabled = true;
    btn.textContent = "⏳ Sedang dinilai Penguji AI...";

    try {
      const meta = buildCurrentSprechenTaskMeta();
      const res = await callGoetheAiExaminer({
        ...meta,
        studentText: text
      });
      state.scores.sprechen = res.totalScore;
      const addedVocab = mergeVocabIntoCustomGlossary(res.vocabToSave);
      saveState();
      renderDashboard();
      renderAiResultCard(box, res, "Sprechen", addedVocab);
      showToast(`🌸 Skor Sprechen kamu: ${res.totalScore}/100!`);
    } catch (err) {
      showToast("Gagal menilai. Cek koneksi internet atau kode API Key di tombol ✨ AI.");
    } finally {
      btn.disabled = false;
      btn.textContent = "✨ Nilai Transkrip Teks Ini";
    }
  }

  document.getElementById("gradeSprechenAiBtn").addEventListener("click", triggerSprechenTextGrade);

  document.getElementById("saveSprechenScoreBtn").addEventListener("click", () => {
    let total = 0;
    document.querySelectorAll(".sp-rubric-cb:checked").forEach((cb) => {
      total += Number(cb.value) || 0;
    });
    state.scores.sprechen = clamp(total, 0, 100);
    saveState();
    renderDashboard();
    showToast(`🌸 Estimasi Sprechen tersimpan: ${state.scores.sprechen}/100`);
  });

  // =========================================================================
  // SCHREIBEN MODULE (Auto-rotates default prompt each day + manual dice button)
  // =========================================================================
  const schTimer = createTimer("schTimerDisplay", "schTimerStart", "schTimerReset", 1200);
  let activeSchPart = "aufgabe1";
  let schIndices = {
    aufgabe1: initialDayOffset % DATA.schreibenTasks.aufgabe1.length,
    aufgabe2: initialDayOffset % DATA.schreibenTasks.aufgabe2.length,
    aufgabe3: initialDayOffset % DATA.schreibenTasks.aufgabe3.length
  };

  function getCurrentSchTask() {
    const list = DATA.schreibenTasks[activeSchPart];
    return list[schIndices[activeSchPart] % list.length];
  }

  function countWords(str) {
    const trimmed = String(str || "").trim();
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

    renderInteractiveGermanText(document.getElementById("schSituation"), task.situation);
    const ul = document.getElementById("schPoints");
    ul.textContent = "";
    task.points.forEach((p) => {
      const li = document.createElement("li");
      renderInteractiveGermanText(li, p);
      ul.appendChild(li);
    });

    const sampleDetails = document.getElementById("schSampleDetails");
    sampleDetails.open = false;
    renderInteractiveGermanText(document.getElementById("schSampleBox"), task.sampleAnswer || "");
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
    btn.textContent = "⏳ Membedah pilihan kata & strukturmu...";

    try {
      const res = await callGoetheAiExaminer({
        mode: "Schreiben",
        taskTitle: task.title,
        taskSituation: task.situation,
        taskPoints: task.points,
        studentText: answer
      });
      state.scores.schreiben = res.totalScore;
      state.aiHistory.unshift({
        date: getTodayLocalISO(),
        title: task.title,
        score: res.totalScore,
        words: countWords(answer)
      });
      state.aiHistory = state.aiHistory.slice(0, 10);
      const addedVocab = mergeVocabIntoCustomGlossary(res.vocabToSave);
      saveState();
      renderDashboard();
      renderSchreibenHistory();
      renderAiResultCard(box, res, task.title, addedVocab);
      showToast(`💕 Selesai dibedah! Skor kamu: ${res.totalScore}/100`);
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
    renderAiResultCard(box, res, task.title, 0);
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

  // =========================================================================
  // INTERACTIVE GLOSSARY + FLASHCARDS + TRYOUT CALCULATOR
  // =========================================================================
  let activeGlTheme = "all";

  const themeNames = {
    custom: "⭐ Dari Koreksiku",
    jebakan: "⚠️ Jebakan Kata Mirip",
    arbeit: "💼 Kerja & Karier",
    alltag: "🏠 Keseharian & Tempat Tinggal",
    umwelt: "🌿 Lingkungan & Kesehatan",
    meinung: "💬 Opini & Diskusi"
  };

  function renderGlossary() {
    const query = (document.getElementById("glossarySearchInput").value || "").trim().toLowerCase();
    const container = document.getElementById("glossaryListContainer");
    const countSpan = document.getElementById("customGlCount");
    if (countSpan) countSpan.textContent = String(state.customGlossary.length);

    container.textContent = "";

    const combined = [...state.customGlossary, ...(DATA.glossary || [])];
    const filtered = combined.filter((item) => {
      if (activeGlTheme !== "all" && item.theme !== activeGlTheme) return false;
      if (!query) return true;
      return (
        item.word.toLowerCase().includes(query) ||
        item.meaning.toLowerCase().includes(query) ||
        item.usage.toLowerCase().includes(query) ||
        item.example.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "card";
      empty.style.textAlign = "center";
      empty.textContent =
        activeGlTheme === "custom"
          ? "Belum ada kosakata dari koreksi AI. Yuk coba nilai 1 latihan di menu Schreiben atau Sprechen, nanti kata-kata barunya otomatis masuk ke sini! 🌸"
          : "Kata yang dicari belum ditemukan. Coba kata kunci lain ya 🌸";
      container.appendChild(empty);
      return;
    }

    filtered.forEach((g) => {
      const card = document.createElement("div");
      card.className = "glossary-card";

      const head = document.createElement("div");
      head.className = "gl-header";

      const left = document.createElement("div");
      const tag = document.createElement("span");
      tag.className = "task-tag";
      tag.textContent = themeNames[g.theme] || "B1 Wortschatz";

      const w = document.createElement("div");
      w.className = "gl-word";
      w.textContent = g.word;

      const m = document.createElement("div");
      m.className = "gl-meaning";
      m.textContent = "🇮🇩 Arti: " + g.meaning;

      left.appendChild(tag);
      left.appendChild(w);
      left.appendChild(m);

      const tts = document.createElement("button");
      tts.type = "button";
      tts.className = "tts-btn";
      tts.textContent = "🔊 Lafal";
      tts.addEventListener("click", () => speakGerman(g.word));

      head.appendChild(left);
      head.appendChild(tts);
      card.appendChild(head);

      const usage = document.createElement("div");
      usage.className = "gl-usage";
      const uBold = document.createElement("strong");
      uBold.textContent = "💡 Kapan & Cara Pakai yang Tepat: ";
      usage.appendChild(uBold);
      usage.appendChild(document.createTextNode(g.usage));
      card.appendChild(usage);

      if (g.example) {
        const exWrap = document.createElement("div");
        exWrap.className = "gl-example";

        const exRow = document.createElement("div");
        exRow.style.display = "flex";
        exRow.style.justifyContent = "space-between";
        exRow.style.alignItems = "center";
        exRow.style.gap = "8px";

        const exDe = document.createElement("span");
        exDe.style.fontWeight = "600";
        renderInteractiveGermanText(exDe, "„" + g.example + "“");

        const exPlay = document.createElement("button");
        exPlay.type = "button";
        exPlay.className = "tts-btn";
        exPlay.style.padding = "3px 8px";
        exPlay.textContent = "🔊";
        exPlay.title = "Dengarkan contoh kalimat";
        exPlay.addEventListener("click", () => speakGerman(g.example));

        exRow.appendChild(exDe);
        exRow.appendChild(exPlay);
        exWrap.appendChild(exRow);

        if (g.exampleId) {
          const exId = document.createElement("div");
          exId.className = "gl-example-id";
          exId.textContent = "→ " + g.exampleId;
          exWrap.appendChild(exId);
        }
        card.appendChild(exWrap);
      }

      container.appendChild(card);
    });
  }

  document.getElementById("glossarySearchInput").addEventListener("input", renderGlossary);

  document.querySelectorAll("[data-gl-theme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeGlTheme = btn.getAttribute("data-gl-theme");
      document.querySelectorAll("[data-gl-theme]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderGlossary();
    });
  });

  // Flashcards
  let quizMode = false;

  function renderFlashcards() {
    const cat = document.getElementById("fcCategorySelect").value;
    const container = document.getElementById("flashcardContainer");
    container.textContent = "";

    const items = DATA.flashcards.filter((f) => cat === "all" || f.cat === cat);
    items.forEach((fc) => {
      const card = document.createElement("div");
      card.className = "flashcard" + (quizMode ? " quiz-hidden" : "");

      const topRow = document.createElement("div");
      topRow.style.display = "flex";
      topRow.style.justifyContent = "space-between";
      topRow.style.alignItems = "flex-start";
      topRow.style.gap = "8px";

      const de = document.createElement("div");
      de.className = "fc-de";
      de.textContent = fc.de;

      const tts = document.createElement("button");
      tts.type = "button";
      tts.className = "tts-btn";
      tts.textContent = "🔊";
      tts.addEventListener("click", (ev) => {
        ev.stopPropagation();
        speakGerman(fc.ex);
      });

      topRow.appendChild(de);
      topRow.appendChild(tts);

      const id = document.createElement("div");
      id.className = "fc-id";
      id.textContent = "🌸 " + fc.id;

      const ex = document.createElement("div");
      ex.className = "fc-example";
      const exPref = document.createElement("span");
      exPref.textContent = "💬 Contoh: ";
      ex.appendChild(exPref);
      const exBody = document.createElement("span");
      renderInteractiveGermanText(exBody, fc.ex);
      ex.appendChild(exBody);

      card.appendChild(topRow);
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

  function renderGiStrategies() {
    const container = document.getElementById("giStrategyContainer");
    if (!container || !Array.isArray(DATA.giStrategyGuide)) return;
    container.textContent = "";

    DATA.giStrategyGuide.forEach((sec) => {
      const card = document.createElement("div");
      card.className = "card";

      const tag = document.createElement("span");
      tag.className = "task-tag";
      tag.textContent = sec.badge;

      const title = document.createElement("h3");
      title.className = "section-title";
      title.style.marginTop = "4px";
      title.textContent = sec.title;

      const ul = document.createElement("ul");
      ul.className = "guide-points";
      ul.style.marginTop = "8px";
      sec.items.forEach((pt) => {
        const li = document.createElement("li");
        li.style.marginBottom = "7px";
        li.textContent = pt;
        ul.appendChild(li);
      });

      card.appendChild(tag);
      card.appendChild(title);
      card.appendChild(ul);
      container.appendChild(card);
    });
  }

  document.querySelectorAll("[data-toolkit-sub]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sub = btn.getAttribute("data-toolkit-sub");
      document.querySelectorAll("[data-toolkit-sub]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      document.getElementById("toolkitGlossaryPanel").style.display =
        sub === "glossary" ? "block" : "none";
      const stPanel = document.getElementById("toolkitStrategyPanel");
      if (stPanel) stPanel.style.display = sub === "strategy" ? "block" : "none";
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
        renderGlossary();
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

  // Make static slide Redemittel phrases interactive too
  document.querySelectorAll(".slide-step-phrase").forEach((el) => {
    renderInteractiveGermanText(el, el.textContent);
  });

  // Initial Boot
  applyTheme();
  updateAiStatusDot();
  updateCountdown();
  renderDashboard();
  renderLesen();
  renderHoeren();
  renderRoadmap();
  renderSprechen1();
  renderSprechen2();
  renderSprechen3();
  renderSchreiben();
  renderGlossary();
  renderGiStrategies();
  renderFlashcards();
  populateTryoutInputs();
})();
