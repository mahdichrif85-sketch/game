// ============================================================================
// Game 2: 🔥💎 صراحة وجرأة الأسطورية (Truth or Dare Royale for Two)
// Features:
//  - Synchronized 6-Slice Fate Wheel (Host / Guest / ⚡ Double Round)
//  - 3 Escalating Heat Levels + Auto-Heat Progression
//  - Anti-Coward Rule (Truth locks after 2 consecutive picks!)
//  - Asker's Power: Choose from 3 curated traps, Reroll, or Write Secret Custom Trap!
//  - 3 Strategic Power-Ups per player: 🔄 UNO Reverse, 🛡️ Skip Shield, ⚡ 2x Double
//  - Live Dare Countdown Timer (+15s generosity button)
//  - Live Partner Courtroom Verdict + 🚨 Lie Detector re-answer mechanic
//  - Cute Penalties + Crown Race to 150 pts + Collapsible Match Memory Log
//  - Full Mishmish AI Demo Bot support!
// ============================================================================

import { TD_LEVELS, TD_BANK, TD_PENALTIES, TD_BOT_ANSWERS, shuffleArray } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const CROWN_GOAL = 150;
// 6 wheel slices (each 60 deg): 0=host, 1=guest, 2=both, 3=host, 4=guest, 5=both
const WHEEL_SLICES = ['host', 'guest', 'both', 'host', 'guest', 'both'];

export function createTruthDareGame(ctx) {
  // Match-wide state
  let round = 1;
  let heatMode = 'auto'; // 'auto' | 1 | 2 | 3
  let pts = { host: 0, guest: 0 };
  let streaks = { host: 0, guest: 0 };
  let truthRow = { host: 0, guest: 0 };
  let powerups = freshPowerups();
  let usedIds = new Set();
  let historyLog = [];
  let consecutiveTarget = { role: null, count: 0 };
  let wheelAngle = 0;

  // Turn state
  let phase = 'wheel'; // 'wheel' | 'choice' | 'pick' | 'play' | 'judge' | 'result'
  let spinning = false;
  let targetRole = 'host'; // 'host' | 'guest' | 'both'
  let askerRole = 'guest';
  let chosenKind = 'truth'; // 'truth' | 'dare'
  let isMystery = false;
  let isDoubled = false;
  let wasReversed = false;
  let lieTriggered = false;
  let activeCard = null;
  let submittedAnswer = '';
  let doubleAnswers = { host: null, guest: null };

  // Timers
  let dareTimerId = null;
  let dareSeconds = 0;
  let tickTimers = [];
  let botTimers = [];

  // DOM References
  const elStatusLine = document.getElementById('td-status-line');
  const elRoundPill = document.getElementById('td-round-pill');
  const elHeatPill = document.getElementById('td-heat-pill');

  const elP1Name = document.getElementById('td-p1-name');
  const elP2Name = document.getElementById('td-p2-name');
  const elP1Pts = document.getElementById('td-p1-pts');
  const elP2Pts = document.getElementById('td-p2-pts');
  const elP1Streak = document.getElementById('td-p1-streak');
  const elP2Streak = document.getElementById('td-p2-streak');
  const elP1Bar = document.getElementById('td-p1-bar');
  const elP2Bar = document.getElementById('td-p2-bar');

  const btnPuReverse = document.getElementById('btn-td-pu-reverse');
  const btnPuSkip = document.getElementById('btn-td-pu-skip');
  const btnPuDouble = document.getElementById('btn-td-pu-double');
  const elPuReverseCnt = document.getElementById('td-pu-reverse-cnt');
  const elPuSkipCnt = document.getElementById('td-pu-skip-cnt');
  const elPuDoubleCnt = document.getElementById('td-pu-double-cnt');

  const phaseEls = {
    wheel: document.getElementById('td-phase-wheel'),
    choice: document.getElementById('td-phase-choice'),
    pick: document.getElementById('td-phase-pick'),
    play: document.getElementById('td-phase-play'),
    judge: document.getElementById('td-phase-judge'),
    result: document.getElementById('td-phase-result'),
  };

  // Wheel refs
  const elWheelDisc = document.getElementById('td-wheel-disc');
  const elWheelCaption = document.getElementById('td-wheel-caption');
  const btnSpin = document.getElementById('btn-td-spin');
  const wl0 = document.getElementById('wl-0');
  const wl1 = document.getElementById('wl-1');
  const wl3 = document.getElementById('wl-3');
  const wl4 = document.getElementById('wl-4');

  // Choice refs
  const elChoiceBadge = document.getElementById('td-choice-badge');
  const elChoiceTitle = document.getElementById('td-choice-title');
  const elChoiceSub = document.getElementById('td-choice-sub');
  const elChoiceButtons = document.getElementById('td-choice-buttons');
  const elChoiceWaiting = document.getElementById('td-choice-waiting');
  const elChoiceWaitText = document.getElementById('td-choice-wait-text');
  const btnChooseTruth = document.getElementById('btn-td-choose-truth');
  const btnChooseDare = document.getElementById('btn-td-choose-dare');
  const btnChooseMystery = document.getElementById('btn-td-choose-mystery');
  const elTruthLockNote = document.getElementById('td-truth-lock-note');

  // Asker pick refs
  const elAskerPanel = document.getElementById('td-asker-panel');
  const elAskerBadge = document.getElementById('td-asker-badge');
  const elAskerTitle = document.getElementById('td-asker-title');
  const elOfferList = document.getElementById('td-offer-list');
  const btnReroll = document.getElementById('btn-td-reroll');
  const btnToggleCustom = document.getElementById('btn-td-toggle-custom');
  const customTrapForm = document.getElementById('td-custom-trap-form');
  const customTrapInput = document.getElementById('td-custom-trap-input');
  const elTargetWaitPick = document.getElementById('td-target-wait-pick');
  const elTargetWaitTitle = document.getElementById('td-target-wait-title');

  // Play refs
  const elChallengeCard = document.getElementById('td-challenge-card');
  const elActiveTypePill = document.getElementById('td-active-type-pill');
  const elActivePtsPill = document.getElementById('td-active-pts-pill');
  const elActiveTimerPill = document.getElementById('td-active-timer-pill');
  const elReverseBanner = document.getElementById('td-reverse-banner');
  const elLieBanner = document.getElementById('td-lie-banner');
  const elChallengeText = document.getElementById('td-challenge-text');
  const elChallengeWho = document.getElementById('td-challenge-who');
  const answerForm = document.getElementById('td-answer-form');
  const answerInput = document.getElementById('td-answer-input');
  const btnDoneVoice = document.getElementById('btn-td-done-voice');
  const btnForfeit = document.getElementById('btn-td-forfeit');
  const elAskerWaitAnswer = document.getElementById('td-asker-wait-answer');
  const elAskerWaitText = document.getElementById('td-asker-wait-text');
  const btnAddTime = document.getElementById('btn-td-add-time');

  // Judge refs
  const elJudgeQ = document.getElementById('td-judge-q');
  const elJudgeA = document.getElementById('td-judge-a');
  const elJudgeAuthor = document.getElementById('td-judge-author');
  const elJudgeButtons = document.getElementById('td-judge-buttons');
  const elJudgeWaiting = document.getElementById('td-judge-waiting');
  const elJudgeWaitText = document.getElementById('td-judge-wait-text');

  // Result & Log refs
  const elResultEmoji = document.getElementById('td-result-emoji');
  const elResultTitle = document.getElementById('td-result-title');
  const elResultDesc = document.getElementById('td-result-desc');
  const elPenaltyBox = document.getElementById('td-penalty-box');
  const elDoubleRevealBox = document.getElementById('td-double-reveal-box');
  const btnNextRound = document.getElementById('btn-td-next-round');
  const elLogCount = document.getElementById('td-log-count');
  const elLogList = document.getElementById('td-log-list');

  function freshPowerups() {
    return {
      host: { reverse: 1, skip: 1, double: 1 },
      guest: { reverse: 1, skip: 1, double: 1 },
    };
  }

  function playerByRole(role) {
    return role === ctx.getMyRole() ? ctx.getMe() : ctx.getPartner();
  }

  function otherRole(role) {
    return role === 'host' ? 'guest' : 'host';
  }

  function currentLevel() {
    if (heatMode !== 'auto') return Number(heatMode);
    if (round >= 7) return 3;
    if (round >= 4) return 2;
    return 1;
  }

  function clearAllTimers() {
    if (dareTimerId) {
      clearInterval(dareTimerId);
      dareTimerId = null;
    }
    tickTimers.forEach((t) => clearTimeout(t));
    tickTimers = [];
    botTimers.forEach((t) => clearTimeout(t));
    botTimers = [];
  }

  function calcRoundPoints() {
    if (targetRole === 'both') return 25;
    const base = chosenKind === 'dare' ? 35 : 20;
    const streakBonus = (streaks[targetRole] || 0) >= 2 ? 10 : 0;
    let total = base + streakBonus;
    if (isMystery) total *= 2;
    if (isDoubled) total *= 2;
    return total;
  }

  function showPhase(name) {
    phase = name;
    Object.entries(phaseEls).forEach(([key, el]) => {
      el.classList.toggle('hidden', key !== name);
    });
    updatePowerupsUI();
  }

  function renderHeaderAndRace() {
    const hostP = playerByRole('host');
    const guestP = playerByRole('guest');
    const lvl = TD_LEVELS[currentLevel()];

    elRoundPill.textContent = `جولة ${round}`;
    elHeatPill.textContent = `${lvl.emoji} ${lvl.name}`;

    elP1Name.textContent = `${hostP.avatar} ${hostP.name}`;
    elP2Name.textContent = `${guestP.avatar} ${guestP.name}`;
    elP1Pts.textContent = String(pts.host);
    elP2Pts.textContent = String(pts.guest);
    elP1Streak.textContent = streaks.host >= 2 ? `🔥${streaks.host}` : '';
    elP2Streak.textContent = streaks.guest >= 2 ? `🔥${streaks.guest}` : '';
    elP1Bar.style.width = `${Math.min(100, (pts.host / CROWN_GOAL) * 100)}%`;
    elP2Bar.style.width = `${Math.min(100, (pts.guest / CROWN_GOAL) * 100)}%`;

    // Wheel slice avatars
    wl0.textContent = hostP.avatar;
    wl3.textContent = hostP.avatar;
    wl1.textContent = guestP.avatar;
    wl4.textContent = guestP.avatar;

    document.querySelectorAll('[data-td-heat]').forEach((b) => {
      b.classList.toggle('is-active', String(heatMode) === b.dataset.tdHeat);
    });

    updatePowerupsUI();
  }

  function updatePowerupsUI() {
    const mine = powerups[ctx.getMyRole()] || { reverse: 0, skip: 0, double: 0 };
    elPuReverseCnt.textContent = String(mine.reverse);
    elPuSkipCnt.textContent = String(mine.skip);
    elPuDoubleCnt.textContent = String(mine.double);

    const isMyActiveSingleTurn = phase === 'play' && targetRole === ctx.getMyRole();

    const canReverse = isMyActiveSingleTurn && !wasReversed && mine.reverse > 0;
    const canSkip = isMyActiveSingleTurn && mine.skip > 0;
    const canDouble = isMyActiveSingleTurn && !isDoubled && mine.double > 0;

    btnPuReverse.disabled = !canReverse;
    btnPuSkip.disabled = !canSkip;
    btnPuDouble.disabled = !canDouble;

    btnPuReverse.classList.toggle('is-ready', canReverse);
    btnPuSkip.classList.toggle('is-ready', canSkip);
    btnPuDouble.classList.toggle('is-ready', canDouble);
  }

  function pickFreshCards(kind, count = 3) {
    const lvl = currentLevel();
    const pool = TD_BANK[kind][lvl] || TD_BANK[kind][1];
    let fresh = pool.filter((item) => !usedIds.has(item.id));
    if (fresh.length < count) {
      pool.forEach((item) => usedIds.delete(item.id));
      fresh = [...pool];
    }
    return shuffleArray(fresh).slice(0, count);
  }

  function addHistoryEntry(entry) {
    historyLog.unshift(entry);
    elLogCount.textContent = String(historyLog.length);
    elLogList.innerHTML = '';
    historyLog.slice(0, 18).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'td-log-row';

      const head = document.createElement('strong');
      head.textContent = `جولة ${item.round} • ${item.badge} — ${item.who}`;

      const qEl = document.createElement('small');
      qEl.textContent = `السؤال/التحدي: ${item.question}`;

      const aEl = document.createElement('div');
      aEl.textContent = item.summary;

      row.append(head, qEl, aEl);
      elLogList.appendChild(row);
    });
  }

  // ==================== PHASE A: FATE WHEEL ====================
  function enterWheelPhase() {
    clearAllTimers();
    spinning = false;
    isMystery = false;
    isDoubled = false;
    wasReversed = false;
    lieTriggered = false;
    activeCard = null;
    submittedAnswer = '';
    doubleAnswers = { host: null, guest: null };

    renderHeaderAndRace();
    showPhase('wheel');
    btnSpin.disabled = false;
    elWheelCaption.textContent = 'أدِر عجلة القدر لتكشف من عليه الدور (أو جولة مزدوجة للجميع ⚡)!';
    elStatusLine.textContent = `سباق التاج إلى ${CROWN_GOAL} نقطة — ${TD_LEVELS[currentLevel()].badge}`;
  }

  function initiateSpin() {
    if (spinning || phase !== 'wheel') return;
    // Choose slice fairly (no double round on round 1; prevent 3-in-a-row on same player)
    const allowedIndices = [0, 1, 3, 4];
    if (round >= 2) allowedIndices.push(2, 5);

    let candidates = allowedIndices;
    if (consecutiveTarget.count >= 2 && consecutiveTarget.role) {
      const opp = otherRole(consecutiveTarget.role);
      candidates = allowedIndices.filter((i) => WHEEL_SLICES[i] === opp || WHEEL_SLICES[i] === 'both');
    }

    const sliceIndex = candidates[Math.floor(Math.random() * candidates.length)];
    const jitter = Math.floor((Math.random() - 0.5) * 26); // +/-13 deg inside 60 deg slice
    const fullTurns = 4 + Math.floor(Math.random() * 2); // 4 or 5 full rotations

    ctx.send({ type: 'td_spin', sliceIndex, jitter, fullTurns });
    runWheelSpin(sliceIndex, jitter, fullTurns);
  }

  function runWheelSpin(sliceIndex, jitter, fullTurns) {
    if (spinning) return;
    spinning = true;
    btnSpin.disabled = true;
    elWheelCaption.textContent = '🎡 عجلة القدر تدور... من سيكون الضحية؟!';
    sfx.pop();

    // Calculate exact clockwise target angle so sliceIndex lands under top pointer (0 deg)
    const desiredMod = (360 - sliceIndex * 60 + jitter + 360) % 360;
    const currentMod = ((wheelAngle % 360) + 360) % 360;
    let delta = desiredMod - currentMod;
    if (delta < 0) delta += 360;
    wheelAngle += fullTurns * 360 + delta;

    elWheelDisc.style.transform = `rotate(${wheelAngle}deg)`;

    // Rhythmic decelerating click sound ticks
    const tickSchedule = [120, 260, 420, 600, 800, 1030, 1290, 1590, 1930, 2320, 2760, 3150];
    tickSchedule.forEach((ms) => {
      tickTimers.push(setTimeout(() => sfx.tick(), ms));
    });

    tickTimers.push(setTimeout(() => {
      spinning = false;
      const resultRole = WHEEL_SLICES[sliceIndex];
      if (resultRole === 'both') {
        consecutiveTarget = { role: null, count: 0 };
        startDoubleRound();
      } else {
        if (consecutiveTarget.role === resultRole) consecutiveTarget.count += 1;
        else consecutiveTarget = { role: resultRole, count: 1 };
        enterChoicePhase(resultRole);
      }
    }, 3550));
  }

  // ==================== SPECIAL: ⚡ DOUBLE ROUND (BOTH ANSWER!) ====================
  function startDoubleRound() {
    targetRole = 'both';
    askerRole = null;
    chosenKind = 'truth';
    doubleAnswers = { host: null, guest: null };

    // Deterministic sync: only host picks and broadcasts the shared card (or demo mode)
    if (ctx.getMyRole() === 'host' || ctx.isDemo()) {
      const card = pickFreshCards('truth', 1)[0];
      usedIds.add(card.id);
      ctx.send({ type: 'td_double_card', card });
      launchDoubleCard(card);
    } else {
      elWheelCaption.textContent = '⚡ جولة مزدوجة للجميع! جاري سحب السؤال السري...';
    }
  }

  function launchDoubleCard(card) {
    activeCard = card;
    usedIds.add(card.id);
    sfx.levelUp();
    spawnFloatingEmoji('⚡', 5);
    showToast('⚡ جولة مزدوجة! كلاكما يجيب بالسر وتُكشف الإجابات معاً!');
    renderPlayPhase();

    if (ctx.isDemo()) {
      botTimers.push(setTimeout(() => {
        const reply = TD_BOT_ANSWERS.truth[Math.floor(Math.random() * TD_BOT_ANSWERS.truth.length)];
        receiveDoubleAnswer('guest', reply);
      }, 1700));
    }
  }

  function receiveDoubleAnswer(role, text) {
    if (phase !== 'play' || targetRole !== 'both') return;
    doubleAnswers[role] = text;

    if (doubleAnswers.host && doubleAnswers.guest) {
      pts.host += 25;
      pts.guest += 25;
      streaks.host += 1;
      streaks.guest += 1;
      ctx.addScores(1, 1);

      addHistoryEntry({
        round,
        badge: '⚡ جولة مزدوجة',
        who: `${playerByRole('host').name} & ${playerByRole('guest').name}`,
        question: activeCard.text,
        summary: `${playerByRole('host').avatar}: ${doubleAnswers.host} | ${playerByRole('guest').avatar}: ${doubleAnswers.guest}`,
      });

      renderHeaderAndRace();
      showResultPhase({
        emoji: '⚡💖',
        title: 'كشف إجابات الجولة المزدوجة! (+25 نقطة لكلٍّ منكما)',
        desc: activeCard.text,
        doubleReveal: {
          hostName: `${playerByRole('host').avatar} ${playerByRole('host').name}`,
          hostText: doubleAnswers.host,
          guestName: `${playerByRole('guest').avatar} ${playerByRole('guest').name}`,
          guestText: doubleAnswers.guest,
        },
      });
    } else if (role !== ctx.getMyRole()) {
      sfx.soft();
      showToast(`${playerByRole(role).avatar} ${playerByRole(role).name} كتب إجابته بالسر! بانتظارك 👀`);
    }
  }

  // ==================== PHASE B: CHOICE (TRUTH / DARE / MYSTERY) ====================
  function enterChoicePhase(pickedTarget) {
    targetRole = pickedTarget;
    askerRole = otherRole(pickedTarget);
    const targetP = playerByRole(targetRole);
    const isMeTarget = targetRole === ctx.getMyRole();

    sfx.slam();
    spawnFloatingEmoji('🎯', 3);
    showPhase('choice');

    elChoiceBadge.textContent = `🎯 العجلة اختارت: ${targetP.avatar} ${targetP.name}!`;
    elChoiceTitle.textContent = isMeTarget
      ? 'دورك الآن! هل تختار الصراحة أم تجرؤ؟ 🔥'
      : `دور ${targetP.name} للاختيار!`;
    elChoiceSub.textContent = isMeTarget
      ? 'تذكّر: الجرأة تمنحك نقاطاً أعلى، ومفاجأة القدر تضاعف النقاط ×2!'
      : `لنرَ هل سيختار ${targetP.name} الجرأة أم سيهرب للصراحة 👀`;

    const truthLocked = (truthRow[targetRole] || 0) >= 2;

    if (isMeTarget) {
      elChoiceButtons.classList.remove('hidden');
      elChoiceWaiting.classList.add('hidden');
      btnChooseTruth.disabled = truthLocked;
      elTruthLockNote.classList.toggle('hidden', !truthLocked);
    } else {
      elChoiceButtons.classList.add('hidden');
      elChoiceWaiting.classList.remove('hidden');
      elChoiceWaitText.textContent = truthLocked
        ? `😈 ${targetP.name} اختار صراحة مرتين متتاليتين! الصراحة مقفولة عليه الآن!`
        : `ننتظر قرار ${targetP.avatar} ${targetP.name}...`;

      // Demo Mode: Mishmish picks!
      if (ctx.isDemo()) {
        botTimers.push(setTimeout(() => {
          const r = Math.random();
          if (truthLocked) {
            handleChoiceMade(r < 0.7 ? 'dare' : 'truth', r >= 0.7, false);
          } else if (r < 0.4) {
            handleChoiceMade('truth', false, false);
          } else if (r < 0.8) {
            handleChoiceMade('dare', false, false);
          } else {
            handleChoiceMade(Math.random() < 0.5 ? 'truth' : 'dare', true, false);
          }
        }, 1450));
      }
    }
  }

  function handleChoiceMade(kind, mysteryFlag, broadcast = false) {
    if (phase !== 'choice') return;
    chosenKind = kind;
    isMystery = Boolean(mysteryFlag);

    if (kind === 'truth' && !isMystery) {
      truthRow[targetRole] = (truthRow[targetRole] || 0) + 1;
    } else {
      truthRow[targetRole] = 0;
    }

    if (broadcast) {
      ctx.send({ type: 'td_choose', kind: chosenKind, isMystery });
    }

    sfx.pop();
    const targetP = playerByRole(targetRole);
    const label = isMystery
      ? `🎲 مفاجأة القدر ← ${chosenKind === 'dare' ? '🔥 جرأة (×2 نقاط!)' : '💎 صراحة (×2 نقاط!)'}`
      : (chosenKind === 'dare' ? '🔥 جرأة!' : '💎 صراحة!');
    showToast(`${targetP.avatar} ${targetP.name} اختار: ${label}`);

    enterAskerPickPhase();
  }

  // ==================== PHASE C: ASKER PICKS 1 OF 3 OR CUSTOM TRAP ====================
  function enterAskerPickPhase() {
    showPhase('pick');
    customTrapForm.classList.add('hidden');
    customTrapInput.value = '';

    const isMeAsker = askerRole === ctx.getMyRole();
    const askerP = playerByRole(askerRole);
    const targetP = playerByRole(targetRole);
    const kindWord = chosenKind === 'dare' ? 'جرأة 🔥' : 'صراحة 💎';

    if (isMeAsker) {
      elAskerPanel.classList.remove('hidden');
      elTargetWaitPick.classList.add('hidden');
      elAskerBadge.textContent = `😈 أنت السائل! (${TD_LEVELS[currentLevel()].badge})`;
      elAskerTitle.textContent = `اختر أقوى ${kindWord} لـ ${targetP.name} — أو اكتب فخّك السري!`;
      renderOfferList();
    } else {
      elAskerPanel.classList.add('hidden');
      elTargetWaitPick.classList.remove('hidden');
      elTargetWaitTitle.textContent = `😈 ${askerP.avatar} ${askerP.name} يختار لك الآن ${kindWord}... استعد!`;

      // Demo Mode: Mishmish picks a card for you!
      if (ctx.isDemo()) {
        botTimers.push(setTimeout(() => {
          const pick = pickFreshCards(chosenKind, 1)[0];
          launchChallengeCard(pick, false);
        }, 1500));
      }
    }
  }

  function renderOfferList() {
    const offers = pickFreshCards(chosenKind, 3);
    elOfferList.innerHTML = '';
    offers.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'td-offer-btn';

      const textSpan = document.createElement('span');
      textSpan.textContent = item.text;

      const tag = document.createElement('span');
      tag.className = 'td-offer-tag';
      tag.textContent = item.timer ? `⏱ ${item.timer}ث` : `خيار ${idx + 1}`;

      btn.append(textSpan, tag);
      btn.addEventListener('click', () => {
        launchChallengeCard(item, true);
      });
      elOfferList.appendChild(btn);
    });
  }

  function launchChallengeCard(card, broadcast = false) {
    activeCard = card;
    if (card.id) usedIds.add(card.id);
    lieTriggered = false;

    if (broadcast) {
      ctx.send({ type: 'td_launch_card', card });
    }

    sfx.slam();
    spawnFloatingEmoji(chosenKind === 'dare' ? '🔥' : '💎', 4);
    renderPlayPhase();
  }

  // ==================== PHASE D: ACTIVE PLAY + TIMER + POWER-UPS ====================
  function renderPlayPhase() {
    clearAllTimers();
    showPhase('play');

    const isDouble = targetRole === 'both';
    const isMyTurnToAnswer = isDouble || targetRole === ctx.getMyRole();
    const potentialPts = calcRoundPoints();

    elChallengeCard.className = 'td-challenge-card';
    if (isDouble) elChallengeCard.classList.add('is-double');
    else if (chosenKind === 'dare') elChallengeCard.classList.add('is-dare');

    if (isDouble) {
      elActiveTypePill.textContent = '⚡ جولة مزدوجة للجميع';
    } else if (activeCard.custom) {
      elActiveTypePill.textContent = chosenKind === 'dare' ? '😈 جرأة سرية مخصصة' : '😈 صراحة سرية مخصصة';
    } else {
      elActiveTypePill.textContent = chosenKind === 'dare'
        ? `🔥 جرأة • ${TD_LEVELS[currentLevel()].name}`
        : `💎 صراحة • ${TD_LEVELS[currentLevel()].name}`;
    }

    const multNote = (isMystery || isDoubled) ? ' ⚡مضاعفة' : '';
    elActivePtsPill.textContent = `+${potentialPts} ⭐${multNote}`;
    elChallengeText.textContent = activeCard.text;

    if (isDouble) {
      elChallengeWho.textContent = '⚡ كلاكما يجيب بالسر الآن وتُكشف الإجابات معاً!';
    } else {
      const targetP = playerByRole(targetRole);
      elChallengeWho.textContent = `🎯 المطلوب من: ${targetP.avatar} ${targetP.name}`;
    }

    // Reverse & Lie Detector banners
    if (wasReversed) {
      const targetP = playerByRole(targetRole);
      elReverseBanner.textContent = `🔄 بطاقة اعكسها عليه! انقلبت الطاولة الآن على ${targetP.avatar} ${targetP.name}! 😈`;
      elReverseBanner.classList.remove('hidden');
    } else {
      elReverseBanner.classList.add('hidden');
    }

    elLieBanner.classList.toggle('hidden', !lieTriggered);
    if (lieTriggered) {
      elChallengeCard.classList.add('is-alarm');
    }

    // Show/hide answer form vs waiting box
    if (isMyTurnToAnswer) {
      const alreadySubmittedDouble = isDouble && Boolean(doubleAnswers[ctx.getMyRole()]);
      if (alreadySubmittedDouble) {
        answerForm.classList.add('hidden');
        elAskerWaitAnswer.classList.remove('hidden');
        elAskerWaitText.textContent = `تم حفظ إجابتك بالسر! بانتظار ${ctx.getPartner().avatar} ${ctx.getPartner().name}... 👀`;
        btnAddTime.classList.add('hidden');
      } else {
        answerForm.classList.remove('hidden');
        elAskerWaitAnswer.classList.add('hidden');
        answerInput.value = lieTriggered ? submittedAnswer : '';
        answerInput.placeholder = chosenKind === 'dare'
          ? 'اكتب تنفيذ التحدي هنا (أو اضغط «نفذته بالصوت/واتساب»)... 🔥'
          : 'اكتب إجابتك الصريحة هنا بكل جرأة... 💎';
        btnDoneVoice.classList.toggle('hidden', isDouble);
        btnForfeit.classList.toggle('hidden', isDouble);
        setTimeout(() => answerInput.focus(), 60);
      }
    } else {
      answerForm.classList.add('hidden');
      elAskerWaitAnswer.classList.remove('hidden');
      const targetP = playerByRole(targetRole);
      elAskerWaitText.textContent = `${targetP.avatar} ${targetP.name} يجهّز إجابته الآن...`;
      btnAddTime.classList.toggle('hidden', chosenKind !== 'dare');
    }

    // Start Dare Countdown Timer if this is a timed Dare
    if (!isDouble && chosenKind === 'dare') {
      dareSeconds = activeCard.timer || 50;
      startDareCountdown();
    } else {
      elActiveTimerPill.classList.add('hidden');
    }

    updatePowerupsUI();

    // Demo Mode: if Mishmish is the single target, Mishmish answers (or rarely plays UNO Reverse!)
    if (ctx.isDemo() && !isDouble && targetRole === 'guest') {
      if (!wasReversed && powerups.guest.reverse > 0 && Math.random() < 0.22) {
        botTimers.push(setTimeout(() => {
          triggerReversePowerup('guest', false);
        }, 1600));
      } else {
        botTimers.push(setTimeout(() => {
          const bank = TD_BOT_ANSWERS[chosenKind] || TD_BOT_ANSWERS.truth;
          const reply = bank[Math.floor(Math.random() * bank.length)];
          receiveTargetAnswer(reply);
        }, 2300));
      }
    }
  }

  function startDareCountdown() {
    if (dareTimerId) clearInterval(dareTimerId);
    elActiveTimerPill.classList.remove('hidden', 'is-urgent');
    elActiveTimerPill.textContent = `⏱ ${dareSeconds}ث`;

    dareTimerId = setInterval(() => {
      if (phase !== 'play') {
        clearInterval(dareTimerId);
        return;
      }
      dareSeconds -= 1;
      elActiveTimerPill.textContent = `⏱ ${Math.max(0, dareSeconds)}ث`;
      elActiveTimerPill.classList.toggle('is-urgent', dareSeconds <= 10);
      if (dareSeconds <= 5 && dareSeconds > 0) sfx.tick();

      if (dareSeconds <= 0) {
        clearInterval(dareTimerId);
        if (targetRole === ctx.getMyRole()) {
          sfx.alarm();
          showToast('⏰ انتهى الوقت! يمكنك إرسال ما كتبته الآن أو الاستسلام للعقوبة!');
        }
      }
    }, 1000);
  }

  // ==================== POWER-UPS ====================
  function triggerReversePowerup(byRole, broadcast = false) {
    if (phase !== 'play' || targetRole !== byRole || wasReversed || powerups[byRole].reverse <= 0) return;
    powerups[byRole].reverse -= 1;
    wasReversed = true;
    lieTriggered = false;

    // Swap target & asker!
    const oldTarget = targetRole;
    targetRole = askerRole;
    askerRole = oldTarget;

    if (broadcast) {
      ctx.send({ type: 'td_powerup', power: 'reverse', byRole });
    }

    sfx.reverse();
    launchConfetti(40);
    spawnFloatingEmoji('🔄', 6);
    showToast(`🔄 ${playerByRole(byRole).name} ضرب بطاقة «اعكسها عليه»!! 😈🔥`);
    renderPlayPhase();
  }

  function triggerSkipPowerup(byRole, broadcast = false) {
    if (phase !== 'play' || targetRole !== byRole || powerups[byRole].skip <= 0) return;
    powerups[byRole].skip -= 1;

    if (broadcast) {
      ctx.send({ type: 'td_powerup', power: 'skip', byRole });
    }

    sfx.match();
    spawnFloatingEmoji('🛡️', 5);
    showToast(`🛡️ ${playerByRole(byRole).name} فعّل درع التخطي! يتم اختيار بطاقة جديدة بدون عقوبة`);
    clearAllTimers();
    enterAskerPickPhase();
  }

  function triggerDoublePowerup(byRole, broadcast = false) {
    if (phase !== 'play' || targetRole !== byRole || isDoubled || powerups[byRole].double <= 0) return;
    powerups[byRole].double -= 1;
    isDoubled = true;

    if (broadcast) {
      ctx.send({ type: 'td_powerup', power: 'double', byRole });
    }

    sfx.levelUp();
    spawnFloatingEmoji('⚡', 5);
    showToast(`⚡ ${playerByRole(byRole).name} فعّل مضاعفة النقاط ×2 لهذه الجولة!`);
    elActivePtsPill.textContent = `+${calcRoundPoints()} ⭐ ⚡مضاعفة`;
    updatePowerupsUI();
  }

  // ==================== PHASE E: PARTNER VERDICT & LIE DETECTOR ====================
  function submitMyAnswer(text) {
    const clean = text.trim();
    if (!clean || phase !== 'play') return;

    if (targetRole === 'both') {
      sfx.pop();
      ctx.send({ type: 'td_double_answer', role: ctx.getMyRole(), text: clean });
      receiveDoubleAnswer(ctx.getMyRole(), clean);
      if (!doubleAnswers.host || !doubleAnswers.guest) {
        renderPlayPhase();
      }
      return;
    }

    if (targetRole !== ctx.getMyRole()) return;
    sfx.pop();
    ctx.send({ type: 'td_answer', text: clean });
    receiveTargetAnswer(clean);
  }

  function receiveTargetAnswer(text) {
    if (phase !== 'play') return;
    clearAllTimers();
    submittedAnswer = text;
    showPhase('judge');

    const targetP = playerByRole(targetRole);
    const askerP = playerByRole(askerRole);
    const isMeJudge = askerRole === ctx.getMyRole();

    elJudgeQ.textContent = activeCard.text;
    elJudgeA.textContent = submittedAnswer;
    elJudgeAuthor.textContent = `— ${targetP.avatar} ${targetP.name}`;

    if (isMeJudge) {
      elJudgeButtons.classList.remove('hidden');
      elJudgeWaiting.classList.add('hidden');
      sfx.chat();
    } else {
      elJudgeButtons.classList.add('hidden');
      elJudgeWaiting.classList.remove('hidden');
      elJudgeWaitText.textContent = `${askerP.avatar} ${askerP.name} يقرأ إجابتك الآن ليصدر الحكم... 👀`;

      // Demo Mode: Mishmish judges your answer!
      if (ctx.isDemo()) {
        botTimers.push(setTimeout(() => {
          if (!lieTriggered && submittedAnswer.length < 8 && Math.random() < 0.45) {
            applyVerdict('lie', null, false);
          } else {
            applyVerdict('pass', null, false);
          }
        }, 1600));
      }
    }
  }

  function triggerForfeit(broadcast = false) {
    if (phase !== 'play' || targetRole !== ctx.getMyRole()) return;
    const penalty = TD_PENALTIES[Math.floor(Math.random() * TD_PENALTIES.length)];
    if (broadcast) {
      ctx.send({ type: 'td_verdict', verdict: 'forfeit', penalty });
    }
    applyVerdict('forfeit', penalty, false);
  }

  function applyVerdict(verdict, providedPenalty = null, broadcast = false) {
    if (verdict === 'forfeit') {
      if (phase !== 'play') return;
    } else if (phase !== 'judge') {
      return;
    }
    const penalty = providedPenalty || TD_PENALTIES[Math.floor(Math.random() * TD_PENALTIES.length)];
    if (broadcast) {
      ctx.send({ type: 'td_verdict', verdict, penalty });
    }

    const targetP = playerByRole(targetRole);
    const askerP = playerByRole(askerRole);

    // 1) 🚨 LIE DETECTOR -> bounces back to Play phase for deeper honesty!
    if (verdict === 'lie') {
      lieTriggered = true;
      sfx.alarm();
      spawnFloatingEmoji('🚨', 4);
      showToast(`🚨 جهاز كشف الكذب رنّ! ${askerP.name} يطلب من ${targetP.name} تفاصيل أكثر!`);
      renderPlayPhase();
      return;
    }

    // 2) 🏆 PASSED / LEGENDARY!
    if (verdict === 'pass') {
      const gained = calcRoundPoints();
      pts[targetRole] += gained;
      streaks[targetRole] += 1;

      if (targetRole === ctx.getMyRole()) ctx.addScores(2, 0);
      else ctx.addScores(0, 2);

      addHistoryEntry({
        round,
        badge: chosenKind === 'dare' ? '🔥 جرأة ناجحة' : '💎 صراحة شجاعة',
        who: `${targetP.avatar} ${targetP.name}`,
        question: activeCard.text,
        summary: `«${submittedAnswer}» (+${gained} نقطة)`,
      });

      renderHeaderAndRace();

      const wonCrown = pts[targetRole] >= CROWN_GOAL;
      showResultPhase({
        emoji: wonCrown ? '👑🏆' : '🎉⭐',
        title: wonCrown
          ? `👑 ${targetP.name} يتوّج بطل لعبة Meriem بـ ${pts[targetRole]} نقطة!!`
          : `أداء أسطوري من ${targetP.avatar} ${targetP.name}! (+${gained} نقطة)`,
        desc: streaks[targetRole] >= 2
          ? `🔥 سلسلة مشتعلة (${streaks[targetRole]} جولات متتالية)! بونص الشجاعة مفعّل!`
          : 'حكم الشريك بالموافقة التامة — استعدا للجولة القادمة!',
        isChampion: wonCrown,
      });
      return;
    }

    // 3) 🐔 FAILED / FORFEIT -> CUTE PENALTY!
    streaks[targetRole] = 0;
    pts[askerRole] += 15;
    if (askerRole === ctx.getMyRole()) ctx.addScores(1, 0);
    else ctx.addScores(0, 1);

    addHistoryEntry({
      round,
      badge: '🎀 عقوبة لطيفة',
      who: `${targetP.avatar} ${targetP.name}`,
      question: activeCard.text,
      summary: penalty,
    });

    renderHeaderAndRace();
    showResultPhase({
      emoji: '🎀😈',
      title: verdict === 'forfeit'
        ? `${targetP.avatar} ${targetP.name} استسلم واختار العقوبة!`
        : `${askerP.avatar} ${askerP.name} لم يقتنع — حان وقت العقوبة!`,
      desc: `حصل ${askerP.name} على +15 نقطة، وعلى ${targetP.name} تنفيذ هذه العقوبة اللطيفة:`,
      penalty,
    });
  }

  // ==================== PHASE F: RESULT & NEXT ROUND ====================
  function showResultPhase({ emoji, title, desc, penalty = null, doubleReveal = null, isChampion = false }) {
    clearAllTimers();
    showPhase('result');

    elResultEmoji.textContent = emoji;
    elResultTitle.textContent = title;
    elResultDesc.textContent = desc;

    if (penalty) {
      elPenaltyBox.textContent = penalty;
      elPenaltyBox.classList.remove('hidden');
      sfx.alarm();
      spawnFloatingEmoji('🎀', 4);
    } else {
      elPenaltyBox.classList.add('hidden');
      sfx.win();
      launchConfetti(isChampion ? 95 : 55);
      spawnFloatingEmoji(isChampion ? '👑' : '🎉', 5);
    }

    if (doubleReveal) {
      elDoubleRevealBox.classList.remove('hidden');
      elDoubleRevealBox.innerHTML = '';
      [
        { name: doubleReveal.hostName, text: doubleReveal.hostText },
        { name: doubleReveal.guestName, text: doubleReveal.guestText },
      ].forEach((entry) => {
        const card = document.createElement('div');
        card.className = 'td-double-item';
        const s = document.createElement('strong');
        s.textContent = entry.name;
        const p = document.createElement('p');
        p.textContent = entry.text;
        card.append(s, p);
        elDoubleRevealBox.appendChild(card);
      });
    } else {
      elDoubleRevealBox.classList.add('hidden');
    }

    btnNextRound.querySelector('span').textContent = isChampion
      ? '👑 بدء مباراة جديدة بالكامل!'
      : '🎡 الجولة التالية!';
    btnNextRound.dataset.champion = isChampion ? '1' : '0';
  }

  function advanceToNextRound(broadcast = false) {
    const wasChamp = btnNextRound.dataset.champion === '1';
    if (wasChamp) {
      resetMatch(broadcast);
      return;
    }

    const prevLvl = currentLevel();
    round += 1;
    const nextLvl = currentLevel();

    if (broadcast) {
      ctx.send({ type: 'td_next_round', round });
    }

    if (heatMode === 'auto' && nextLvl > prevLvl) {
      sfx.levelUp();
      launchConfetti(50);
      showToast(`🔥 ارتفعت الحرارة! دخلتما ${TD_LEVELS[nextLvl].badge}!`);
    } else {
      sfx.pop();
    }
    enterWheelPhase();
  }

  function resetMatch(broadcast = false) {
    clearAllTimers();
    round = 1;
    pts = { host: 0, guest: 0 };
    streaks = { host: 0, guest: 0 };
    truthRow = { host: 0, guest: 0 };
    powerups = freshPowerups();
    historyLog = [];
    consecutiveTarget = { role: null, count: 0 };
    elLogCount.textContent = '0';
    elLogList.innerHTML = '';

    if (broadcast) {
      ctx.send({ type: 'td_reset', heatMode });
    }
    enterWheelPhase();
  }

  // ==================== Bind UI Events ====================
  document.querySelectorAll('[data-td-heat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      heatMode = btn.dataset.tdHeat === 'auto' ? 'auto' : Number(btn.dataset.tdHeat);
      renderHeaderAndRace();
      ctx.send({ type: 'td_heat', heatMode });
      showToast(heatMode === 'auto'
        ? '👑 تم تفعيل التصاعد التلقائي للحرارة!'
        : `تم ضبط المستوى: ${TD_LEVELS[heatMode].badge}`);
    });
  });

  document.getElementById('btn-td-reset').addEventListener('click', () => {
    sfx.pop();
    resetMatch(true);
    showToast('🔄 بدأت مباراة صراحة وجرأة جديدة!');
  });

  btnSpin.addEventListener('click', initiateSpin);

  btnChooseTruth.addEventListener('click', () => handleChoiceMade('truth', false, true));
  btnChooseDare.addEventListener('click', () => handleChoiceMade('dare', false, true));
  btnChooseMystery.addEventListener('click', () => {
    const randKind = Math.random() < 0.5 ? 'truth' : 'dare';
    handleChoiceMade(randKind, true, true);
  });

  btnReroll.addEventListener('click', () => {
    sfx.pop();
    renderOfferList();
  });

  btnToggleCustom.addEventListener('click', () => {
    sfx.pop();
    customTrapForm.classList.toggle('hidden');
    if (!customTrapForm.classList.contains('hidden')) {
      customTrapInput.focus();
    }
  });

  customTrapForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const txt = customTrapInput.value.trim();
    if (txt.length < 4) {
      showToast('اكتب سؤالاً أو تحدياً واضحاً (4 حروف على الأقل) 😈');
      return;
    }
    const card = {
      id: `custom_${Date.now()}`,
      text: txt,
      timer: chosenKind === 'dare' ? 60 : undefined,
      custom: true,
    };
    launchChallengeCard(card, true);
  });

  // Power-Up clicks
  btnPuReverse.addEventListener('click', () => triggerReversePowerup(ctx.getMyRole(), true));
  btnPuSkip.addEventListener('click', () => triggerSkipPowerup(ctx.getMyRole(), true));
  btnPuDouble.addEventListener('click', () => triggerDoublePowerup(ctx.getMyRole(), true));

  // Answer submit (IME-safe Enter submit)
  answerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = answerInput.value.trim();
    if (!val) {
      showToast('اكتب إجابتك أولاً (أو اضغط «نفّذته بالصوت/واتساب»)! ✍️');
      return;
    }
    submitMyAnswer(val);
  });

  answerInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      answerForm.requestSubmit();
    }
  });

  btnDoneVoice.addEventListener('click', () => {
    submitMyAnswer('🎙️ تم التنفيذ/الإجابة مباشرة بالصوت أو عبر واتساب! ✅');
  });

  btnForfeit.addEventListener('click', () => triggerForfeit(true));

  btnAddTime.addEventListener('click', () => {
    if (phase !== 'play' || chosenKind !== 'dare') return;
    dareSeconds += 15;
    elActiveTimerPill.textContent = `⏱ ${dareSeconds}ث`;
    sfx.pop();
    ctx.send({ type: 'td_add_time', seconds: 15 });
    showToast('⏱️ منحت شريكك +15 ثانية إضافية!');
  });

  // Partner Judge Verdict clicks
  document.getElementById('btn-td-verdict-pass').addEventListener('click', () => applyVerdict('pass', null, true));
  document.getElementById('btn-td-verdict-lie').addEventListener('click', () => applyVerdict('lie', null, true));
  document.getElementById('btn-td-verdict-fail').addEventListener('click', () => applyVerdict('fail', null, true));

  btnNextRound.addEventListener('click', () => advanceToNextRound(true));

  // ==================== Public Module API ====================
  return {
    open() {
      resetMatch(false);
    },
    close() {
      clearAllTimers();
    },
    onMessage(msg) {
      if (msg.type === 'td_heat') {
        heatMode = msg.heatMode;
        renderHeaderAndRace();
      }
      if (msg.type === 'td_reset') {
        heatMode = msg.heatMode || 'auto';
        resetMatch(false);
      }
      if (msg.type === 'td_spin') {
        runWheelSpin(msg.sliceIndex, msg.jitter, msg.fullTurns);
      }
      if (msg.type === 'td_double_card') {
        launchDoubleCard(msg.card);
      }
      if (msg.type === 'td_double_answer') {
        receiveDoubleAnswer(msg.role, msg.text);
      }
      if (msg.type === 'td_choose') {
        handleChoiceMade(msg.kind, msg.isMystery, false);
      }
      if (msg.type === 'td_launch_card') {
        launchChallengeCard(msg.card, false);
      }
      if (msg.type === 'td_powerup') {
        if (msg.power === 'reverse') triggerReversePowerup(msg.byRole, false);
        if (msg.power === 'skip') triggerSkipPowerup(msg.byRole, false);
        if (msg.power === 'double') triggerDoublePowerup(msg.byRole, false);
      }
      if (msg.type === 'td_add_time') {
        dareSeconds += (msg.seconds || 15);
        elActiveTimerPill.textContent = `⏱ ${dareSeconds}ث`;
        sfx.pop();
        showToast(`⏱️ ${ctx.getPartner().name} منحك +15 ثانية إضافية! 💖`);
      }
      if (msg.type === 'td_answer') {
        receiveTargetAnswer(msg.text);
      }
      if (msg.type === 'td_verdict') {
        applyVerdict(msg.verdict, msg.penalty, false);
      }
      if (msg.type === 'td_next_round') {
        if (msg.round <= round && phase === 'wheel') return;
        const prevLvl = currentLevel();
        round = msg.round;
        if (heatMode === 'auto' && currentLevel() > prevLvl) {
          sfx.levelUp();
          launchConfetti(50);
          showToast(`🔥 ارتفعت الحرارة! دخلتما ${TD_LEVELS[currentLevel()].badge}!`);
        }
        enterWheelPhase();
      }
    },
  };
}
