// ============================================================================
// Game 6: 🎬⚡ سباق خمن الإيموجي (Live Emoji Speed Race — Lazy Loaded!)
// ============================================================================

import { shuffleArray } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const EMOJI_PUZZLES = [
  // أفلام وكرتون
  { id: 'e1', cat: 'أفلام وكرتون 🎬', clue: '🦁 👑 🌅', answer: 'الأسد الملك', decoys: ['الغابة السعيدة', 'نمر الصحراء', 'طرزان'] },
  { id: 'e2', cat: 'أفلام وكرتون 🎬', clue: '❄️ 👸 ⛄', answer: 'فروزن (ملكة الثلج)', decoys: ['الأميرة النائمة', 'سندريلا', 'رجل الثلج'] },
  { id: 'e3', cat: 'أفلام وكرتون 🎬', clue: '🐱 🐭 🧀', answer: 'توم وجيري', decoys: ['غارفيلد', 'ميكي ماوس', 'ألفين والسناجب'] },
  { id: 'e4', cat: 'أفلام وكرتون 🎬', clue: '🕷️ 🧑 🏙️', answer: 'سبايدرمان', decoys: ['باتمان', 'سوبرمان', 'أيرون مان'] },
  { id: 'e5', cat: 'أفلام وكرتون 🎬', clue: '🚢 🧊 💔', answer: 'تايتانيك', decoys: ['قراصنة الكاريبي', 'الجزيرة المفقودة', 'رحلة البحر'] },
  { id: 'e6', cat: 'أفلام وكرتون 🎬', clue: '🧞 🪔 🐒', answer: 'علاء الدين', decoys: ['سندباد', 'علي بابا', 'هرقل'] },
  { id: 'e7', cat: 'أفلام وكرتون 🎬', clue: '🐼 🥋 🍜', answer: 'كونغ فو باندا', decoys: ['مولان', 'ناروتو', 'سلاحف النينجا'] },
  { id: 'e8', cat: 'أفلام وكرتون 🎬', clue: '🐟 🔍 🌊', answer: 'البحث عن نيمو', decoys: ['حورية البحر', 'سبونج بوب', 'القرش المفترس'] },
  { id: 'e9', cat: 'أفلام وكرتون 🎬', clue: '🦇 🌃 🚗', answer: 'باتمان', decoys: ['الجوكر', 'فلاش', 'سبايدرمان'] },
  { id: 'e10', cat: 'أفلام وكرتون 🎬', clue: '🏠 🎈 👴', answer: 'فيلم Up (فوق)', decoys: ['البيت المسكون', 'أليس في بلاد العجائب', 'بينوكيو'] },
  { id: 'e11', cat: 'أفلام وكرتون 🎬', clue: '👠 🕛 🎃', answer: 'سندريلا', decoys: ['بياض الثلج', 'رابونزل', 'الأميرة والضفدع'] },
  { id: 'e12', cat: 'أفلام وكرتون 🎬', clue: '🐀 👨‍🍳 🇫🇷', answer: 'الفأر الطباخ (راتاتوي)', decoys: ['توم وجيري', 'المطبخ السري', 'القط ذو الحذاء'] },
  { id: 'e13', cat: 'أفلام وكرتون 🎬', clue: '⚡ 👓 🦉', answer: 'هاري بوتر', decoys: ['سيد الخواتم', 'المحقق كونان', 'ساحر أوز'] },
  { id: 'e14', cat: 'أفلام وكرتون 🎬', clue: '🧽 🍍 🦀', answer: 'سبونج بوب', decoys: ['غامبول', 'وقت المغامرة', 'المحقق كونان'] },
  { id: 'e15', cat: 'أفلام وكرتون 🎬', clue: '🏴‍☠️ 🧭 ⚓', answer: 'ون بيس / قراصنة الكاريبي', decoys: ['جزيرة الكنز', 'رحلة السندباد', 'الغواصة الصفراء'] },
  { id: 'e16', cat: 'أفلام وكرتون 🎬', clue: '🍎 😴 👸', answer: 'بياض الثلج', decoys: ['سندريلا', 'فروزن', 'مولان'] },
  { id: 'e17', cat: 'أفلام وكرتون 🎬', clue: '👦 👓 🕵️', answer: 'المحقق كونان', decoys: ['شرلوك هولمز', 'هاري بوتر', 'لوفي'] },
  { id: 'e18', cat: 'أفلام وكرتون 🎬', clue: '🦖 🏝️ 🚙', answer: 'الحديقة الجوراسية', decoys: ['كينغ كونغ', 'جومانجي', 'عصر الجليد'] },

  // أكلات ومشروبات
  { id: 'e19', cat: 'أكل ومشروبات 🍓', clue: '🍕 🇮🇹 🧀', answer: 'بيتزا إيطالية', decoys: ['لازانيا', 'باستا ألفريدو', 'فطيرة جبن'] },
  { id: 'e20', cat: 'أكل ومشروبات 🍓', clue: '🍓 🍦 ☀️', answer: 'آيسكريم فراولة', decoys: ['عصير بطيخ', 'كيك توت', 'ميلك شيك فانيلا'] },
  { id: 'e21', cat: 'أكل ومشروبات 🍓', clue: '☕ 🌙 🌧️', answer: 'قهوة ليلية تحت المطر', decoys: ['فطور صباحي', 'شاي أخضر', 'سهرة سينما'] },
  { id: 'e22', cat: 'أكل ومشروبات 🍓', clue: '🍔 🍟 🥤', answer: 'وجبة برجر سريعة', decoys: ['شاورما', 'ساندويش جبن', 'بيتزا عائلية'] },
  { id: 'e23', cat: 'أكل ومشروبات 🍓', clue: '🍣 🥢 🇯🇵', answer: 'سوشي ياباني', decoys: ['نودلز صيني', 'أرز بالخضار', 'سمك مشوي'] },
  { id: 'e24', cat: 'أكل ومشروبات 🍓', clue: '🍿 🎬 🛋️', answer: 'فشار وسهرة أفلام', decoys: ['عشاء فاخر', 'حفلة شواء', 'رحلة تخييم'] },
  { id: 'e25', cat: 'أكل ومشروبات 🍓', clue: '🥞 🍯 🧈', answer: 'بانكيك بالعسل', decoys: ['كرواسون بالجبن', 'دونات شوكولاتة', 'كيكة ليمون'] },
  { id: 'e26', cat: 'أكل ومشروبات 🍓', clue: '🍵 🌿 🧁', answer: 'ماتشا وكب كيك', decoys: ['قهوة تركية', 'شاي بالنعناع', 'عصير مانجو'] },

  // أمثال، أشياء ومدن
  { id: 'e27', cat: 'مدن وعالم 🌍', clue: '🗼 🥐 💖', answer: 'باريس (مدينة الحب)', decoys: ['لندن', 'روما', 'إسطنبول'] },
  { id: 'e28', cat: 'مدن وعالم 🌍', clue: '🐪 🔺 ☀️', answer: 'الأهرامات (مصر)', decoys: ['الصحراء الكبرى', 'دبي', 'البتراء'] },
  { id: 'e29', cat: 'مدن وعالم 🌍', clue: '🌸 🚅 🗾', answer: 'اليابان (طوكيو)', decoys: ['كوريا الجنوبية', 'سويسرا', 'الصين'] },
  { id: 'e30', cat: 'مدن وعالم 🌍', clue: '⏰ 🎡 ☔', answer: 'لندن (بيغ بن)', decoys: ['نيويورك', 'باريس', 'برلين'] },
  { id: 'e31', cat: 'أمثال ومواقف ✨', clue: '⏰ 💨 🏃', answer: 'الوقت كالسيف / سباق الزمن', decoys: ['ماراثون رياضي', 'تأخر عن المدرسة', 'ساعة ذكية'] },
  { id: 'e32', cat: 'أمثال ومواقف ✨', clue: '🦉 💻 ☕', answer: 'سهران على اللابتوب', decoys: ['عمل صباحي', 'رحلة برية', 'نوم عميق'] },
  { id: 'e33', cat: 'أمثال ومواقف ✨', clue: '🌧️ 🌈 ☀️', answer: 'قوس قزح بعد المطر', decoys: ['عاصفة ثلجية', 'غروب الشمس', 'إعصار بحري'] },
  { id: 'e34', cat: 'أمثال ومواقف ✨', clue: '🎂 🕯️ 🎁', answer: 'حفلة عيد ميلاد', decoys: ['حفلة تخرج', 'ليلة العيد', 'حفل زفاف'] },
  { id: 'e35', cat: 'أمثال ومواقف ✨', clue: '📱 🔋 🪫', answer: 'البطارية تخلص بسرعة!', decoys: ['تحديث الهاتف', 'مكالمة طويلة', 'إشعار جديد'] },
  { id: 'e36', cat: 'أمثال ومواقف ✨', clue: '🏖️ 🕶️ 🥥', answer: 'إجازة على الشاطئ', decoys: ['تزلج على الجليد', 'تخييم في الغابة', 'جولة متاحف'] },
  { id: 'e37', cat: 'أمثال ومواقف ✨', clue: '🎧 🚶 🌙', answer: 'مشي بالليل مع موسيقى', decoys: ['حفلة صاخبة', 'سباق جري', 'نوم مبكر'] },
  { id: 'e38', cat: 'أمثال ومواقف ✨', clue: '💌 🦋 💓', answer: 'فراشات ورسالة لطيفة', decoys: ['بريد إلكتروني رسمي', 'فواتير الشهر', 'خبر عاجل'] },
  { id: 'e39', cat: 'تقنية وألعاب 🎮', clue: '👻 🟡 🍒', answer: 'باك مان (Pac-Man)', decoys: ['سوبر ماريو', 'سونيك', 'ماينكرافت'] },
  { id: 'e40', cat: 'تقنية وألعاب 🎮', clue: '🍄 👨 🔴', answer: 'سوبر ماريو', decoys: ['ماينكرافت', 'بوكيمون', 'فورتنايت'] },
  { id: 'e41', cat: 'تقنية وألعاب 🎮', clue: '⛏️ 🟩 💎', answer: 'ماينكرافت', decoys: ['روبلوكس', 'تتريس', 'فيفا'] },
  { id: 'e42', cat: 'تقنية وألعاب 🎮', clue: '⚽ 🥅 🏆', answer: 'كأس العالم لكرة القدم', decoys: ['كرة السلة', 'التنس الأرضي', 'الألعاب الأولمبية'] },
];

const TOTAL_ROUNDS = 8;

export function createEmojiRaceGame(ctx) {
  let rounds = []; // [{ puzzle, options: string[] }]
  let idx = 0;
  let scores = { host: 0, guest: 0 };
  let roundSolved = false;
  let freezeUntil = 0;
  let roundStartTs = 0;
  let timeLeft = 15;
  let timerId = null;
  let botTimer = null;
  let nextTimer = null;

  const elRoundPill = document.getElementById('er-round-pill');
  const elTimerPill = document.getElementById('er-timer-pill');
  const elP1Label = document.getElementById('er-p1-label');
  const elP2Label = document.getElementById('er-p2-label');
  const elP1Score = document.getElementById('er-p1-score');
  const elP2Score = document.getElementById('er-p2-score');

  const elPlayArea = document.getElementById('er-play-area');
  const elSummary = document.getElementById('er-summary');
  const elCat = document.getElementById('er-cat');
  const elClue = document.getElementById('er-clue');
  const elFeedback = document.getElementById('er-feedback');
  const elOptions = document.getElementById('er-options');

  const elFinalEmoji = document.getElementById('er-final-emoji');
  const elFinalTitle = document.getElementById('er-final-title');
  const elFinalDesc = document.getElementById('er-final-desc');

  function clearTimers() {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
    if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
  }

  function playerByRole(role) {
    return role === ctx.getMyRole() ? ctx.getMe() : ctx.getPartner();
  }

  function updateScoresUI() {
    const h = playerByRole('host');
    const g = playerByRole('guest');
    elP1Label.textContent = `${h.avatar} ${h.name}`;
    elP2Label.textContent = `${g.avatar} ${g.name}`;
    elP1Score.textContent = String(scores.host);
    elP2Score.textContent = String(scores.guest);
  }

  function startMatch(broadcast = false, remotePlan = null) {
    clearTimers();
    scores = { host: 0, guest: 0 };
    idx = 0;

    if (remotePlan) {
      rounds = remotePlan
        .map((item) => {
          const p = EMOJI_PUZZLES.find((x) => x.id === item.id);
          return p ? { puzzle: p, options: item.options } : null;
        })
        .filter(Boolean);
    } else {
      const picked = shuffleArray(EMOJI_PUZZLES).slice(0, TOTAL_ROUNDS);
      rounds = picked.map((puzzle) => ({
        puzzle,
        options: shuffleArray([puzzle.answer, ...puzzle.decoys]),
      }));
    }

    if (broadcast) {
      ctx.send({
        type: 'er_start',
        plan: rounds.map((r) => ({ id: r.puzzle.id, options: r.options })),
      });
    }

    elSummary.classList.add('hidden');
    elPlayArea.classList.remove('hidden');
    updateScoresUI();
    renderRound();
  }

  function renderRound() {
    clearTimers();
    if (idx >= rounds.length) {
      showFinalSummary();
      return;
    }

    const current = rounds[idx];
    roundSolved = false;
    freezeUntil = 0;
    roundStartTs = performance.now();
    timeLeft = 15;

    elRoundPill.textContent = `جولة ${idx + 1} / ${rounds.length}`;
    elTimerPill.textContent = '⏱ 15';
    elCat.textContent = current.puzzle.cat;
    elClue.textContent = current.puzzle.clue;
    elFeedback.textContent = '⚡ من يضغط الإجابة الصحيحة أولاً يفوز بالنقاط!';
    elFeedback.className = 'er-feedback';

    elOptions.innerHTML = '';
    current.options.forEach((optText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'er-opt-btn';
      btn.textContent = optText;
      btn.addEventListener('click', () => handleTap(optText, btn));
      elOptions.appendChild(btn);
    });

    timerId = setInterval(() => {
      if (roundSolved) {
        clearInterval(timerId);
        return;
      }
      timeLeft -= 1;
      elTimerPill.textContent = `⏱ ${Math.max(0, timeLeft)}`;
      if (timeLeft <= 0) {
        clearInterval(timerId);
        if (ctx.getMyRole() === 'host' || ctx.isDemo()) {
          ctx.send({ type: 'er_timeout', roundIdx: idx });
          resolveRoundTimeout(idx);
        }
      }
    }, 1000);

    // Demo Mode: Mishmish races you with human-like reaction speed!
    if (ctx.isDemo()) {
      const botMs = 2900 + Math.random() * 3400;
      botTimer = setTimeout(() => {
        if (roundSolved) return;
        resolveRoundWin(idx, 'guest', Number((botMs / 1000).toFixed(1)));
      }, botMs);
    }
  }

  function handleTap(choiceText, btnEl) {
    if (roundSolved) return;
    if (Date.now() < freezeUntil) {
      showToast('⏳ انتظر لحظة بعد الإجابة الخاطئة!');
      return;
    }

    const current = rounds[idx];
    if (choiceText === current.puzzle.answer) {
      const elapsedSec = Number(((performance.now() - roundStartTs) / 1000).toFixed(1));
      ctx.send({ type: 'er_win', roundIdx: idx, winnerRole: ctx.getMyRole(), sec: elapsedSec });
      resolveRoundWin(idx, ctx.getMyRole(), elapsedSec);
    } else {
      // Wrong tap -> 1.4s freeze penalty
      freezeUntil = Date.now() + 1400;
      btnEl.classList.add('is-wrong');
      btnEl.disabled = true;
      sfx.alarm();
      elFeedback.textContent = '❌ إجابة خاطئة! تجميد سريع 1.4 ثانية...';
      elFeedback.className = 'er-feedback is-bad';
    }
  }

  function resolveRoundWin(roundIdx, winnerRole, sec) {
    if (roundIdx !== idx || roundSolved) return;
    roundSolved = true;
    clearTimers();

    const current = rounds[idx];
    const ptsGained = sec <= 3.5 ? 20 : 15;
    scores[winnerRole] += ptsGained;
    updateScoresUI();

    elOptions.querySelectorAll('.er-opt-btn').forEach((b) => {
      b.disabled = true;
      if (b.textContent === current.puzzle.answer) b.classList.add('is-correct');
    });

    const winP = playerByRole(winnerRole);
    elFeedback.textContent = `⚡ ${winP.avatar} ${winP.name} سبقك في ${sec}ث! (+${ptsGained} نقطة)`;
    elFeedback.className = 'er-feedback is-good';

    if (winnerRole === ctx.getMyRole()) {
      sfx.match();
      launchConfetti(32);
      spawnFloatingEmoji('⚡', 3);
    } else {
      sfx.soft();
    }

    nextTimer = setTimeout(() => {
      idx += 1;
      renderRound();
    }, 2000);
  }

  function resolveRoundTimeout(roundIdx) {
    if (roundIdx !== idx || roundSolved) return;
    roundSolved = true;
    clearTimers();

    const current = rounds[idx];
    elOptions.querySelectorAll('.er-opt-btn').forEach((b) => {
      b.disabled = true;
      if (b.textContent === current.puzzle.answer) b.classList.add('is-correct');
    });
    elFeedback.textContent = `⏰ انتهى الوقت! الإجابة كانت: «${current.puzzle.answer}»`;
    elFeedback.className = 'er-feedback';
    sfx.soft();

    nextTimer = setTimeout(() => {
      idx += 1;
      renderRound();
    }, 2000);
  }

  function showFinalSummary() {
    clearTimers();
    elPlayArea.classList.add('hidden');
    elSummary.classList.remove('hidden');

    if (scores.host === scores.guest) {
      elFinalEmoji.textContent = '🤝⚡';
      elFinalTitle.textContent = 'تعادل بسرعة البرق!';
      elFinalDesc.textContent = `كلاكما جمع ${scores.host} نقطة — سرعة بديهة مذهلة!`;
      ctx.addScores(1, 1);
      sfx.match();
      launchConfetti(50);
    } else {
      const winnerRole = scores.host > scores.guest ? 'host' : 'guest';
      const winP = playerByRole(winnerRole);
      elFinalEmoji.textContent = '🏆⚡';
      elFinalTitle.textContent = `الأسرع والأذكى: ${winP.avatar} ${winP.name}!`;
      elFinalDesc.textContent = `النتيجة النهائية: ${scores.host} مقابل ${scores.guest} نقطة!`;
      if (winnerRole === ctx.getMyRole()) ctx.addScores(2, 0);
      else ctx.addScores(0, 2);
      sfx.win();
      launchConfetti(75);
      spawnFloatingEmoji('🏆', 5);
    }
  }

  document.getElementById('btn-er-replay').addEventListener('click', () => {
    sfx.pop();
    startMatch(true);
  });

  return {
    open() {
      if (ctx.getMyRole() === 'host' || ctx.isDemo()) {
        startMatch(true);
      } else {
        updateScoresUI();
        elSummary.classList.add('hidden');
        elPlayArea.classList.remove('hidden');
        elClue.textContent = '⏳';
        elFeedback.textContent = 'جاري تحضير ألغاز الإيموجي... ⚡';
      }
    },
    close() {
      clearTimers();
    },
    onMessage(msg) {
      if (msg.type === 'er_start') startMatch(false, msg.plan);
      if (msg.type === 'er_win') resolveRoundWin(msg.roundIdx, msg.winnerRole, msg.sec);
      if (msg.type === 'er_timeout') resolveRoundTimeout(msg.roundIdx);
    },
  };
}
