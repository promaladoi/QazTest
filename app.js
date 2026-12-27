/* ===================== SUPABASE CONFIG ===================== */
const SUPABASE_URL = 'https://runaytgnwkqnuravqijr.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_q7Is1XC-heoNZLu5vcsA7w_Z0FFG0Wp';

const supabaseClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const PIN_KEY = 'qaztest_adminpin_v2';
const DEFAULT_PIN = 'admin2024';
const IMPORT_CHUNK_SIZE = 200;

/* ===================== STATE ===================== */
let store = { subjects: [], tests: [], questions: [] };
let currentSubject = null;
let currentTest = null;
let adminAuthed = false;
let editingQuestionId = null;
let quizState = { questions: [], index: 0, answers: [], score: 0 };
let toastTimer = null;

/* ===================== INIT & THEME ===================== */
document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(localStorage.getItem('theme') === 'light' ? 'light' : 'dark');
  setMood('home');
  initDynamicBackground();
  setupCardTilt();
  setupAdminTabs();
  setupFileDrop();
  setupKeyboardShortcuts();
  resetQuestionForm();

  if (!supabaseClient) {
    renderErrorState('Supabase кітапханасы жүктелмеді. Интернет байланысын тексеріңіз.');
    toast('Supabase жүктелмеді', 'bad');
    return;
  }

  renderLoadingState();
  await fetchDatabase();
  renderSubjects();
});

function applyTheme(theme) {
  const isLight = theme === 'light';
  document.body.classList.toggle('light', isLight);
  const toggleBtn = document.getElementById('theme-toggle');
  if (toggleBtn) toggleBtn.textContent = isLight ? '☀️' : '🌙';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isLight ? '#f1f5f9' : '#0b0f19');
}

document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = document.body.classList.contains('light') ? 'dark' : 'light';
  localStorage.setItem('theme', next);
  applyTheme(next);
});

/* ===================== HELPERS ===================== */
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show ${type}`.trim();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = `toast ${type}`.trim();
  }, 2600);
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

function cleanOptionsList(options) {
  if (!Array.isArray(options) || options.length < 2) return Array.isArray(options) ? options : [];
  const latin = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const cyrillic = ['А', 'В', 'С', 'Д', 'Е', 'Ж', 'З', 'И'];

  const isPunctPrefixed = (opt, i) => {
    const letters = [latin[i], cyrillic[i]].filter(Boolean).join('');
    if (!letters) return false;
    return new RegExp(`^[${letters}][.)]\\s+`, 'i').test(String(opt ?? '').trim());
  };

  if (options.every(isPunctPrefixed)) {
    return options.map((opt, i) => {
      const letters = [latin[i], cyrillic[i]].filter(Boolean).join('');
      return String(opt ?? '').trim().replace(new RegExp(`^[${letters}][.)]\\s+`, 'i'), '');
    });
  }

  const isGluedLetterPrefixed = (opt, i) => {
    const letters = [latin[i], cyrillic[i]].filter(Boolean).join('');
    if (!letters) return false;
    return new RegExp(`^[${letters}](?=[A-ZА-ЯЁӘҒҚҢӨҰҮҺІa-zа-яёәғқңөұүһі0-9"«(])`).test(String(opt ?? '').trim());
  };

  if (options.every(isGluedLetterPrefixed)) {
    return options.map((opt, i) => {
      const letters = [latin[i], cyrillic[i]].filter(Boolean).join('');
      return String(opt ?? '').trim().replace(new RegExp(`^[${letters}]`), '').trim();
    });
  }

  return options.map(opt => String(opt ?? ''));
}

function safeOption(q, idx) {
  if (!q || !Array.isArray(q.options)) return '—';
  const cleaned = cleanOptionsList(q.options);
  return cleaned[idx] !== undefined ? String(cleaned[idx]) : '—';
}

function getQuestionsByTest(testId) {
  return store.questions.filter(q => Number(q.test_id) === Number(testId));
}

function getTestsBySubject(subjectId) {
  return store.tests.filter(t => Number(t.subject_id) === Number(subjectId));
}

function getSubject(id) {
  return store.subjects.find(s => Number(s.id) === Number(id));
}

function getTest(id) {
  return store.tests.find(t => Number(t.id) === Number(id));
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function setImportStatus(msg, type = '') {
  const el = document.getElementById('import-status');
  if (!el) return;
  if (!msg) {
    el.className = 'import-status hidden';
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.className = `import-status ${type}`.trim();
}

/* ===================== PIN HASH ===================== */
async function hashPin(pin) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0;
  for (let i = 0; i < pin.length; i++) {
    h = ((h << 5) - h) + pin.charCodeAt(i);
    h |= 0;
  }
  return 'fb_' + Math.abs(h).toString(16);
}

async function getStoredPinHash() {
  let h = localStorage.getItem(PIN_KEY);
  if (!h) {
    h = await hashPin(DEFAULT_PIN);
    localStorage.setItem(PIN_KEY, h);
  }
  return h;
}

async function verifyPin(pin) {
  return (await getStoredPinHash()) === (await hashPin(pin));
}

async function setNewPin(pin) {
  localStorage.setItem(PIN_KEY, await hashPin(pin));
}

/* ===================== DATABASE ===================== */
function renderLoadingState() {
  const grid = document.getElementById('subjects-grid');
  grid.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
}

function renderErrorState(message) {
  const grid = document.getElementById('subjects-grid');
  grid.innerHTML = `
    <div class="empty-state glass">
      <div class="big">⚠️</div>
      <p>${escapeHtml(message)}</p>
      <button class="btn primary" style="margin-top:14px" type="button" onclick="retryLoad()">↻ Қайта жүктеу</button>
    </div>`;
}

async function retryLoad() {
  if (!supabaseClient) return;
  renderLoadingState();
  const ok = await fetchDatabase();
  if (ok) renderSubjects();
}

// Supabase бір сұраныста әдетте 1000 жолдан артық бермейді, сондықтан бөліп оқимыз
async function fetchAllRows(table) {
  const rows = [];
  for (;;) {
    const { data, error } = await supabaseClient.from(table).select('*')
      .order('created_at').order('id')
      .range(rows.length, rows.length + 999);
    if (error) return { data: null, error };
    if (!data.length) return { data: rows, error: null };
    rows.push(...data);
  }
}

async function fetchDatabase() {
  if (!supabaseClient) return false;
  try {
    const [s, t, q] = await Promise.all([
      supabaseClient.from('subjects').select('*').order('created_at'),
      supabaseClient.from('tests').select('*').order('created_at'),
      fetchAllRows('questions')
    ]);
    if (s.error) throw s.error;
    if (t.error) throw t.error;
    if (q.error) throw q.error;
    store.subjects = s.data || [];
    store.tests = t.data || [];
    store.questions = q.data || [];
    return true;
  } catch (err) {
    console.error('Supabase fetch error:', err);
    renderErrorState('Деректерді жүктеу қатесі: ' + (err.message || err));
    toast('Деректерді жүктеу қатесі', 'bad');
    return false;
  }
}

async function refreshDatabase(notify = false) {
  const ok = await fetchDatabase();
  if (ok) {
    renderSubjects();
    if (adminAuthed) refreshAdminUI();
    if (notify) toast('Деректер жаңартылды', 'ok');
  }
}

async function insertQuestionsInChunks(rows) {
  for (let i = 0; i < rows.length; i += IMPORT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + IMPORT_CHUNK_SIZE);
    const { error } = await supabaseClient.from('questions').insert(chunk);
    if (error) return error;
  }
  return null;
}

function setMood(mood) {
  document.body.setAttribute('data-mood', mood || 'home');
}

function subjectMood(id) {
  return `subject-${Math.abs(Number(id) || 0) % 5}`;
}

function flashBackground(type) {
  const el = document.getElementById('bg-pulse');
  if (!el) return;
  el.className = 'bg-pulse';
  void el.offsetWidth;
  el.className = `bg-pulse ${type === 'ok' ? 'flash-ok' : 'flash-bad'}`;
}

function animateNumber(el, target, suffix = '', duration = 700) {
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || target <= 0) {
    el.textContent = `${target}${suffix}`;
    return;
  }
  const start = performance.now();
  function step(now) {
    const p = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = `${Math.round(target * eased)}${suffix}`;
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function initDynamicBackground() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isFinePointer = window.matchMedia('(pointer: fine)').matches;
  const spotlight = document.getElementById('bg-spotlight');

  if (!reduced && isFinePointer && spotlight) {
    document.addEventListener('pointermove', e => {
      spotlight.style.setProperty('--spot-x', `${e.clientX}px`);
      spotlight.style.setProperty('--spot-y', `${e.clientY}px`);
      spotlight.classList.add('active');
    }, { passive: true });
    document.addEventListener('pointerleave', () => spotlight.classList.remove('active'));
  }

  const canvas = document.getElementById('bg-canvas');
  if (!canvas || reduced) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let w = 0, h = 0, dpr = 1, rafId = null;
  let mouse = { x: -9999, y: -9999, active: false };
  let particles = [];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = w < 640 ? 24 : Math.min(54, Math.floor((w * h) / 24000));
    if (particles.length !== count) {
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.34,
        vy: (Math.random() - 0.5) * 0.34,
        r: Math.random() * 1.6 + 0.9
      }));
    }
  }

  if (isFinePointer) {
    document.addEventListener('pointermove', e => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
    }, { passive: true });
    document.addEventListener('pointerleave', () => { mouse.active = false; });
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const isLight = document.body.classList.contains('light');
    const dotColor = isLight ? '79, 70, 229' : '165, 180, 252';
    const lineColor = isLight ? '99, 102, 241' : '129, 140, 248';
    const maxDist = w < 640 ? 105 : 138;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < -10) p.x = w + 10;
      if (p.x > w + 10) p.x = -10;
      if (p.y < -10) p.y = h + 10;
      if (p.y > h + 10) p.y = -10;

      if (mouse.active) {
        const dx = mouse.x - p.x;
        const dy = mouse.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0 && dist < 170) {
          p.x += (dx / dist) * 0.25;
          p.y += (dy / dist) * 0.25;
        }
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${dotColor}, ${isLight ? 0.38 : 0.45})`;
      ctx.fill();

      for (let j = i + 1; j < particles.length; j++) {
        const p2 = particles[j];
        const dx = p.x - p2.x;
        const dy = p.y - p2.y;
        const dist = Math.hypot(dx, dy);
        if (dist < maxDist) {
          const alpha = (1 - dist / maxDist) * (isLight ? 0.16 : 0.2);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = `rgba(${lineColor}, ${alpha})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    rafId = requestAnimationFrame(draw);
  }

  resize();
  draw();
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!document.hidden && !rafId) {
      draw();
    }
  });
}

function setupCardTilt() {
  if (!window.matchMedia('(pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let activeCard = null;
  document.addEventListener('pointermove', e => {
    const card = e.target.closest('.subject-card, .mode-card');
    if (activeCard && activeCard !== card) {
      activeCard.style.setProperty('--rx', '0deg');
      activeCard.style.setProperty('--ry', '0deg');
      activeCard = null;
    }
    if (!card) return;
    activeCard = card;
    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const px = x / rect.width;
    const py = y / rect.height;
    card.style.setProperty('--mx', `${x}px`);
    card.style.setProperty('--my', `${y}px`);
    card.style.setProperty('--rx', `${(0.5 - py) * 7}deg`);
    card.style.setProperty('--ry', `${(px - 0.5) * 7}deg`);
  }, { passive: true });
}

/* ===================== NAVIGATION ===================== */
function showSection(id) {
  document.querySelectorAll('#user-view .view').forEach(v => v.classList.add('hidden'));
  const target = document.getElementById(id);
  if (target) target.classList.remove('hidden');
  if (id === 'sec-home') setMood('home');
  else if (id === 'sec-study') setMood('study');
  else if ((id === 'sec-tests' || id === 'sec-mode' || id === 'sec-quiz') && currentSubject) {
    setMood(subjectMood(currentSubject.id));
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function goHome() {
  if (!document.getElementById('admin-view').classList.contains('hidden')) {
    closeAdmin();
    return;
  }
  renderSubjects();
  showSection('sec-home');
}

function renderSubjects() {
  const grid = document.getElementById('subjects-grid');
  if (!store.subjects.length) {
    grid.innerHTML = `
      <div class="empty-state glass">
        <div class="big">📚</div>
        <p>Әзірге пәндер қосылмаған.</p>
      </div>`;
    return;
  }
  grid.innerHTML = store.subjects.map((s, idx) => {
    const tests = getTestsBySubject(s.id);
    const qTotal = tests.reduce((sum, t) => sum + getQuestionsByTest(t.id).length, 0);
    return `
      <div class="subject-card glass" style="--i:${idx}" role="button" tabindex="0" onclick="selectSubject(${Number(s.id)})"
           onkeydown="if(event.key==='Enter') selectSubject(${Number(s.id)})">
        <span class="s-icon">${escapeHtml(s.icon || '📘')}</span>
        <h3>${escapeHtml(s.name)}</h3>
        <span>${tests.length} тест · ${qTotal} сұрақ</span>
      </div>`;
  }).join('');
}

function selectSubject(id) {
  currentSubject = getSubject(id);
  if (!currentSubject) return;
  document.getElementById('selected-subject-title').textContent = `${currentSubject.icon || '📘'} ${currentSubject.name}`;
  const tests = getTestsBySubject(id);
  const list = document.getElementById('tests-list');

  list.innerHTML = tests.length ? tests.map(t => {
    const qCount = getQuestionsByTest(t.id).length;
    return `
      <div class="test-item glass ${qCount === 0 ? 'disabled' : ''}" role="button" tabindex="0"
           onclick="selectTest(${Number(t.id)})" onkeydown="if(event.key==='Enter') selectTest(${Number(t.id)})">
        <div>
          <h4>${escapeHtml(t.name)}</h4>
          <span>${qCount > 0 ? qCount + ' сұрақ' : 'Сұрақ қосылмаған'}</span>
        </div>
        <div class="arrow-badge">→</div>
      </div>`;
  }).join('') : `
    <div class="empty-state glass">
      <div class="big">📝</div>
      <p>Бұл пәнде әзірге тест жоқ.</p>
    </div>`;

  showSection('sec-tests');
}

function selectTest(id) {
  currentTest = getTest(id);
  if (!currentTest) return;
  const qCount = getQuestionsByTest(id).length;
  if (qCount === 0) return toast('Бұл тестте сұрақ жоқ', 'bad');

  document.getElementById('mode-test-title').textContent = currentTest.name;
  document.getElementById('mode-test-count').textContent = `Базада барлығы: ${qCount} сұрақ`;
  document.getElementById('mode-blitz-desc').textContent = `Кездейсоқ ${Math.min(10, qCount)} сұрақ`;
  document.getElementById('mode-mid-desc').textContent = `Кездейсоқ ${Math.min(25, qCount)} сұрақ`;
  document.getElementById('mode-full-desc').textContent = `Барлық ${qCount} сұрақ`;
  document.getElementById('mode-mid').classList.toggle('hidden', qCount <= 10);
  showSection('sec-mode');
}

/* ===================== QUIZ ENGINE ===================== */
function startQuiz(limit, customList = null) {
  if (!customList && !currentTest) return;
  let pool = customList || getQuestionsByTest(currentTest.id);
  if (!pool.length) return toast('Тестте сұрақ жоқ', 'bad');

  pool = shuffle(pool);
  if (limit > 0 && pool.length > limit) pool = pool.slice(0, limit);

  quizState = {
    questions: pool,
    index: 0,
    answers: new Array(pool.length).fill(-1),
    score: 0
  };
  showSection('sec-quiz');
  renderQuestion();
}

function renderQuestion() {
  const q = quizState.questions[quizState.index];
  const total = quizState.questions.length;
  const chosen = quizState.answers[quizState.index];
  const answered = chosen !== -1;

  document.getElementById('q-progress-text').textContent = `Сұрақ ${quizState.index + 1} / ${total}`;
  document.getElementById('q-score-pill').textContent = `✓ ${quizState.score}`;
  document.getElementById('q-progress-fill').style.width = `${((quizState.index + 1) / total) * 100}%`;

  const options = Array.isArray(q.options) ? cleanOptionsList(q.options) : [];
  const card = document.getElementById('quiz-card');
  card.innerHTML = `
    <div class="q-title">${quizState.index + 1}. ${escapeHtml(q.text)}</div>
    <div class="options-list">
      ${options.map((opt, idx) => {
        let cls = 'option-btn';
        if (answered) {
          cls += ' locked';
          if (idx === q.correct) cls += ' correct';
          else if (idx === chosen) cls += ' wrong';
        }
        return `
          <button type="button" class="${cls}" ${answered ? 'disabled' : ''} onclick="pickAnswer(${idx})">
            <span class="opt-letter">${String.fromCharCode(65 + idx)}</span>
            <span>${escapeHtml(opt)}</span>
          </button>`;
      }).join('')}
    </div>
    ${answered ? `<div class="quiz-fb ${chosen === q.correct ? 'ok' : 'bad'}">${chosen === q.correct ? 'Дұрыс! 🎉' : 'Қате ✗ · Дұрыс жауап: ' + escapeHtml(safeOption(q, q.correct))}</div>` : ''}
  `;

  document.getElementById('btn-prev').disabled = quizState.index === 0;
  document.getElementById('btn-next').textContent = quizState.index === total - 1 ? 'Аяқтау 🏁' : 'Келесі →';
}

function pickAnswer(idx) {
  const q = quizState.questions[quizState.index];
  if (!q || quizState.answers[quizState.index] !== -1) return;
  if (!Array.isArray(q.options) || idx < 0 || idx >= q.options.length) return;
  quizState.answers[quizState.index] = idx;
  const isOk = idx === q.correct;
  if (isOk) quizState.score++;
  flashBackground(isOk ? 'ok' : 'bad');
  renderQuestion();
}

function prevQuestion() {
  if (quizState.index > 0) {
    quizState.index--;
    renderQuestion();
  }
}

function nextQuestion() {
  if (quizState.index < quizState.questions.length - 1) {
    quizState.index++;
    renderQuestion();
  } else {
    finishQuiz();
  }
}

function confirmExitQuiz() {
  const hasAnswers = quizState.answers.some(a => a !== -1);
  if (hasAnswers && !confirm('Тесттен шығуға сенімдісіз бе? Прогресс сақталмайды.')) return;
  showSection('sec-mode');
}

function finishQuiz() {
  const total = quizState.questions.length;
  if (!total) return;
  const pct = Math.round((quizState.score / total) * 100);
  const unanswered = quizState.answers.filter(a => a === -1).length;

  animateNumber(document.getElementById('res-percent'), pct, '%', 750);
  document.getElementById('res-correct').textContent = quizState.score;
  document.getElementById('res-wrong').textContent = total - quizState.score;
  document.getElementById('res-total').textContent = total;
  setMood(pct >= 70 ? 'result-good' : 'result-low');
  document.getElementById('res-title').textContent =
    pct >= 90 ? 'Тамаша нәтиже! 🏆' :
    pct >= 75 ? 'Керемет нәтиже! 🎉' :
    pct >= 50 ? 'Жақсы талпыныс! 👍' :
    'Қайталау керек 📚';
  document.getElementById('res-subtitle').textContent = unanswered > 0
    ? `${unanswered} сұрақ жауапсыз қалды.`
    : `${currentTest ? currentTest.name : ''} бойынша нәтижеңіз.`;

  const hasWrong = quizState.score < total;
  document.getElementById('btn-retry-wrong').classList.toggle('hidden', !hasWrong);

  if (pct >= 70 && typeof window.confetti === 'function') {
    window.confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
  }
  showSection('sec-result');
}

function retryWrong() {
  const wrongQs = quizState.questions.filter((q, idx) => quizState.answers[idx] !== q.correct);
  if (!wrongQs.length) return;
  startQuiz(0, wrongQs);
}

function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    const quizSec = document.getElementById('sec-quiz');
    const adminView = document.getElementById('admin-view');
    if (!quizSec || quizSec.classList.contains('hidden')) return;
    if (!adminView.classList.contains('hidden')) return;
    const tag = (e.target && e.target.tagName) || '';
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

    if (e.key >= '1' && e.key <= '9') {
      pickAnswer(Number(e.key) - 1);
    } else if (e.key === 'ArrowLeft') {
      prevQuestion();
    } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault();
      nextQuestion();
    }
  });
}

/* ===================== STUDY / CONSPECT MODE ===================== */
function openStudyMode() {
  if (!currentTest) return;
  const qs = getQuestionsByTest(currentTest.id);
  document.getElementById('study-title').textContent = `📖 ${currentTest.name} (${qs.length} сұрақ)`;
  document.getElementById('study-search').value = '';
  renderStudyList(qs);
  showSection('sec-study');
}

function renderStudyList(list) {
  const box = document.getElementById('study-list');
  if (!list.length) {
    box.innerHTML = `<div class="empty-state glass"><div class="big">🔍</div><p>Ештеңе табылмады.</p></div>`;
    return;
  }
  box.innerHTML = list.map((q, i) => `
    <div class="study-item glass">
      <div class="sq">${i + 1}. ${escapeHtml(q.text)}</div>
      <div class="sa"><span>✓</span><span>${escapeHtml(safeOption(q, q.correct))}</span></div>
    </div>`).join('');
}

function filterStudy() {
  if (!currentTest) return;
  const term = document.getElementById('study-search').value.trim().toLowerCase();
  const qs = getQuestionsByTest(currentTest.id).filter(q => {
    if (!term) return true;
    return String(q.text || '').toLowerCase().includes(term)
      || safeOption(q, q.correct).toLowerCase().includes(term);
  });
  renderStudyList(qs);
}

/* ===================== ADMIN PANEL ===================== */
function openAdmin() {
  document.getElementById('user-view').classList.add('hidden');
  document.getElementById('admin-view').classList.remove('hidden');
  setMood('admin');
  if (adminAuthed) {
    document.getElementById('admin-auth').classList.add('hidden');
    document.getElementById('admin-dashboard').classList.remove('hidden');
    refreshAdminUI();
  } else {
    document.getElementById('admin-auth').classList.remove('hidden');
    document.getElementById('admin-dashboard').classList.add('hidden');
    const pinInput = document.getElementById('admin-pin-input');
    pinInput.value = '';
    setTimeout(() => pinInput.focus(), 60);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeAdmin() {
  document.getElementById('admin-view').classList.add('hidden');
  document.getElementById('user-view').classList.remove('hidden');
  setMood('home');
  renderSubjects();
}

async function loginAdmin() {
  const input = document.getElementById('admin-pin-input');
  const val = input.value;
  if (!val) return toast('Құпия сөзді енгізіңіз', 'bad');
  if (await verifyPin(val)) {
    adminAuthed = true;
    document.getElementById('admin-auth').classList.add('hidden');
    document.getElementById('admin-dashboard').classList.remove('hidden');
    refreshAdminUI();
    toast('Қош келдіңіз!', 'ok');
  } else {
    input.value = '';
    toast('Құпия сөз қате', 'bad');
  }
}

function setupAdminTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.admin-panel').forEach(p => p.classList.add('hidden'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.remove('hidden');
    });
  });
}

function fillSelectPreserve(selectEl, optionsHtml, emptyHtml) {
  const prev = selectEl.value;
  selectEl.innerHTML = optionsHtml || emptyHtml;
  if (prev && [...selectEl.options].some(o => o.value === prev)) {
    selectEl.value = prev;
  }
}

function refreshAdminUI() {
  const subjList = document.getElementById('admin-subj-list');
  subjList.innerHTML = store.subjects.length ? store.subjects.map(s => {
    const tCount = getTestsBySubject(s.id).length;
    return `
      <div class="admin-row">
        <span>${escapeHtml(s.icon || '📘')} <b>${escapeHtml(s.name)}</b> <small class="muted">(${tCount} тест)</small></span>
        <div class="admin-row-actions">
          <button class="btn-sm danger" type="button" onclick="deleteSubject(${Number(s.id)})">Өшіру</button>
        </div>
      </div>`;
  }).join('') : '<p class="muted small">Әзірге пән жоқ.</p>';

  const subjOpts = store.subjects
    .map(s => `<option value="${Number(s.id)}">${escapeHtml(s.icon || '📘')} ${escapeHtml(s.name)}</option>`)
    .join('');
  fillSelectPreserve(
    document.getElementById('new-test-subj'),
    subjOpts,
    '<option value="">— Пән жоқ —</option>'
  );

  const testList = document.getElementById('admin-test-list');
  testList.innerHTML = store.tests.length ? store.tests.map(t => {
    const subj = getSubject(t.subject_id);
    const qCount = getQuestionsByTest(t.id).length;
    return `
      <div class="admin-row">
        <div class="admin-row-body">
          <b>${escapeHtml(t.name)}</b>
          <div class="muted small">${subj ? escapeHtml((subj.icon || '📘') + ' ' + subj.name) : '—'} · ${qCount} сұрақ</div>
        </div>
        <div class="admin-row-actions">
          <button class="btn-sm ghost" type="button" title="Сұрақтар" onclick="openQuestionsFor(${Number(t.id)})">❓</button>
          <button class="btn-sm danger" type="button" onclick="deleteTest(${Number(t.id)})">Өшіру</button>
        </div>
      </div>`;
  }).join('') : '<p class="muted small">Әзірге тест жоқ.</p>';

  const testOpts = store.tests.map(t => {
    const subj = getSubject(t.subject_id);
    const qCount = getQuestionsByTest(t.id).length;
    const prefix = subj ? `${subj.icon || '📘'} ${subj.name} — ` : '';
    return `<option value="${Number(t.id)}">${escapeHtml(prefix + t.name)} (${qCount} сұрақ)</option>`;
  }).join('');
  fillSelectPreserve(document.getElementById('imp-test-select'), testOpts, '<option value="">— Тест жоқ —</option>');
  fillSelectPreserve(document.getElementById('manage-q-test'), testOpts, '<option value="">— Тест жоқ —</option>');
  renderAdminQuestions();
}

function openQuestionsFor(testId) {
  document.querySelector('.tab-btn[data-tab="tab-qs"]').click();
  document.getElementById('manage-q-test').value = String(testId);
  resetQuestionForm();
  renderAdminQuestions();
}

async function createSubject() {
  const name = document.getElementById('new-subj-name').value.trim();
  const icon = document.getElementById('new-subj-icon').value.trim() || '📘';
  if (!name) return toast('Атауын жазыңыз', 'bad');
  const { error } = await supabaseClient.from('subjects').insert({ name, icon });
  if (error) return toast('Қате: ' + error.message, 'bad');
  document.getElementById('new-subj-name').value = '';
  document.getElementById('new-subj-icon').value = '';
  await fetchDatabase();
  refreshAdminUI();
  toast('Пән қосылды', 'ok');
}

async function deleteSubject(id) {
  const count = getTestsBySubject(id).length;
  if (!confirm(`Бұл пәнді өшіруге сенімдісіз бе? Оған байланысты ${count} тест те өшірілуі мүмкін.`)) return;
  const { error } = await supabaseClient.from('subjects').delete().eq('id', id);
  if (error) return toast('Қате: ' + error.message, 'bad');
  await fetchDatabase();
  refreshAdminUI();
  toast('Пән өшірілді', 'ok');
}

async function createTest() {
  const subject_id = Number(document.getElementById('new-test-subj').value);
  const name = document.getElementById('new-test-name').value.trim();
  if (!name || !subject_id) return toast('Пән мен тест атауын толтырыңыз', 'bad');
  const { error } = await supabaseClient.from('tests').insert({ subject_id, name });
  if (error) return toast('Қате: ' + error.message, 'bad');
  document.getElementById('new-test-name').value = '';
  await fetchDatabase();
  refreshAdminUI();
  toast('Тест қосылды', 'ok');
}

async function deleteTest(id) {
  const qCount = getQuestionsByTest(id).length;
  if (!confirm(`Бұл тестті өшіруге сенімдісіз бе? (${qCount} сұрақ)`)) return;
  const { error } = await supabaseClient.from('tests').delete().eq('id', id);
  if (error) return toast('Қате: ' + error.message, 'bad');
  await fetchDatabase();
  refreshAdminUI();
  toast('Тест өшірілді', 'ok');
}

/* ===================== QUESTION CRUD ===================== */
function addOptionRow(value = '', isChecked = false) {
  const wrap = document.getElementById('q-edit-opts');
  const row = document.createElement('div');
  row.className = 'opt-edit-row';
  row.innerHTML = `
    <input type="radio" name="q-edit-correct" ${isChecked ? 'checked' : ''} aria-label="Дұрыс жауап">
    <input type="text" placeholder="Жауап нұсқасы" value="${escapeHtml(value)}">
    <button type="button" class="opt-del-btn" title="Өшіру">×</button>`;
  row.querySelector('.opt-del-btn').addEventListener('click', () => {
    if (wrap.querySelectorAll('.opt-edit-row').length <= 2) {
      return toast('Кемінде 2 нұсқа болуы керек', 'bad');
    }
    row.remove();
  });
  wrap.appendChild(row);
}

function resetQuestionForm() {
  editingQuestionId = null;
  const titleEl = document.getElementById('q-editor-title');
  const textEl = document.getElementById('q-edit-text');
  const optsEl = document.getElementById('q-edit-opts');
  const cancelBtn = document.getElementById('q-cancel-edit');
  if (!titleEl || !textEl || !optsEl) return;

  titleEl.textContent = 'Жаңа сұрақ қосу';
  textEl.value = '';
  optsEl.innerHTML = '';
  addOptionRow('', false);
  addOptionRow('', false);
  addOptionRow('', false);
  addOptionRow('', false);
  cancelBtn.classList.add('hidden');
}

function onManageTestChange() {
  if (editingQuestionId !== null) resetQuestionForm();
  renderAdminQuestions();
}

async function saveQuestion() {
  const test_id = Number(document.getElementById('manage-q-test').value);
  const text = document.getElementById('q-edit-text').value.trim();
  if (!test_id) return toast('Алдымен тестті таңдаңыз', 'bad');
  if (!text) return toast('Сұрақ мәтінін жазыңыз', 'bad');

  const rows = [...document.querySelectorAll('#q-edit-opts .opt-edit-row')];
  const options = [];
  let correct = -1;
  let checkedEmpty = false;

  rows.forEach(row => {
    const val = row.querySelector('input[type="text"]').value.trim();
    const isChecked = row.querySelector('input[type="radio"]').checked;
    if (val) {
      if (isChecked) correct = options.length;
      options.push(val);
    } else if (isChecked) {
      checkedEmpty = true;
    }
  });

  if (options.length < 2) return toast('Кемінде 2 жауап нұсқасы қажет', 'bad');
  if (checkedEmpty || correct < 0) return toast('Дұрыс жауапты толтырылған нұсқадан белгілеңіз', 'bad');

  if (editingQuestionId !== null) {
    const { error } = await supabaseClient
      .from('questions')
      .update({ test_id, text, options, correct })
      .eq('id', editingQuestionId);
    if (error) return toast('Қате: ' + error.message, 'bad');
    toast('Сұрақ жаңартылды', 'ok');
  } else {
    const { error } = await supabaseClient
      .from('questions')
      .insert({ test_id, text, options, correct });
    if (error) return toast('Қате: ' + error.message, 'bad');
    toast('Сұрақ қосылды', 'ok');
  }

  await fetchDatabase();
  resetQuestionForm();
  refreshAdminUI();
}

function editQuestion(id) {
  const q = store.questions.find(x => Number(x.id) === Number(id));
  if (!q) return;
  editingQuestionId = q.id;
  document.getElementById('q-editor-title').textContent = 'Сұрақты өңдеу';
  document.getElementById('manage-q-test').value = String(q.test_id);
  document.getElementById('q-edit-text').value = q.text || '';
  const optsEl = document.getElementById('q-edit-opts');
  optsEl.innerHTML = '';
  const opts = Array.isArray(q.options) ? q.options : ['', ''];
  opts.forEach((opt, idx) => addOptionRow(opt, idx === q.correct));
  document.getElementById('q-cancel-edit').classList.remove('hidden');
  document.getElementById('q-editor-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderAdminQuestions() {
  const testId = Number(document.getElementById('manage-q-test').value);
  const search = (document.getElementById('admin-q-search').value || '').trim().toLowerCase();
  const box = document.getElementById('admin-q-list');
  const countEl = document.getElementById('admin-q-count');

  if (!testId) {
    countEl.textContent = '';
    box.innerHTML = '<p class="muted small">Алдымен тест қосыңыз.</p>';
    return;
  }

  const allQs = getQuestionsByTest(testId);
  const qs = search
    ? allQs.filter(q => String(q.text || '').toLowerCase().includes(search)
      || safeOption(q, q.correct).toLowerCase().includes(search))
    : allQs;

  countEl.textContent = `(${qs.length} / ${allQs.length})`;

  if (!qs.length) {
    box.innerHTML = `<p class="muted small">${allQs.length ? 'Іздеу бойынша сұрақ табылмады.' : 'Бұл тестте әзірге сұрақ жоқ.'}</p>`;
    return;
  }

  box.innerHTML = qs.map((q, i) => `
    <div class="admin-row">
      <div class="admin-row-body">
        <div><b>${i + 1}.</b> ${escapeHtml(q.text)}</div>
        <div class="admin-q-meta">✓ ${escapeHtml(safeOption(q, q.correct))} · ${(q.options || []).length} нұсқа</div>
      </div>
      <div class="admin-row-actions">
        <button class="btn-sm ghost" type="button" title="Өңдеу" onclick="editQuestion(${Number(q.id)})">✏️</button>
        <button class="btn-sm danger" type="button" title="Өшіру" onclick="deleteQuestion(${Number(q.id)})">🗑</button>
      </div>
    </div>`).join('');
}

async function deleteQuestion(id) {
  if (!confirm('Бұл сұрақты өшіруге сенімдісіз бе?')) return;
  const { error } = await supabaseClient.from('questions').delete().eq('id', id);
  if (error) return toast('Қате: ' + error.message, 'bad');
  if (Number(editingQuestionId) === Number(id)) resetQuestionForm();
  await fetchDatabase();
  refreshAdminUI();
  toast('Сұрақ өшірілді', 'ok');
}

/* ===================== SMART BULK & FILE IMPORT ===================== */
function setupFileDrop() {
  const drop = document.getElementById('file-drop-zone');
  if (!drop) return;
  ['dragenter', 'dragover'].forEach(evt => {
    drop.addEventListener(evt, e => {
      e.preventDefault();
      drop.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach(evt => {
    drop.addEventListener(evt, e => {
      e.preventDefault();
      drop.classList.remove('dragover');
    });
  });
  drop.addEventListener('drop', e => {
    const file = e.dataTransfer?.files?.[0];
    if (file) processImportFile(file);
  });
}

async function importFromText() {
  const test_id = Number(document.getElementById('imp-test-select').value);
  const raw = document.getElementById('bulk-text').value.trim();
  if (!test_id || !raw) return toast('Тестті таңдап, мәтін енгізіңіз', 'bad');

  const blocks = raw.split(/\r?\n\s*\r?\n/);
  const rows = [];
  let skipped = 0;

  blocks.forEach(block => {
    const lines = block.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 3) { skipped++; return; }

    const text = lines[0].replace(/^\d+[.)]\s*/, '').trim();
    const options = [];
    let correct = -1;

    lines.slice(1).forEach(line => {
      if (line.startsWith('*') || line.startsWith('+')) {
        correct = options.length;
        options.push(line.slice(1).replace(/^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі][.)]\s+/, '').trim());
      } else {
        options.push(line.replace(/^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі][.)]\s+/, '').trim());
      }
    });

    if (text && options.length >= 2 && correct >= 0 && options.every(Boolean)) {
      rows.push({ test_id, text, options, correct });
    } else {
      skipped++;
    }
  });

  if (!rows.length) {
    setImportStatus('Формат қате. Әр сұрақты бос жолмен бөліп, дұрыс жауап алдына * қойыңыз.', 'bad');
    return toast('Жарамды сұрақ табылмады', 'bad');
  }

  const error = await insertQuestionsInChunks(rows);
  if (error) {
    setImportStatus('Базаға сақтау қатесі: ' + error.message, 'bad');
    return toast('Базаға сақтау қатесі', 'bad');
  }

  document.getElementById('bulk-text').value = '';
  await fetchDatabase();
  refreshAdminUI();
  const msg = skipped
    ? `${rows.length} сұрақ қосылды (${skipped} блок өткізіп жіберілді).`
    : `${rows.length} сұрақ сәтті қосылды!`;
  setImportStatus(msg, 'ok');
  toast(`${rows.length} сұрақ қосылды!`, 'ok');
}

function parseHtmlQuestions(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const result = [];
  let skipped = 0;

  let blocks = [...doc.querySelectorAll('.q, .question, .item, .card')];
  if (blocks.length === 0) {
    const inputs = [...doc.querySelectorAll('input[type="radio"], input[type="checkbox"]')];
    const parents = new Set(inputs.map(inp => inp.closest('div, fieldset, li, section, form')));
    blocks = [...parents].filter(Boolean);
  }

  blocks.forEach((block, bIdx) => {
    const tEl = block.querySelector('.t, .title, .q-text, h3, h4, p, strong, b');
    if (!tEl) { skipped++; return; }

    const text = tEl.textContent.trim().replace(/^\s*\d+[.)]\s*/, '');
    const labels = [...block.querySelectorAll('label')];
    const options = [];
    let correct = -1;

    labels.forEach((lbl, idx) => {
      const clone = lbl.cloneNode(true);
      clone.querySelectorAll('input').forEach(i => i.remove());
      const firstEl = clone.firstElementChild;
      if (firstEl && /^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі][.)]?$/.test(firstEl.textContent.trim())) {
        firstEl.remove();
      }
      const optText = clone.textContent
        .trim()
        .replace(/^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі][.)]\s+/, '');
      options.push(optText);

      const forId = lbl.getAttribute('for');
      let linkedInput = lbl.querySelector('input');
      if (!linkedInput && forId) {
        linkedInput = doc.getElementById(forId);
      }

      const isCorrect =
        lbl.classList.contains('c') ||
        lbl.classList.contains('correct') ||
        lbl.classList.contains('ok') ||
        lbl.classList.contains('right') ||
        lbl.dataset.correct === 'true' ||
        lbl.hasAttribute('data-correct') ||
        (linkedInput && (
          linkedInput.classList.contains('ok') ||
          linkedInput.classList.contains('c') ||
          linkedInput.classList.contains('correct') ||
          linkedInput.checked ||
          linkedInput.hasAttribute('checked') ||
          linkedInput.value === '1' ||
          linkedInput.dataset.correct === 'true'
        ));

      if (isCorrect && correct === -1) correct = idx;
    });

    if (text && options.length >= 2 && correct >= 0 && options.every(Boolean)) {
      result.push({ text, options: cleanOptionsList(options), correct });
    } else {
      skipped++;
      console.warn(`HTML блок #${bIdx + 1} өткізілді:`, { text, optionsCount: options.length, correct });
    }
  });

  // 2-ДЕҢГЕЙ: HTML ішіндегі <script> массивтерінен сұрақ-жауапты суырып алу
  if (result.length === 0) {
  const scripts = [...doc.querySelectorAll('script')].map(s => s.textContent).join('\n');
  // Объектілер массивін іздеу: [{...}, {...}]
  const arrayMatches = scripts.match(/\[\s*\{[\s\S]*?\}\s*\]/g) || [];
  for (const rawArr of arrayMatches) {
    try {
    // JS объектісін таза JSON-ға айналдырып оқу
    const parsed = Function('"use strict";return (' + rawArr + ')')();
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
      parsed.forEach(obj => {
      if (!obj) return;
      const keys = Object.keys(obj);
      const qKey = keys.find(k => /^(q|question|text|title|suraq|name|prompt)$/i.test(k));
      const aKey = keys.find(k => /^(a|answer|ans|desc|description|jauap|reply|solution)$/i.test(k));
      const optsKey = keys.find(k => /^(options|opts|variants|answers|choices)$/i.test(k));
      const corrKey = keys.find(k => /^(correct|right|idx|index|correct_index)$/i.test(k));

      if (qKey && optsKey && Array.isArray(obj[optsKey]) && obj[optsKey].length >= 2) {
        const corr = typeof obj[corrKey] === 'number' ? obj[corrKey] : 0;
        result.push({
        text: String(obj[qKey]).trim().replace(/^\d+[.)]\s*/, ''),
        options: cleanOptionsList(obj[optsKey]),
        correct: corr
        });
      } else if (qKey && aKey && obj[qKey] && obj[aKey]) {
        result.push({
        text: String(obj[qKey]).trim().replace(/^\d+[.)]\s*/, ''),
        options: [String(obj[aKey]).trim(), '—'],
        correct: 0
        });
      }
      });
      if (result.length > 0) break;
    }
    } catch (e) {}
  }
  }

  // 2.5-ДЕҢГЕЙ: <script> ішіндегі let text = "..." сияқты айнымалылардан таза оқу
  if (result.length === 0) {
  const scripts = [...doc.querySelectorAll('script')].map(s => s.textContent).join('\n');
  // Нақты айнымалыға (let/const/var) меншіктелген ұзын жолды табу
  const varRegex = /(?:let|const|var)\s+[a-zA-Z0-9_$]+\s*=\s*(`[\s\S]*?`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;
  let m;
  while ((m = varRegex.exec(scripts)) !== null) {
    const rawLiteral = m[1];
    if (rawLiteral.length < 200) continue;

    let bigText = '';
    try {
    // JS жолын өз ережесімен таза оқу (\n, \" т.б. дұрыс шешіледі)
    bigText = Function('"use strict";return (' + rawLiteral + ')')();
    } catch (e) {
    bigText = rawLiteral.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"');
    }

    const parts = bigText.split(/(?:^|\n)\s*\d+[.)]\s+/).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
    parts.forEach(part => {
      let qText = '', aText = '';
      if (part.includes('\n')) {
      const lines = part.split('\n').map(l => l.trim()).filter(Boolean);
      qText = lines[0];
      aText = lines.slice(1).join(' ').replace(/^(Жауабы|Ответ|A)[:.\s-]*/i, '');
      } else if (part.includes('|')) {
      [qText, aText] = part.split('|').map(s => s.trim());
      } else if (part.includes('?')) {
      const idx = part.indexOf('?');
      qText = part.slice(0, idx + 1).trim();
      aText = part.slice(idx + 1).trim().replace(/^[-—:.\s]+/, '');
      }
      if (qText && aText) {
      result.push({ text: qText, options: [aText, '—'], correct: 0 });
      }
    });
    if (result.length > 0) break;
    }
  }
  }


  // 3-ДЕҢГЕЙ: Кез келген қайталанатын HTML блоктардан (кесте, details, карточка) табу
  if (result.length === 0) {
  skipped = 0;
  // <details><summary>Сұрақ</summary>Жауап</details> форматы
  doc.querySelectorAll('details').forEach(det => {
    const sum = det.querySelector('summary');
    if (!sum) return;
    const qText = sum.textContent.trim().replace(/^\d+[.)]\s*/, '');
    const clone = det.cloneNode(true);
    clone.querySelector('summary')?.remove();
    const aText = clone.textContent.trim();
    if (qText && aText) result.push({ text: qText, options: [aText, '—'], correct: 0 });
  });
  }

  if (result.length === 0) {
  // 2 бағанды кестелер: <tr><td>Сұрақ</td><td>Жауап</td></tr>
  doc.querySelectorAll('tr').forEach(tr => {
    const cells = [...tr.querySelectorAll('td, th')];
    if (cells.length >= 2) {
    const qText = cells[0].textContent.trim().replace(/^\d+[.)]\s*/, '');
    const aText = cells[1].textContent.trim();
    if (qText.length > 4 && aText.length > 0 && !/^(№|сұрақ|вопрос)/i.test(qText)) {
      result.push({ text: qText, options: [aText, '—'], correct: 0 });
    }
    }
  });
  }

  if (result.length === 0) {
  // Кез келген карточкалар мен тізімдер
  const cards = [...doc.querySelectorAll('.card, .item, .q-item, .qa, article, li, div')].filter(el =>
    el.children.length >= 2 && el.children.length <= 6 && !el.querySelector('.card, .item, .q-item')
  );
  cards.forEach(card => {
    const qEl = card.querySelector('.q, .question, .title, h2, h3, h4, strong, b, p:first-child');
    const aEl = card.querySelector('.a, .answer, .ans, .desc, p:last-child, div:last-child');
    if (!qEl || !aEl || qEl === aEl) return;
    const qText = qEl.textContent.trim().replace(/^\d+[.)]\s*/, '');
    const aText = aEl.textContent.trim().replace(/^(Жауабы|Ответ|A)[:.\s-]*/i, '');
    if (qText.length > 3 && aText.length > 0 && qText !== aText) {
    result.push({ text: qText, options: [aText, '—'], correct: 0 });
    }
  });
  }

  return { items: result, skipped, totalBlocks: blocks.length };
}

async function importFromFile(e) {
  const file = e.target.files?.[0];
  if (file) await processImportFile(file);
  e.target.value = '';
}

async function processImportFile(file) {
  const test_id = Number(document.getElementById('imp-test-select').value);
  if (!test_id) return toast('Алдымен тестті таңдаңыз', 'bad');

  setImportStatus(`«${file.name}» файлы оқылуда...`);

  let raw = '';
  try {
    raw = await file.text();
  } catch (err) {
    setImportStatus('Файлды оқу мүмкін болмады.', 'bad');
    return toast('Файлды оқу қатесі', 'bad');
  }

  const isJson = /\.json$/i.test(file.name) && !/^\s*</.test(raw);
  const rows = [];
  let skipped = 0;

  try {
    if (isJson) {
      const data = JSON.parse(raw);
      const arr = Array.isArray(data) ? data : (Array.isArray(data?.questions) ? data.questions : null);
      if (!arr) throw new Error('JSON массив емес');
      arr.forEach(q => {
        if (q && typeof q.text === 'string' && Array.isArray(q.options) && q.options.length >= 2
          && typeof q.correct === 'number' && q.correct >= 0 && q.correct < q.options.length) {
          rows.push({
            test_id,
            text: q.text.trim(),
            options: q.options.map(o => String(o).trim()),
            correct: q.correct
          });
        } else {
          skipped++;
        }
      });
    } else {
      const parsed = parseHtmlQuestions(raw);
      skipped = parsed.skipped;
      parsed.items.forEach(q => rows.push({ test_id, text: q.text, options: q.options, correct: q.correct }));
    }
  } catch (err) {
    console.error('Import parse error:', err);
    setImportStatus('Файл форматы қате: ' + (err.message || err), 'bad');
    return toast('Файлды талдау қатесі', 'bad');
  }

  if (!rows.length) {
    setImportStatus('Жарамды сұрақ табылмады. Қосымша ақпарат үшін F12 консолін қараңыз.', 'bad');
    return toast('Файлдан сұрақ табылмады', 'bad');
  }

  const error = await insertQuestionsInChunks(rows);
  if (error) {
    setImportStatus('Базаға сақтау қатесі: ' + error.message, 'bad');
    return toast('Базаға сақтау қатесі', 'bad');
  }

  await fetchDatabase();
  refreshAdminUI();
  const msg = skipped
    ? `«${file.name}»: ${rows.length} сұрақ импортталды (${skipped} блок өткізілді).`
    : `«${file.name}»: ${rows.length} сұрақ сәтті импортталды!`;
  setImportStatus(msg, 'ok');
  toast(`${rows.length} сұрақ импортталды!`, 'ok');
}

/* ===================== SETTINGS / SECURITY ===================== */
async function changePin() {
  const oldPin = document.getElementById('pin-old').value;
  const newPin = document.getElementById('pin-new').value;
  const newPin2 = document.getElementById('pin-new2').value;
  if (!oldPin || !newPin || !newPin2) return toast('Барлық өрісті толтырыңыз', 'bad');
  if (newPin.length < 6) return toast('Жаңа құпия сөз кемінде 6 таңба болсын', 'bad');
  if (newPin !== newPin2) return toast('Жаңа құпия сөздер сәйкес келмейді', 'bad');
  if (!(await verifyPin(oldPin))) return toast('Ағымдағы құпия сөз қате', 'bad');

  await setNewPin(newPin);
  document.getElementById('pin-old').value = '';
  document.getElementById('pin-new').value = '';
  document.getElementById('pin-new2').value = '';
  toast('Құпия сөз өзгертілді', 'ok');
}

function exportAll() {
  const data = {
    exported_at: new Date().toISOString(),
    subjects: store.subjects,
    tests: store.tests,
    questions: store.questions
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'qaztest-backup.json';
  a.click();
  URL.revokeObjectURL(url);
  toast('Бэкап жүктелді', 'ok');
}

async function resetAllData() {
  if (!confirm('БАРЛЫҚ пәндер, тесттер және сұрақтар өшіріледі. Сенімдісіз бе?')) return;
  if (!confirm('Бұл әрекетті кері қайтару мүмкін емес! Жалғастырасыз ба?')) return;

  const r1 = await supabaseClient.from('questions').delete().neq('id', 0);
  if (r1.error) return toast('Сұрақтарды өшіру қатесі: ' + r1.error.message, 'bad');
  const r2 = await supabaseClient.from('tests').delete().neq('id', 0);
  if (r2.error) return toast('Тесттерді өшіру қатесі: ' + r2.error.message, 'bad');
  const r3 = await supabaseClient.from('subjects').delete().neq('id', 0);
  if (r3.error) return toast('Пәндерді өшіру қатесі: ' + r3.error.message, 'bad');

  await fetchDatabase();
  refreshAdminUI();
  toast('Барлық деректер өшірілді', 'ok');
}

/* ===== ТІРІ ЖЕЛІ, 3D КАРТОЧКА, ТАҚЫРЫП ===== */
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const h1 = document.querySelector('.hero h1');
  if (h1) {
    h1.innerHTML = h1.textContent.trim().split(/\s+/)
      .map((w, i) => `<span class="word" style="animation-delay:${i * 0.18}s">${w}</span>`).join(' ');
  }
  if (still) return;

  addEventListener('pointermove', e => {
    const card = e.target.closest && e.target.closest('.subject-card');
    if (!card) return;
    const b = card.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    card.style.setProperty('--mx', x * 100 + '%');
    card.style.setProperty('--my', y * 100 + '%');
    card.style.transform = `perspective(700px) rotateX(${(0.5 - y) * 16}deg) rotateY(${(x - 0.5) * 16}deg) scale(1.04)`;
  });
  addEventListener('pointerout', e => {
    const card = e.target.closest && e.target.closest('.subject-card');
    if (card && !card.contains(e.relatedTarget)) card.style.transform = '';
  });

  const stage = document.querySelector('.bg-stage');
  if (!stage) return;
  const cv = document.createElement('canvas');
  cv.id = 'net';
  cv.style.transform = 'translateZ(0)';

  stage.appendChild(cv);
  const c = cv.getContext('2d');
  const mouse = { x: -999, y: -999 };
  let pts = [];
  let lastW = 0;
  function size() {
    if (innerWidth === lastW) { cv.height = innerHeight; return; }
    lastW = innerWidth;
    cv.width = innerWidth; cv.height = innerHeight;
    const n = Math.min(110, Math.max(45, Math.round(innerWidth * innerHeight / 14000)));
    pts = Array.from({ length: n }, () => ({
      x: Math.random() * cv.width, y: Math.random() * cv.height,
      vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5
    }));
  }
  addEventListener('resize', size);
  let touching = false, idle;
  const card = el => el.closest && el.closest('.subject-card');
  function touch(e) {
    const f = e.touches[0];
    touching = true; clearTimeout(idle);
    mouse.x = f.clientX; mouse.y = f.clientY;
    const el = card(e.target);
    if (!el) return;
    const b = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (f.clientX - b.left) / b.width));
    const y = Math.min(1, Math.max(0, (f.clientY - b.top) / b.height));
    el.style.setProperty('--mx', x * 100 + '%');
    el.style.setProperty('--my', y * 100 + '%');
    el.style.transform = `perspective(700px) rotateX(${(0.5 - y) * 14}deg) rotateY(${(x - 0.5) * 14}deg) scale(.98)`;
  }
  addEventListener('touchstart', touch, { passive: true });
  addEventListener('touchmove', touch, { passive: true });
  const release = () => {
    document.querySelectorAll('.subject-card').forEach(el => el.style.transform = '');
    idle = setTimeout(() => touching = false, 1500);
  };
  addEventListener('touchend', release);
  addEventListener('touchcancel', release);
  const phone = matchMedia('(hover: none)').matches;
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  function line(a, b, max, alpha, rgb) {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > max) return;
    c.strokeStyle = `rgba(${rgb},${(1 - d / max) * alpha})`;
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
  }
  function draw() {
    const light = document.body.classList.contains('light');
    const rgb = light ? '79,70,229' : '165,180,252';
    c.clearRect(0, 0, cv.width, cv.height);
    if (phone && !touching) {
      const t = performance.now() / 1000;
      mouse.x = cv.width * (0.5 + 0.38 * Math.sin(t * 0.5));
      mouse.y = cv.height * (0.5 + 0.3 * Math.sin(t * 0.8));
    }
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      p.x = (p.x + p.vx + cv.width) % cv.width;
      p.y = (p.y + p.vy + cv.height) % cv.height;
      const dx = mouse.x - p.x, dy = mouse.y - p.y, d = Math.hypot(dx, dy);
      if (d < 220 && d > 60) { p.x += dx / d * 0.6; p.y += dy / d * 0.6; }
      c.fillStyle = `rgba(${rgb},.8)`;
      c.beginPath(); c.arc(p.x, p.y, 1.8, 0, 6.283); c.fill();
      for (let j = i + 1; j < pts.length; j++) line(p, pts[j], 130, 0.35, rgb);
      line(p, mouse, 220, 0.8, light ? '8,145,178' : '103,232,249');
    }
    requestAnimationFrame(draw);
  }
  size();
  draw();
})();

/* ===== ТЕСТ БЕТІНІҢ ЭФФЕКТТЕРІ ===== */
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const card = () => document.getElementById('quiz-card');
  let shown = null, lastIndex = 0;

  const baseStart = startQuiz;
  startQuiz = function (...args) { shown = null; baseStart(...args); };

  // Сұрақ ауысқанда карточка бағытына қарай сырғиды
  const baseRender = renderQuestion;
  renderQuestion = function () {
    baseRender();
    const q = quizState.questions[quizState.index];
    if (!still && shown && shown !== q) {
      const from = quizState.index > lastIndex ? 24 : -24;
      card().animate(
      [{ opacity: 0.4, transform: `translate3d(${from}px, 0, 0)` }, { opacity: 1, transform: 'translate3d(0, 0, 0)' }],
      { duration: 180, easing: 'ease-out' }
      );
    }
    shown = q; lastIndex = quizState.index;
  };

  const basePick = pickAnswer;
  pickAnswer = function (idx) {
    const i = quizState.index;
    const before = quizState.answers[i];
    basePick(idx);
    if (before !== -1 || quizState.answers[i] === -1) return;
    const ok = idx === quizState.questions[i].correct;
    const btn = card().querySelectorAll('.option-btn')[idx];
    if (!btn || still) return;
    if (ok) {
      btn.classList.add('ripple');
      const b = btn.getBoundingClientRect();
      if (window.confetti) window.confetti({
        particleCount: 30, spread: 60, startVelocity: 24, scalar: 0.8,
        origin: { x: (b.left + 34) / innerWidth, y: (b.top + b.height / 2) / innerHeight }
      });
    } else {
      btn.classList.add('shake');
    }
  };
})();

/* ===== ШЕҢБЕР, ЖАУАПТАР, ТАҚЫРЫП, ЖҮКТЕЛУ ===== */
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Жүктелу экраны: бір сессияда бір рет
  try {
    if (!sessionStorage.getItem('qt_loaded')) {
      sessionStorage.setItem('qt_loaded', '1');
      const l = document.createElement('div');
      l.id = 'loader';
      l.innerHTML = '<span>⚡</span>';
      document.body.appendChild(l);
      setTimeout(() => l.remove(), 1100);
    }
  } catch (e) {}

  const baseFinish = finishQuiz;
  finishQuiz = function () {
    const ring = document.getElementById('res-percent');
    ring.classList.remove('fill');
    ring.style.setProperty('--p', 0);
    baseFinish();
    const total = quizState.questions.length;
    void ring.offsetWidth;
    ring.classList.add('fill');
    ring.style.setProperty('--p', total ? Math.round(quizState.score / total * 100) : 0);
  };

  const baseRender = renderQuestion;
  let last = null;
  renderQuestion = function () {
    baseRender();
    const q = quizState.questions[quizState.index];
    document.getElementById('quiz-card').classList.toggle('stagger', q !== last);
    last = q;
  };

  // Тақырып батырмадан шеңбер болып тарайды
  const toggle = document.getElementById('theme-toggle');
  let passing = false;
  window.addEventListener('click', e => {
    if (passing || still || !document.startViewTransition || !toggle.contains(e.target)) return;
    e.stopPropagation();
    e.preventDefault();
    const b = toggle.getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(() => { passing = true; toggle.click(); passing = false; });
    vt.ready.then(() => document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 700, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }
    ));
  }, true);
})();

/* ===== 100% САЛЮТЫ ===== */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // 100% нәтиже: үш секундтық отшашу
  const baseFinish = finishQuiz;
  finishQuiz = function () {
    baseFinish();
    const total = quizState.questions.length;
    if (!total || quizState.score !== total || !window.confetti) return;
    const end = Date.now() + 3000;
    (function burst() {
      window.confetti({
        particleCount: 60, spread: 360, startVelocity: 28, ticks: 70,
        origin: { x: 0.1 + Math.random() * 0.8, y: 0.15 + Math.random() * 0.35 }
      });
      if (Date.now() < end) setTimeout(burst, 300);
    })();
  };
})();

/* ===== ҚАУІПСІЗ АДМИН КІРУІ (Supabase Auth) ===== */
const ADMIN_EMAIL = 'mmerej751@gmail.com'; // ← өз email-іңізді жазыңыз

loginAdmin = async function () {
  const input = document.getElementById('admin-pin-input');
  if (!input.value) return toast('Құпия сөзді енгізіңіз', 'bad');
  const { error } = await supabaseClient.auth.signInWithPassword({ email: ADMIN_EMAIL, password: input.value });
  input.value = '';
  if (error) return toast('Кіру мүмкін болмады: ' + error.message, 'bad');
  adminAuthed = true;
  openAdmin();
  toast('Қош келдіңіз!', 'ok');
};

changePin = async function () {
  const [oldEl, newEl, againEl] = ['pin-old', 'pin-new', 'pin-new2'].map(id => document.getElementById(id));
  if (!oldEl.value || !newEl.value || !againEl.value) return toast('Барлық өрісті толтырыңыз', 'bad');
  if (newEl.value.length < 10) return toast('Жаңа құпия сөз кемінде 10 таңба болсын', 'bad');
  if (newEl.value !== againEl.value) return toast('Жаңа құпия сөздер сәйкес келмейді', 'bad');
  const check = await supabaseClient.auth.signInWithPassword({ email: ADMIN_EMAIL, password: oldEl.value });
  if (check.error) return toast('Ағымдағы құпия сөз қате', 'bad');
  const { error } = await supabaseClient.auth.updateUser({ password: newEl.value });
  if (error) return toast('Қате: ' + error.message, 'bad');
  oldEl.value = newEl.value = againEl.value = '';
  toast('Құпия сөз өзгертілді', 'ok');
};


/* ===== ЖҮЙЕГЕ КІРУ БЕТІ ===== */
const ADMIN_NAME = 'Нурманов Мерей'; // ← өз фамилияңыз бен атыңыз

(() => {
  const norm = v => v.replace(/[_\s]+/g, ' ').trim().toLowerCase();
  const lock = document.querySelector('[onclick="openAdmin()"]');
  lock.style.display = 'none';

  const screen = document.createElement('div');
  screen.id = 'login';
  screen.innerHTML = `
    <div class="login-box glass">
      <div class="login-logo">⚡ QazTest</div>
      <input id="lg-full" placeholder="Фамилия Аты" autocomplete="username">
      <input id="lg-pass" type="password" placeholder="Құпия сөз" autocomplete="current-password">
      <button class="btn primary" id="lg-btn" type="button">Кіру</button>
      <p id="lg-err" role="alert"></p>
    </div>`;
  document.body.appendChild(screen);
  document.body.classList.add('locked');
  const $ = id => document.getElementById(id);

  const out = document.createElement('button');
  out.className = 'icon-pill';
  out.type = 'button';
  out.title = 'Жүйеден шығу';
  out.textContent = '🚪';
  lock.parentNode.appendChild(out);

  function enter(isAdmin) {
    adminAuthed = isAdmin;
    lock.style.display = isAdmin ? '' : 'none';
    screen.style.display = 'none';
    document.body.classList.remove('locked');
  }

  async function login() {
    const full = norm($('lg-full').value);
    const password = $('lg-pass').value;
    $('lg-err').textContent = '';
    if (!full || !password) {
      return $('lg-err').textContent = 'Барлық өрісті толтырыңыз';
    }
    $('lg-btn').disabled = true;
    let ok = false;
    const isAdmin = full === norm(ADMIN_NAME);
    if (isAdmin) {
      const { error } = await supabaseClient.auth.signInWithPassword({ email: ADMIN_EMAIL, password });
      ok = !error;
    } else {
      const { data, error } = await supabaseClient.rpc('check_student', { p_name: full, p_pass: password });
      ok = !error && data === true;
    }
    $('lg-btn').disabled = false;
    if (!ok) return $('lg-err').textContent = 'Фамилия Аты немесе құпия сөз қате';
    $('lg-pass').value = '';
    if (!isAdmin) { try { sessionStorage.setItem('qt_student', full); } catch (e) {} }
    enter(isAdmin);
  }
  $('lg-btn').addEventListener('click', login);
  screen.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });

  out.addEventListener('click', async () => {
    out.addEventListener('click', () => {
    try { sessionStorage.removeItem('qt_student'); } catch (e) {}
    if (adminAuthed) supabaseClient.auth.signOut();
    adminAuthed = false;
    lock.style.display = 'none';
    document.getElementById('admin-view').classList.add('hidden');
    document.getElementById('user-view').classList.remove('hidden');
    showSection('sec-home');
    $('lg-full').value = '';
    $('lg-pass').value = '';
    $('lg-err').textContent = '';
    screen.style.display = '';
    document.body.classList.add('locked');
  });

  });

  // Бет жаңарғанда қайта сұрамау
  supabaseClient.auth.getSession().then(({ data }) => {
    if (data.session && data.session.user.email === ADMIN_EMAIL.toLowerCase()) return enter(true);
    try { if (sessionStorage.getItem('qt_student')) enter(false); } catch (e) {}
  });

  // Админ: Баптау бөлімінен студент қосу
  const form = document.createElement('div');
  form.className = 'login-add';
  form.innerHTML = `
    <h3>👤 Студент қосу</h3>
    <input id="st-name" placeholder="Фамилия Аты">
    <input id="st-pass" placeholder="Құпия сөз (кемінде 6 таңба)">
    <button class="btn primary" type="button">Қосу / паролін жаңарту</button>`;
  $('tab-sec').appendChild(form);
  form.querySelector('button').addEventListener('click', async () => {
    const name = norm($('st-name').value), pass = $('st-pass').value;
    if (!name.includes(' ') || !pass) return toast('Фамилия, аты және құпия сөз жазыңыз', 'bad');
    const { error } = await supabaseClient.rpc('add_student', { p_name: name, p_pass: pass });
    if (error) return toast('Қате: ' + error.message, 'bad');
    $('st-name').value = $('st-pass').value = '';
    toast('Студент сақталды', 'ok');
  });
})();

/* ===== СТУДЕНТТІҢ ӨЗІ ТІРКЕЛУІ ===== */
(() => {
  const full = document.getElementById('lg-full');
  const pass = document.getElementById('lg-pass');
  const err = document.getElementById('lg-err');
  const enterBtn = document.getElementById('lg-btn');

  const reg = document.createElement('button');
  reg.type = 'button';
  reg.className = 'btn lg-reg';
  reg.textContent = 'Тіркелу';
  enterBtn.after(reg);

  reg.addEventListener('click', async () => {
    const name = full.value.replace(/[_\s]+/g, ' ').trim().toLowerCase();
    err.textContent = '';
      if (!name.includes(' ') || !pass.value) {
        return err.textContent = 'Фамилия Аты және құпия сөз жазыңыз';
      }
    reg.disabled = true;
    const { data, error } = await supabaseClient.rpc('register_student', { p_name: name, p_pass: pass.value });
    reg.disabled = false;
    if (error) {
      console.error(error);
      return err.textContent = 'Тіркелу уақытша қолжетімсіз. Кейінірек қайталап көріңіз';
    }
    if (!data) return err.textContent = 'Бұл ат бұрын тіркелген';
    enterBtn.click(); // тіркелген соң бірден кіру
  });
})();

/* ===== ЛИДЕРЛЕР ТАҚТАСЫ (ТАБТАР + СКРОЛЛ) ===== */
(() => {
  const modeSec = document.getElementById('sec-mode');
  if (!modeSec) return;

  let currentMode = 'blitz';
  let activeTab = 'blitz';
  let cachedRows = [];

  const box = document.createElement('div');
  box.id = 'leaderboard-box';
  box.className = 'glass';
  box.style.cssText = 'margin-top:20px; padding:18px; border-radius:20px;';
  box.innerHTML = `
  <h3 style="text-align:center; margin-bottom:14px; font-size:1.1rem;">🏆 Лидерлер тақтасы</h3>
  <div id="lb-tabs" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; background:rgba(0,0,0,0.2); padding:4px; border-radius:12px; margin-bottom:12px;">
    <button type="button" data-m="blitz" class="lb-tab active" style="padding:8px 4px; border:none; border-radius:9px; font-size:0.82rem; font-weight:600; cursor:pointer; background:rgba(255,255,255,0.14); color:#fbbf24;">⚡ Блиц</button>
    <button type="button" data-m="mid" class="lb-tab" style="padding:8px 4px; border:none; border-radius:9px; font-size:0.82rem; font-weight:600; cursor:pointer; background:transparent; color:inherit; opacity:0.7;">🔥 Орташа</button>
    <button type="button" data-m="full" class="lb-tab" style="padding:8px 4px; border:none; border-radius:9px; font-size:0.82rem; font-weight:600; cursor:pointer; background:transparent; color:inherit; opacity:0.7;">🎯 Толық</button>
  </div>
  <div id="lb-list" style="max-height:230px; overflow-y:auto; padding-right:4px;">
    <p class="muted small" style="text-align:center;">Жүктелуде...</p>
  </div>
  <div id="lb-me" style="margin-top:10px; padding-top:10px; border-top:1px dashed rgba(255,255,255,0.15); display:none; font-size:0.88rem;"></div>`;
  modeSec.appendChild(box);

  // Табтарды ауыстыру
  box.querySelectorAll('.lb-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.m;
    const colors = { blitz: '#fbbf24', mid: '#f87171', full: '#60a5fa' };
    box.querySelectorAll('.lb-tab').forEach(b => {
    const isAct = b.dataset.m === activeTab;
    b.style.background = isAct ? 'rgba(255,255,255,0.14)' : 'transparent';
    b.style.color = isAct ? colors[b.dataset.m] : 'inherit';
    b.style.opacity = isAct ? '1' : '0.7';
    });
    renderActiveTab();
  });
  });

  const baseStartQuiz = window.startQuiz;
  window.startQuiz = function (limit, customList = null) {
  if (customList) currentMode = 'custom';
  else if (limit === 10) currentMode = 'blitz';
  else if (limit === 25) currentMode = 'mid';
  else currentMode = 'full';
  baseStartQuiz(limit, customList);
  };

  const baseRetryWrong = window.retryWrong;
  window.retryWrong = function () {
  currentMode = 'custom';
  baseRetryWrong();
  };

  const baseSelectTest = window.selectTest;
  window.selectTest = function (id) {
  baseSelectTest(id);
  loadAllLeaderboards(id);
  };

    const baseFinishQuiz = window.finishQuiz;
  window.finishQuiz = async function () {
  baseFinishQuiz();
  const resBox = document.getElementById('res-leaderboard-box');
  const total = quizState.questions.length;

  // «Қатемен жұмыс» режимінде рейтингті жасыру
  if (!total || !currentTest || currentMode === 'custom') {
    if (resBox) resBox.style.display = 'none';
    return;
  }

  const fullCount = getQuestionsByTest(currentTest.id).length;
  if ((currentMode === 'blitz' && total !== Math.min(10, fullCount)) ||
    (currentMode === 'mid' && total !== Math.min(25, fullCount)) ||
    (currentMode === 'full' && total !== fullCount)) {
    if (resBox) resBox.style.display = 'none';
    return;
  }

  if (resBox) {
    resBox.style.display = 'block';
    document.getElementById('res-lb-list').innerHTML = '<p class="muted small" style="text-align:center;">Рейтинг жаңартылуда...</p>';
  }

  const studentName = sessionStorage.getItem('qt_student') || (adminAuthed ? ADMIN_NAME.toLowerCase() : 'Қонақ');
  const percent = Math.round((quizState.score / total) * 100);

  await supabaseClient.from('results').insert({
    test_id: currentTest.id,
    mode: currentMode,
    student_name: studentName,
    score: quizState.score,
    total: total,
    percent: percent
  });

  activeTab = currentMode;
  await loadAllLeaderboards(currentTest.id);
  };

  async function loadAllLeaderboards(testId) {
  const listEl = document.getElementById('lb-list');
  if (listEl) listEl.innerHTML = '<p class="muted small" style="text-align:center;">Жүктелуде...</p>';

  const { data, error } = await supabaseClient
    .from('results')
    .select('*')
    .eq('test_id', testId)
    .order('percent', { ascending: false })
    .order('score', { ascending: false })
    .order('created_at', { ascending: true });

  cachedRows = (!error && data) ? data : [];
  renderActiveTab();
  }

  function renderActiveTab() {
  const listEl = document.getElementById('lb-list');
  const meEl = document.getElementById('lb-me');
  if (!listEl) return;

  const rows = cachedRows.filter(r => (r.mode || 'blitz') === activeTab);
  if (!rows.length) {
    listEl.innerHTML = '<p class="muted small" style="text-align:center; padding:12px 0;">Әзірге бұл режимде ешкім тапсырмаған</p>';
    meEl.style.display = 'none';
    return;
  }

  const best = new Map();
  rows.forEach(r => {
    if (!best.has(r.student_name)) best.set(r.student_name, r);
  });

  const ranked = [...best.values()];
  const top30 = ranked.slice(0, 30);
  const medals = ['🥇', '🥈', '🥉'];
  const meName = sessionStorage.getItem('qt_student') || (adminAuthed ? ADMIN_NAME.toLowerCase() : '');

  listEl.innerHTML = top30.map((r, i) => {
    const rank = medals[i] || `${i + 1}.`;
    const name = r.student_name.replace(/\b\w/g, l => l.toUpperCase());
    const isMe = r.student_name === meName;
    return `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 6px; border-bottom:1px solid rgba(255,255,255,0.07); font-size:0.9rem; ${isMe ? 'background:rgba(74,222,128,0.08); border-radius:8px;' : ''}">
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:65%;"><b>${rank}</b> ${escapeHtml(name)}</span>
      <span style="font-weight:600; color:#4ade80;">${r.percent}% <small class="muted">(${r.score}/${r.total})</small></span>
    </div>`;
  }).join('');

  // Студенттің өз орнын астына бекітіп көрсету
  const myIdx = ranked.findIndex(r => r.student_name === meName);
  if (myIdx !== -1) {
    const myRow = ranked[myIdx];
    meEl.style.display = 'flex';
    meEl.style.justifyContent = 'space-between';
    meEl.innerHTML = `<span>Сіздің орныңыз: <b>#${myIdx + 1}</b></span><span style="color:#4ade80; font-weight:600;">${myRow.percent}% (${myRow.score}/${myRow.total})</span>`;
  } else {
    meEl.style.display = 'none';
  }
    // Нәтиже бетіне (#sec-result) лидерлер тақтасын шығару
  const resSec = document.getElementById('sec-result');
  if (resSec) {
    let resBox = document.getElementById('res-leaderboard-box');
    if (!resBox) {
    resBox = document.createElement('div');
    resBox.id = 'res-leaderboard-box';
    resBox.className = 'glass';
    resBox.style.cssText = 'margin-top:18px; padding:18px; border-radius:20px; text-align:left;';
    resBox.innerHTML = `
      <h3 id="res-lb-title" style="text-align:center; margin-bottom:12px; font-size:1.05rem;">🏆 Лидерлер тақтасы</h3>
      <div id="res-lb-list" style="max-height:210px; overflow-y:auto; padding-right:4px;"></div>
      <div id="res-lb-me" style="margin-top:10px; padding-top:10px; border-top:1px dashed rgba(255,255,255,0.15); display:none; font-size:0.88rem;"></div>`;
    resSec.appendChild(resBox);
    }

    const modeNames = { blitz: '⚡ Блиц-тест', mid: '🔥 Орташа', full: '🎯 Толық тест' };
    document.getElementById('res-lb-title').textContent = `🏆 Лидерлер тақтасы (${modeNames[activeTab] || ''})`;
    document.getElementById('res-lb-list').innerHTML = listEl.innerHTML;

    const resMe = document.getElementById('res-lb-me');
    if (myIdx !== -1) {
    resMe.style.display = 'flex';
    resMe.style.justifyContent = 'space-between';
    resMe.innerHTML = meEl.innerHTML;
    } else {
    resMe.style.display = 'none';
    }
  }
  }
})();

/* ===== БАСТАПҚЫ ҚОРҒАНЫС (F12 ЖӘНЕ ОҢ ЖАҚ БАТЫРМА) ===== */
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('keydown', e => {
  if (
  e.key === 'F12' ||
  (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase())) ||
  (e.ctrlKey && e.key.toUpperCase() === 'U')
  ) {
  e.preventDefault();
  }
});

/* ===== СТУДЕНТТІҢ ПАРОЛЬ АУЫСТЫРУЫ ===== */
(() => {
  const outBtn = document.querySelector('[title="Жүйеден шығу"]');
  if (!outBtn) return;

  // Жоғарғы панельге кілт батырмасын қосу
  const keyBtn = document.createElement('button');
  keyBtn.className = 'icon-pill';
  keyBtn.type = 'button';
  keyBtn.title = 'Құпия сөзді өзгерту';
  keyBtn.textContent = '🔑';
  outBtn.before(keyBtn);

  // Модальды терезе жасау
  const modal = document.createElement('div');
  modal.id = 'pass-modal';
  modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.65); backdrop-filter:blur(8px); display:none; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  modal.innerHTML = `
  <div class="login-box glass" style="width:100%; max-width:360px; position:relative;">
    <button type="button" id="pm-close" style="position:absolute; top:14px; right:16px; background:none; border:none; color:inherit; font-size:1.3rem; cursor:pointer; opacity:0.7;">×</button>
    <h3 style="text-align:center; margin-bottom:14px;">🔑 Құпия сөзді өзгерту</h3>
    <input id="pm-old" type="password" placeholder="Ағымдағы құпия сөз">
    <input id="pm-new" type="password" placeholder="Жаңа құпия сөз (кемінде 6 таңба)">
    <input id="pm-new2" type="password" placeholder="Жаңа құпия сөзді қайталаңыз">
    <button class="btn primary" id="pm-save" type="button" style="width:100%; margin-top:6px;">Сақтау</button>
  </div>`;
  document.body.appendChild(modal);

  const $ = id => document.getElementById(id);

  keyBtn.addEventListener('click', () => {
  // Егер админ кіріп тұрса, бірден админ панельдегі баптауға апарамыз
  if (adminAuthed) {
    openAdmin();
    setTimeout(() => document.querySelector('.tab-btn[data-tab="tab-sec"]')?.click(), 80);
    return;
  }
  $('pm-old').value = $('pm-new').value = $('pm-new2').value = '';
  modal.style.display = 'flex';
  });

  $('pm-close').addEventListener('click', () => modal.style.display = 'none');
  modal.addEventListener('click', e => { if (e.target === modal) modal.style.display = 'none'; });

  $('pm-save').addEventListener('click', async () => {
  const studentName = sessionStorage.getItem('qt_student');
  if (!studentName) return toast('Алдымен жүйеге кіріңіз', 'bad');

  const oldP = $('pm-old').value;
  const newP = $('pm-new').value;
  const newP2 = $('pm-new2').value;

  if (!oldP || !newP || !newP2) return toast('Барлық өрісті толтырыңыз', 'bad');
  if (newP.length < 6) return toast('Жаңа құпия сөз кемінде 6 таңба болсын', 'bad');
  if (newP !== newP2) return toast('Жаңа құпия сөздер сәйкес келмейді', 'bad');
  if (oldP === newP) return toast('Жаңа құпия сөз ескіден өзгеше болуы керек', 'bad');

  $('pm-save').disabled = true;
  const { data, error } = await supabaseClient.rpc('change_student_password', {
    p_name: studentName,
    p_old_pass: oldP,
    p_new_pass: newP
  });
  $('pm-save').disabled = false;

  if (error) return toast('Қате: ' + error.message, 'bad');
  if (!data) return toast('Ағымдағы құпия сөз қате', 'bad');

  modal.style.display = 'none';
  toast('Құпия сөз сәтті өзгертілді! 🎉', 'ok');
  });
})();

/* ===== ТЕСТ КЕЗІНДЕ ҒАНА ҚОРҒАНЫС (КӨШІРУ / СКРИНШОТ / ТЕРЕЗЕДЕН ШЫҒУ) ===== */
(() => {
  const isQuizActive = () => {
  const qSec = document.getElementById('sec-quiz');
  const adminView = document.getElementById('admin-view');
  return qSec && !qSec.classList.contains('hidden') && adminView.classList.contains('hidden');
  };

  // Бет ауысқан сайын қорғанысты қосу/өшіру
  const baseShowSection = window.showSection;
  window.showSection = function (id) {
  baseShowSection(id);
  document.body.classList.toggle('quiz-protected', id === 'sec-quiz');
  document.body.classList.remove('privacy-blur');
  };

  // Тінтуірдің оң жақ батырмасын тек тест кезінде жабу
  document.addEventListener('contextmenu', e => {
  if (isQuizActive()) e.preventDefault();
  });

  // Мәтінді көшіру (Ctrl+C), қию, белгілеу және сүйреуге тыйым салу
  ['copy', 'cut', 'selectstart', 'dragstart'].forEach(evt => {
  document.addEventListener(evt, e => {
    if (isQuizActive()) e.preventDefault();
  });
  });

  // Пернетақта арқылы көшіру мен PrintScreen бұғаттау
  document.addEventListener('keydown', e => {
  if (!isQuizActive()) return;
  const k = e.key.toLowerCase();

  if (e.key === 'PrintScreen') {
    e.preventDefault();
    document.body.classList.add('privacy-blur');
    if (navigator.clipboard) navigator.clipboard.writeText('').catch(() => {});
    toast('Тест кезінде скриншот жасауға тыйым салынған!', 'bad');
    setTimeout(() => document.body.classList.remove('privacy-blur'), 1800);
    return;
  }

  if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'a', 's', 'p', 'u'].includes(k)) {
    e.preventDefault();
  }
  if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c', 's'].includes(k))) {
    e.preventDefault();
  }
  });

  // Студент басқа қойындыға, ChatGPT-ге немесе скриншот құралына ауысса, экранды бұлыңғырлау
  window.addEventListener('blur', () => {
  if (isQuizActive()) document.body.classList.add('privacy-blur');
  });
  window.addEventListener('focus', () => {
  document.body.classList.remove('privacy-blur');
  });
  document.addEventListener('visibilitychange', () => {
  if (isQuizActive() && document.hidden) {
    document.body.classList.add('privacy-blur');
  } else {
    document.body.classList.remove('privacy-blur');
  }
  });
})();

/* ===== ТЕК СҰРАҚ-ЖАУАП (КОНСПЕКТ) РЕЖИМІ ===== */
(() => {
  // 1. Админ панельдегі "Жаңа тест" формасының астына сырғымалы ауыстырғыш қосу
  const testNameInput = document.getElementById('new-test-name');
  if (testNameInput && testNameInput.parentElement) {
  const row = testNameInput.parentElement;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin:12px 0 18px; padding-bottom:14px; border-bottom:1px dashed rgba(255,255,255,0.12);';
  wrap.innerHTML = `
    <label id="conspect-pill" style="display:inline-flex; align-items:center; gap:10px; padding:7px 14px; border-radius:999px; background:rgba(99,102,241,0.12); border:1px solid rgba(99,102,241,0.35); cursor:pointer; font-size:0.85rem; user-select:none; transition:all 0.2s;">
    <input type="checkbox" id="new-test-conspect" style="display:none;">
    <span id="conspect-switch" style="width:34px; height:18px; border-radius:99px; background:rgba(255,255,255,0.2); position:relative; transition:0.25s; flex-shrink:0;">
      <span id="conspect-dot" style="width:14px; height:14px; border-radius:50%; background:#fff; position:absolute; top:2px; left:2px; transition:0.25s;"></span>
    </span>
    <span>📖 <b>Конспект режимі</b> <span class="muted" style="font-size:0.8rem;">(тест пен рейтингсіз)</span></span>
    </label>`;
  row.after(wrap);

  const cb = document.getElementById('new-test-conspect');
  const pill = document.getElementById('conspect-pill');
  const sw = document.getElementById('conspect-switch');
  const dot = document.getElementById('conspect-dot');
  cb.addEventListener('change', () => {
    pill.style.background = cb.checked ? 'rgba(99,102,241,0.28)' : 'rgba(99,102,241,0.12)';
    pill.style.borderColor = cb.checked ? '#818cf8' : 'rgba(99,102,241,0.35)';
    sw.style.background = cb.checked ? '#6366f1' : 'rgba(255,255,255,0.2)';
    dot.style.left = cb.checked ? '18px' : '2px';
  });
  }

  // 2. Тест/Конспект құру
  window.createTest = async function () {
  const subject_id = Number(document.getElementById('new-test-subj').value);
  const name = document.getElementById('new-test-name').value.trim();
  const cb = document.getElementById('new-test-conspect');
  const is_conspect = Boolean(cb && cb.checked);

  if (!name || !subject_id) return toast('Пән мен атауын толтырыңыз', 'bad');
  const { error } = await supabaseClient.from('tests').insert({ subject_id, name, is_conspect });
  if (error) return toast('Қате: ' + error.message, 'bad');

  document.getElementById('new-test-name').value = '';
  if (cb) {
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
  }
  await fetchDatabase();
  refreshAdminUI();
  toast(is_conspect ? 'Конспект қосылды' : 'Тест қосылды', 'ok');
  };

  // 3. Пән ішіндегі тізімде конспектіні «📖 Сұрақтар» деп ерекшелеп көрсету
  const baseSelectSubject = window.selectSubject;
  window.selectSubject = function (id) {
  baseSelectSubject(id);
  const tests = getTestsBySubject(id);
  const list = document.getElementById('tests-list');
  if (!tests.length || !list) return;

  list.innerHTML = tests.map(t => {
    const qCount = getQuestionsByTest(t.id).length;
    const isConsp = Boolean(t.is_conspect);
    const badge = isConsp
    ? `<span style="color:#818cf8; font-weight:600;">📖 Сұрақтар (Конспект)</span> · ${qCount} сұрақ`
    : (qCount > 0 ? `${qCount} сұрақ` : 'Сұрақ қосылмаған');

    return `
    <div class="test-item glass ${qCount === 0 ? 'disabled' : ''}" role="button" tabindex="0"
      onclick="selectTest(${Number(t.id)})" onkeydown="if(event.key==='Enter') selectTest(${Number(t.id)})">
      <div>
      <h4>${isConsp ? '📖 ' : ''}${escapeHtml(t.name)}</h4>
      <span>${badge}</span>
      </div>
      <div class="arrow-badge">→</div>
    </div>`;
  }).join('');
  };

  // 4. Студент басқанда: Конспект болса — тікелей сұрақ-жауап бетін ашу
  const baseSelectTest = window.selectTest;
  window.selectTest = function (id) {
  const t = getTest(id);
  if (t && t.is_conspect) {
    currentTest = t;
    const qs = getQuestionsByTest(id);
    if (!qs.length) return toast('Бұл бөлімде әзірге сұрақ жоқ', 'bad');
    openStudyMode();
    const backBtn = document.querySelector('#sec-study [onclick*="sec-mode"]');
    if (backBtn) backBtn.setAttribute('onclick', "showSection('sec-tests')");
    return;
  }
  const backBtn = document.querySelector('#sec-study [onclick*="sec-tests"]');
  if (backBtn) backBtn.setAttribute('onclick', "showSection('sec-mode')");
  baseSelectTest(id);
  };

  // 5. Админ панельдегі "Сұрақтар" бөлімінде Конспект үшін 4 нұсқаны жасырып, тек "Жауап" өрісін шығару
  const optsWrap = document.getElementById('q-edit-opts');
  if (optsWrap) {
  const ansBox = document.createElement('div');
  ansBox.id = 'q-conspect-ans-wrap';
  ansBox.className = 'hidden';
  ansBox.style.marginTop = '10px';
  ansBox.innerHTML = `
    <label style="display:block; margin-bottom:6px; font-size:0.88rem; color:#818cf8; font-weight:600;">📖 Жауап мәтіні (Конспект)</label>
    <textarea id="q-edit-conspect-ans" rows="3" placeholder="Сұрақтың дайын жауабын жазыңыз..." style="width:100%;"></textarea>`;
  optsWrap.before(ansBox);
  }

  function syncQuestionEditorMode() {
  const testId = Number(document.getElementById('manage-q-test')?.value);
  const t = getTest(testId);
  const isConsp = Boolean(t && t.is_conspect);

  const optsEl = document.getElementById('q-edit-opts');
  const addOptBtn = document.querySelector('#tab-qs [onclick*="addOptionRow"]');
  const optsLabel = optsEl?.previousElementSibling?.previousElementSibling; // "Жауап нұсқалары..." жазуы
  const ansWrap = document.getElementById('q-conspect-ans-wrap');

  if (optsEl) optsEl.classList.toggle('hidden', isConsp);
  if (addOptBtn) addOptBtn.classList.toggle('hidden', isConsp);
  if (optsLabel && optsLabel.tagName === 'LABEL') optsLabel.classList.toggle('hidden', isConsp);
  if (ansWrap) ansWrap.classList.toggle('hidden', !isConsp);
  }

  const baseRefreshAdmin = window.refreshAdminUI;
  window.refreshAdminUI = function () {
  baseRefreshAdmin();
  // Админ тізімінде конспектілерге белгі қою
  document.querySelectorAll('#admin-test-list .admin-row').forEach((row, idx) => {
    const t = store.tests[idx];
    if (t && t.is_conspect) {
    const b = row.querySelector('b');
    if (b && !b.textContent.startsWith('📖')) b.textContent = '📖 ' + b.textContent;
    }
  });
  syncQuestionEditorMode();
  };

  const baseOnManageChange = window.onManageTestChange;
  window.onManageTestChange = function () {
  baseOnManageChange();
  syncQuestionEditorMode();
  };

  const baseResetForm = window.resetQuestionForm;
  window.resetQuestionForm = function () {
  baseResetForm();
  const ansInp = document.getElementById('q-edit-conspect-ans');
  if (ansInp) ansInp.value = '';
  syncQuestionEditorMode();
  };

  const baseEditQuestion = window.editQuestion;
  window.editQuestion = function (id) {
  baseEditQuestion(id);
  syncQuestionEditorMode();
  const q = store.questions.find(x => Number(x.id) === Number(id));
  const t = q ? getTest(q.test_id) : null;
  if (q && t && t.is_conspect) {
    const ansInp = document.getElementById('q-edit-conspect-ans');
    if (ansInp) ansInp.value = Array.isArray(q.options) ? (q.options[0] || '') : '';
  }
  };

  const baseSaveQuestion = window.saveQuestion;
  window.saveQuestion = async function () {
  const test_id = Number(document.getElementById('manage-q-test').value);
  const t = getTest(test_id);
  if (!t || !t.is_conspect) return baseSaveQuestion();

  const text = document.getElementById('q-edit-text').value.trim();
  const ans = (document.getElementById('q-edit-conspect-ans')?.value || '').trim();
  if (!text) return toast('Сұрақ мәтінін жазыңыз', 'bad');
  if (!ans) return toast('Жауап мәтінін жазыңыз', 'bad');

  const payload = { test_id, text, options: [ans, '—'], correct: 0 };
  const { error } = editingQuestionId !== null
    ? await supabaseClient.from('questions').update(payload).eq('id', editingQuestionId)
    : await supabaseClient.from('questions').insert(payload);

  if (error) return toast('Қате: ' + error.message, 'bad');
  toast(editingQuestionId !== null ? 'Сұрақ жаңартылды' : 'Сұрақ қосылды', 'ok');
  await fetchDatabase();
  resetQuestionForm();
  refreshAdminUI();
  };
})();

/* ===== ИМПОРТТЫ АВТОМАТТЫ ТАЗАЛАУ ЖӘНЕ АЛДЫН АЛА ТЕКСЕРУ (PREVIEW) ===== */
(() => {
  // 1. Кез келген JS код қалдықтары мен артық таңбаларды тазалайтын сүзгі
  function cleanImportedText(str) {
  return String(str ?? '')
    .replace(/<[^>]*>/g, ' ') // HTML тегтерді алу
    .replace(/^[\s);}\/\\-]+/, '') // Басындағы ); }, // сияқты қоқыстарды алу
    .replace(/^(?:let|const|var)\s+\w+\s*=\s*["'`]?/i, '') // Басындағы let text=" сөзін алу
    .replace(/["'`];\s*(?:const|let|var|function|try|for|if|window|document)\b[\s\S]*$/i, '') // Соңындағы JS кодты қию
    .replace(/\s+/g, ' ')
    .trim();
  }

  function sanitizeRows(rawRows, testId) {
  const seen = new Set();
  const clean = [];

  rawRows.forEach(r => {
    const text = cleanImportedText(r.text).replace(/^\d+[.)]\s*/, '');
    const options = (Array.isArray(r.options) ? r.options : []).map(o => cleanImportedText(o));
    const correct = Number(r.correct);

    if (!text || text.length < 2) return;
    if (options.length < 2 || options.some(o => !o)) return;
    if (Number.isNaN(correct) || correct < 0 || correct >= options.length) return;
    if (text === options[0]) return;

    // Бір файлдың ішінде қайталанған сұрақтарды өткізіп жіберу
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    clean.push({ test_id: testId, text, options, correct });
  });

  return clean;
  }

  // 2. Сақтау алдында 1-ші және соңғы сұрақты экранда көрсету
  function showImportPreview(rows, testId, sourceLabel, onConfirm) {
  const statusEl = document.getElementById('import-status');
  const targetTest = getTest(testId);
  const isConspTarget = Boolean(targetTest && targetTest.is_conspect);
  const isConspData = rows[0]?.options?.[1] === '—';

  let warnHtml = '';
  if (isConspTarget && !isConspData) {
    warnHtml = `<div style="color:#fbbf24; margin-bottom:8px;">⚠️ Ескерту: Сіз <b>Конспект</b> бөліміне 4 нұсқалы тест салып жатырсыз.</div>`;
  } else if (!isConspTarget && isConspData) {
    warnHtml = `<div style="color:#fbbf24; margin-bottom:8px;">⚠️ Ескерту: Бұл файлда A/B/C/D нұсқалары жоқ (Конспект файлы). Оны <b>Конспект режимі</b> қосулы бөлімге салған дұрыс!</div>`;
  }

  const first = rows[0];
  const last = rows[rows.length - 1];

  statusEl.className = 'import-status';
  statusEl.innerHTML = `
    <div style="text-align:left; font-size:0.88rem; line-height:1.45;">
    <div style="margin-bottom:8px; font-weight:600; color:#60a5fa;">
      📋 Тексеру (${escapeHtml(sourceLabel)}): тазаланған ${rows.length} сұрақ дайын
    </div>
    ${warnHtml}
    <div style="background:rgba(0,0,0,0.22); padding:10px; border-radius:10px; margin-bottom:6px;">
      <div class="muted small">1-сұрақ үлгісі:</div>
      <div><b>1.</b> ${escapeHtml(first.text)}</div>
      <div style="color:#4ade80; font-size:0.82rem;">✓ ${escapeHtml(first.options[first.correct])}</div>
    </div>
    <div style="background:rgba(0,0,0,0.22); padding:10px; border-radius:10px; margin-bottom:10px;">
      <div class="muted small">Соңғы (${rows.length}-ші) сұрақ үлгісі:</div>
      <div><b>${rows.length}.</b> ${escapeHtml(last.text)}</div>
      <div style="color:#4ade80; font-size:0.82rem;">✓ ${escapeHtml(last.options[last.correct])}</div>
    </div>
    <div style="display:flex; gap:8px;">
      <button type="button" id="imp-confirm-btn" class="btn primary" style="flex:1;">✅ Базаға сақтау (${rows.length})</button>
      <button type="button" id="imp-cancel-btn" class="btn" style="background:rgba(255,255,255,0.1);">❌ Болдырмау</button>
    </div>
    </div>`;

  document.getElementById('imp-confirm-btn').onclick = async () => {
    const btn = document.getElementById('imp-confirm-btn');
    btn.disabled = true;
    btn.textContent = 'Сақталуда...';
    await onConfirm();
  };

  document.getElementById('imp-cancel-btn').onclick = () => {
    setImportStatus('Импорт тоқтатылды.', '');
  };
  }

  // 3. Файлдан жүктеуді жаңарту
  window.processImportFile = async function (file) {
  const test_id = Number(document.getElementById('imp-test-select').value);
  if (!test_id) return toast('Алдымен тестті таңдаңыз', 'bad');

  setImportStatus(`«${file.name}» файлы талдануда...`);
  let raw = '';
  try {
    raw = await file.text();
  } catch (e) {
    setImportStatus('Файлды оқу мүмкін болмады.', 'bad');
    return toast('Файлды оқу қатесі', 'bad');
  }

  const isJson = /\.json$/i.test(file.name) && !/^\s*</.test(raw);
  let rawRows = [];

  try {
    if (isJson) {
    const data = JSON.parse(raw);
    const arr = Array.isArray(data) ? data : (Array.isArray(data?.questions) ? data.questions : []);
    rawRows = arr;
    } else {
    rawRows = parseHtmlQuestions(raw).items;
    }
  } catch (err) {
    setImportStatus('Файл форматы қате: ' + err.message, 'bad');
    return toast('Файлды талдау қатесі', 'bad');
  }

  const cleanRows = sanitizeRows(rawRows, test_id);
  if (!cleanRows.length) {
    setImportStatus('Файлдан жарамды сұрақ табылмады.', 'bad');
    return toast('Сұрақ табылмады', 'bad');
  }

  showImportPreview(cleanRows, test_id, file.name, async () => {
    const error = await insertQuestionsInChunks(cleanRows);
    if (error) {
    setImportStatus('Базаға сақтау қатесі: ' + error.message, 'bad');
    return toast('Сақтау қатесі', 'bad');
    }
    await fetchDatabase();
    refreshAdminUI();
    setImportStatus(`«${file.name}»: ${cleanRows.length} сұрақ сәтті сақталды!`, 'ok');
    toast(`${cleanRows.length} сұрақ қосылды!`, 'ok');
  });
  };
})();

/* ===== АДМИН ПАНЕЛЬ: СТУДЕНТТЕР МЕН РЕЙТИНГТІ БАСҚАРУ ===== */
(() => {
  const tabsBar = document.querySelector('.admin-tabs');
  const dash = document.getElementById('admin-dashboard');
  if (!tabsBar || !dash) return;

  // 1. Жаңа қойынды (Tab) батырмасын қосу
  const tabBtn = document.createElement('button');
  tabBtn.type = 'button';
  tabBtn.className = 'tab-btn';
  tabBtn.dataset.tab = 'tab-students';
  tabBtn.textContent = '👥 Студенттер';
  tabsBar.appendChild(tabBtn);

  // 2. Жаңа панель жасау
  const panel = document.createElement('div');
  panel.id = 'tab-students';
  panel.className = 'admin-panel glass hidden';
  panel.innerHTML = `
  <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
    <h3>👥 Тіркелген студенттер <span id="st-total-count" class="muted small"></span></h3>
    <input id="st-search-inp" placeholder="🔍 Аты-жөні бойынша іздеу..." style="max-width:250px;">
  </div>
  <div id="admin-students-list" class="admin-list" style="max-height:360px; overflow-y:auto; margin-bottom:22px;">
    <p class="muted small">Жүктелуде...</p>
  </div>

  <div style="border-top:1px dashed rgba(255,255,255,0.15); padding-top:18px;">
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
    <h3>🏆 Соңғы тест нәтижелері (Рейтинг)</h3>
    <button type="button" id="btn-clear-all-results" class="btn-sm danger">🗑 Барлық рейтингті тазалау</button>
    </div>
    <div id="admin-results-list" class="admin-list" style="max-height:280px; overflow-y:auto;">
    <p class="muted small">Жүктелуде...</p>
    </div>
  </div>`;
  dash.appendChild(panel);

  // Таб басылғанда іске қосу
  tabBtn.addEventListener('click', () => {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.admin-panel').forEach(p => p.classList.add('hidden'));
  tabBtn.classList.add('active');
  panel.classList.remove('hidden');
  loadAdminStudentsAndResults();
  });

  let allStudents = [];

  async function loadAdminStudentsAndResults() {
  const stBox = document.getElementById('admin-students-list');
  const resBox = document.getElementById('admin-results-list');
  stBox.innerHTML = '<p class="muted small">Жүктелуде...</p>';
  resBox.innerHTML = '<p class="muted small">Жүктелуде...</p>';

  // Студенттерді жүктеу
  const { data: stData, error: stErr } = await supabaseClient.rpc('admin_get_students');
  if (stErr) {
    stBox.innerHTML = `<p class="muted small">Қате: ${escapeHtml(stErr.message)}</p>`;
  } else {
    allStudents = stData || [];
    document.getElementById('st-total-count').textContent = `(${allStudents.length})`;
    renderStudentsList();
  }

  // Соңғы 50 нәтижені жүктеу
  const { data: resData } = await supabaseClient
    .from('results')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (!resData || !resData.length) {
    resBox.innerHTML = '<p class="muted small">Әзірге тест нәтижелері жоқ.</p>';
  } else {
    const modeMap = { blitz: '⚡ Блиц', mid: '🔥 Орташа', full: '🎯 Толық' };
    resBox.innerHTML = resData.map(r => {
    const t = getTest(r.test_id);
    const name = r.student_name.replace(/\b\w/g, l => l.toUpperCase());
    return `
      <div class="admin-row">
      <div class="admin-row-body">
        <b>${escapeHtml(name)}</b> — <span style="color:#4ade80; font-weight:600;">${r.percent}% (${r.score}/${r.total})</span>
        <div class="muted small">${t ? escapeHtml(t.name) : 'Тест'} · ${modeMap[r.mode] || r.mode}</div>
      </div>
      <div class="admin-row-actions">
        <button class="btn-sm danger" type="button" onclick="adminDelResult(${Number(r.id)})">Өшіру</button>
      </div>
      </div>`;
    }).join('');
  }
  }

  function renderStudentsList() {
  const stBox = document.getElementById('admin-students-list');
  const term = (document.getElementById('st-search-inp')?.value || '').trim().toLowerCase();
  const list = term ? allStudents.filter(s => s.full_name.includes(term)) : allStudents;

  if (!list.length) {
    stBox.innerHTML = '<p class="muted small">Студент табылмады.</p>';
    return;
  }

  stBox.innerHTML = list.map((s, i) => {
    const name = s.full_name.replace(/\b\w/g, l => l.toUpperCase());
    const date = s.created_at ? new Date(s.created_at).toLocaleDateString('kk-KZ') : '';
    return `
    <div class="admin-row">
      <div class="admin-row-body">
      <b>${i + 1}. ${escapeHtml(name)}</b>
      <div class="muted small">Тіркелген күні: ${date}</div>
      </div>
      <div class="admin-row-actions">
      <button class="btn-sm ghost" type="button" title="Жаңа пароль беру" onclick="adminResetStPass('${escapeHtml(s.full_name)}')">🔑 Пароль</button>
      <button class="btn-sm danger" type="button" title="Аккаунтты өшіру" onclick="adminDelStudent(${Number(s.id)}, '${escapeHtml(name)}')">🗑</button>
      </div>
    </div>`;
  }).join('');
  }

  document.getElementById('st-search-inp')?.addEventListener('input', renderStudentsList);

  // Студент паролін жаңарту
  window.adminResetStPass = async function (fullName) {
  const newPass = prompt(`«${fullName.toUpperCase()}» үшін жаңа құпия сөз енгізіңіз:`);
  if (!newPass || !newPass.trim()) return;
  const { error } = await supabaseClient.rpc('add_student', { p_name: fullName, p_pass: newPass.trim() });
  if (error) return toast('Қате: ' + error.message, 'bad');
  toast('Студенттің паролі жаңартылды!', 'ok');
  };

  // Студентті өшіру
  window.adminDelStudent = async function (id, displayName) {
  if (!confirm(`«${displayName}» аккаунтын өшіруге сенімдісіз бе?`)) return;
  const { error } = await supabaseClient.rpc('admin_delete_student', { p_id: id });
  if (error) return toast('Қате: ' + error.message, 'bad');
  toast('Студент өшірілді', 'ok');
  loadAdminStudentsAndResults();
  };

  // Жеке нәтижені өшіру
  window.adminDelResult = async function (id) {
  const { error } = await supabaseClient.from('results').delete().eq('id', id);
  if (error) return toast('Қате: ' + error.message, 'bad');
  toast('Нәтиже өшірілді', 'ok');
  loadAdminStudentsAndResults();
  };

  // Барлық рейтингті тазалау
  document.getElementById('btn-clear-all-results')?.addEventListener('click', async () => {
  if (!confirm('Лидерлер тақтасындағы БАРЛЫҚ нәтижелерді өшіруге сенімдісіз бе?')) return;
  const { error } = await supabaseClient.from('results').delete().neq('id', 0);
  if (error) return toast('Қате: ' + error.message, 'bad');
  toast('Барлық рейтинг тазаланды', 'ok');
  loadAdminStudentsAndResults();
  });
})();

/* ===== ЖАУАП НҰСҚАЛАРЫН АРАЛАСТЫРУ (ТЕК ТЕСТТЕР ҮШІН) ===== */
(() => {
  const baseStartQuiz = window.startQuiz;
  window.startQuiz = function (limit, customList = null) {
  // 1. Бастапқы тестті іске қосамыз (сұрақтар таңдалып, реті араласады)
  baseStartQuiz(limit, customList);

  // 2. Егер бұл конспект болса немесе сұрақ жоқ болса, тиіспейміз
  if ((currentTest && currentTest.is_conspect) || !quizState.questions.length) return;

  // 3. Әр сұрақтың ішіндегі A, B, C, D нұсқаларын араластырып, дұрыс жауап индексін жаңартамыз
  quizState.questions = quizState.questions.map(q => {
    if (!Array.isArray(q.options) || q.options.length < 2) return q;

    const cleaned = cleanOptionsList(q.options);
    const pairs = cleaned.map((text, idx) => ({
    text,
    isCorrect: idx === Number(q.correct)
    }));

    // Нұсқаларды кездейсоқ орын ауыстыру
    for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
    }

    return {
    ...q,
    options: pairs.map(p => p.text),
    correct: pairs.findIndex(p => p.isCorrect)
    };
  });

  // Бірінші сұрақты жаңа араласқан нұсқаларымен қайта сызу
  renderQuestion();
  };
})();

/* ===== КОНСПЕКТ ІЗДЕУІ (ТЕК СҰРАҚТАРДЫҢ ІШІНЕН ІЗДЕУ + САРЫ ТҮСПЕН БЕЛГІЛЕУ) ===== */
(() => {
  let currentHighlightRegex = null;

  function highlightText(rawText) {
  const safe = escapeHtml(rawText);
  if (!currentHighlightRegex) return safe;
  return safe.replace(currentHighlightRegex, match =>
    `<mark style="background:rgba(250,204,21,0.32); color:#fef08a; padding:1px 4px; border-radius:4px;">${match}</mark>`
  );
  }

  window.renderStudyList = function (list) {
  const box = document.getElementById('study-list');
  if (!list.length) {
    box.innerHTML = `<div class="empty-state glass"><div class="big">🔍</div><p>Ештеңе табылмады.</p></div>`;
    return;
  }
  // Сары белгілеу тек сұрақ мәтініне (q.text) қолданылады, жауап таза күйінде қалады
  box.innerHTML = list.map((q, i) => `
    <div class="study-item glass">
    <div class="sq">${i + 1}. ${highlightText(q.text)}</div>
    <div class="sa"><span>✓</span><span>${escapeHtml(safeOption(q, q.correct))}</span></div>
    </div>`).join('');
  };

  window.filterStudy = function () {
  if (!currentTest) return;
  const rawTerm = document.getElementById('study-search').value.trim().toLowerCase();
  const allQs = getQuestionsByTest(currentTest.id);

  if (!rawTerm) {
    currentHighlightRegex = null;
    renderStudyList(allQs);
    return;
  }

  // Егер тек сан жазылса (мысалы "3" немесе "11"), тек билет нөмірінен іздеу
  if (/^\d+$/.test(rawTerm)) {
    const ticketRegex = new RegExp(`^${rawTerm}(?:\\s*-\\s*билет|[.)\\s-])`, 'i');
    currentHighlightRegex = new RegExp(`^(${rawTerm}(?:\\s*-\\s*билет)?)`, 'i');
    const filtered = allQs.filter(q => ticketRegex.test(String(q.text || '').trim()));
    renderStudyList(filtered);
    return;
  }

  let pattern = rawTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (/^\d/.test(rawTerm)) pattern = '(?:^|(?<=[^0-9]))' + pattern;
  if (/\d$/.test(rawTerm)) pattern = pattern + '(?:(?=$)|(?=[^0-9]))';

  const testRegex = new RegExp(pattern, 'i');
  currentHighlightRegex = new RegExp(pattern, 'gi');

  // Тек сұрақтың өзінен (q.text) іздеу
  const filtered = allQs.filter(q => testRegex.test(String(q.text || '')));

  renderStudyList(filtered);
  };
})();