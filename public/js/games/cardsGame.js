// ============================================================================
// Game 2: 🃏 بطاقات السوالف والتحدي (Truth / WYR / Funny / Online Dare)
// ============================================================================

import { CARD_DECKS } from '../data.js';
import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const TYPE_META = {
  truth: '💭 صراحة لطيفة',
  wyr: '⚖️ لو خيروك',
  funny: '😂 ضحك ومواقف',
  dare: '🎯 تحدي أونلاين',
};

export function createCardsGame(ctx) {
  let activeDeck = 'mix';
  let currentCard = null;
  let turnRole = 'host'; // 'host' | 'guest'
  let myVote = null;
  let partnerVote = null;
  let botTimer = null;
  const usedKeys = new Set();

  const flipCard = document.getElementById('flip-card');
  const elTurnBanner = document.getElementById('cards-turn-banner');
  const elBadgeType = document.getElementById('card-badge-type');
  const elOwnerTag = document.getElementById('card-owner-tag');
  const elMainText = document.getElementById('card-main-text');
  const elWyrArea = document.getElementById('wyr-vote-area');
  const btnWyrA = document.getElementById('btn-wyr-a');
  const btnWyrB = document.getElementById('btn-wyr-b');
  const elWyrAText = document.getElementById('wyr-a-text');
  const elWyrBText = document.getElementById('wyr-b-text');
  const elWyrAVoters = document.getElementById('wyr-a-voters');
  const elWyrBVoters = document.getElementById('wyr-b-voters');

  const customDialog = document.getElementById('custom-card-dialog');
  const customForm = document.getElementById('custom-card-form');
  const customType = document.getElementById('custom-card-type');
  const customText = document.getElementById('custom-card-text');

  // Deck tabs
  document.querySelectorAll('[data-deck]').forEach((tab) => {
    tab.addEventListener('click', () => {
      sfx.pop();
      activeDeck = tab.dataset.deck;
      document.querySelectorAll('[data-deck]').forEach((t) => t.classList.toggle('is-active', t === tab));
    });
  });

  // Draw card by clicking button or unflipped card
  document.getElementById('btn-draw-card').addEventListener('click', () => drawNextCard());
  flipCard.addEventListener('click', (e) => {
    if (e.target.closest('.wyr-option-btn')) return;
    if (!currentCard) {
      drawNextCard();
    } else {
      sfx.flip();
      flipCard.classList.toggle('is-flipped');
    }
  });
  flipCard.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      flipCard.click();
    }
  });

  document.getElementById('btn-card-done').addEventListener('click', () => {
    if (!currentCard) {
      showToast('اسحب بطاقة أولاً! 🎴');
      return;
    }
    completeTurn(true);
  });

  document.getElementById('btn-card-swap-turn').addEventListener('click', () => {
    sfx.pop();
    turnRole = turnRole === 'host' ? 'guest' : 'host';
    updateTurnBanner();
    ctx.send({ type: 'cards_turn', turnRole });
  });

  // WYR live voting
  btnWyrA.addEventListener('click', (e) => {
    e.stopPropagation();
    castWyrVote('a');
  });
  btnWyrB.addEventListener('click', (e) => {
    e.stopPropagation();
    castWyrVote('b');
  });

  // Custom Card Modal
  document.getElementById('btn-open-custom-card').addEventListener('click', () => {
    sfx.pop();
    customText.value = '';
    customDialog.showModal();
  });

  document.getElementById('btn-cancel-custom-card').addEventListener('click', () => {
    customDialog.close();
  });

  customForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = customText.value.trim();
    if (!text) return;
    const card = {
      kind: customType.value,
      text,
      customBy: ctx.getMe().name,
    };
    customDialog.close();
    dealCard(card, true);
  });

  function pickRandomCard() {
    const types = activeDeck === 'mix' ? ['truth', 'wyr', 'funny', 'dare'] : [activeDeck];
    const kind = types[Math.floor(Math.random() * types.length)];
    const list = CARD_DECKS[kind];

    const candidates = list.map((item, idx) => ({ item, key: `${kind}-${idx}` }));
    let fresh = candidates.filter((c) => !usedKeys.has(c.key));
    if (fresh.length === 0) {
      candidates.forEach((c) => usedKeys.delete(c.key));
      fresh = candidates;
    }
    const chosen = fresh[Math.floor(Math.random() * fresh.length)];
    usedKeys.add(chosen.key);

    if (kind === 'wyr') {
      return { kind: 'wyr', text: chosen.item.text, a: chosen.item.a, b: chosen.item.b };
    }
    return { kind, text: chosen.item };
  }

  function drawNextCard() {
    const card = pickRandomCard();
    dealCard(card, true);
  }

  function dealCard(card, broadcast = false) {
    if (botTimer) {
      clearTimeout(botTimer);
      botTimer = null;
    }
    currentCard = card;
    myVote = null;
    partnerVote = null;
    sfx.flip();

    // Unflip quickly then flip with new content for crisp visual feel
    flipCard.classList.remove('is-flipped');

    setTimeout(() => {
      elBadgeType.textContent = card.customBy
        ? `✍️ بطاقة خاصة من ${card.customBy}`
        : (TYPE_META[card.kind] || '✨ بطاقة');
      elMainText.textContent = card.text;

      if (card.kind === 'wyr') {
        elWyrArea.classList.remove('hidden');
        elWyrAText.textContent = card.a;
        elWyrBText.textContent = card.b;
        renderWyrVotes();
      } else {
        elWyrArea.classList.add('hidden');
      }

      updateTurnBanner();
      flipCard.classList.add('is-flipped');

      // Mishmish playful demo behavior
      if (ctx.isDemo()) {
        if (card.kind === 'wyr') {
          botTimer = setTimeout(() => {
            partnerVote = Math.random() < 0.5 ? 'a' : 'b';
            renderWyrVotes();
            sfx.soft();
          }, 1200);
        } else if (turnRole !== ctx.getMyRole()) {
          botTimer = setTimeout(() => {
            const botReplies = [
              'سؤال رهيب! بصراحة أحب الجو الهادئ والسمك المشوي واللعب معك 🐱✨',
              'ههههه لو أقولك القصة ما رح توقف ضحك! 😂☁️',
              'تحدي مقبول! أنا جاهز 100% 🔥🐾',
              'هممم سؤال عميق... بس أكيد السحابة الوردية تفوز 💖',
            ];
            ctx.addPartnerChat(botReplies[Math.floor(Math.random() * botReplies.length)]);
          }, 1400);
        }
      }
    }, 160);

    if (broadcast) {
      ctx.send({ type: 'cards_deal', card, turnRole });
    }
  }

  function updateTurnBanner() {
    const isMyTurn = turnRole === ctx.getMyRole();
    const activePlayer = isMyTurn ? ctx.getMe() : ctx.getPartner();
    if (currentCard && currentCard.kind === 'wyr') {
      elTurnBanner.textContent = 'صوّتا معاً على الخيار الأقرب لقلبيكما! ⚖️';
      elOwnerTag.textContent = 'تصويت مشترك 💖';
    } else {
      elTurnBanner.textContent = `دور ${activePlayer.avatar} ${activePlayer.name} للإجابة أو التحدي!`;
      elOwnerTag.textContent = `دور ${activePlayer.name}`;
    }
  }

  function castWyrVote(choice) {
    if (!currentCard || currentCard.kind !== 'wyr') return;
    sfx.pop();
    myVote = choice;
    renderWyrVotes();
    ctx.send({ type: 'cards_wyr_vote', choice });
    if (partnerVote && partnerVote === myVote) {
      spawnFloatingEmoji('💖', 3);
      sfx.match();
    }
  }

  function renderWyrVotes() {
    const me = ctx.getMe();
    const partner = ctx.getPartner();
    btnWyrA.classList.toggle('is-voted', myVote === 'a');
    btnWyrB.classList.toggle('is-voted', myVote === 'b');

    const aList = [];
    const bList = [];
    if (myVote === 'a') aList.push(me.avatar);
    if (myVote === 'b') bList.push(me.avatar);
    if (partnerVote === 'a') aList.push(partner.avatar);
    if (partnerVote === 'b') bList.push(partner.avatar);

    elWyrAVoters.textContent = aList.join(' ');
    elWyrBVoters.textContent = bList.join(' ');
  }

  function completeTurn(broadcast = false) {
    sfx.match();
    launchConfetti(32);
    spawnFloatingEmoji('⭐', 3);

    const rewardedRole = turnRole;
    if (rewardedRole === ctx.getMyRole()) {
      ctx.addScores(1, 0);
    } else {
      ctx.addScores(0, 1);
    }

    turnRole = turnRole === 'host' ? 'guest' : 'host';
    updateTurnBanner();
    showToast('أحسنتما! نقطة جديدة وتبديل الدور ⭐');

    if (broadcast) {
      ctx.send({ type: 'cards_done', rewardedRole, nextTurnRole: turnRole });
    }
  }

  return {
    open() {
      currentCard = null;
      flipCard.classList.remove('is-flipped');
      elWyrArea.classList.add('hidden');
      turnRole = 'host';
      updateTurnBanner();
    },
    close() {
      if (botTimer) {
        clearTimeout(botTimer);
        botTimer = null;
      }
    },
    onMessage(msg) {
      if (msg.type === 'cards_deal') {
        turnRole = msg.turnRole || turnRole;
        dealCard(msg.card, false);
      }
      if (msg.type === 'cards_turn') {
        turnRole = msg.turnRole;
        updateTurnBanner();
      }
      if (msg.type === 'cards_wyr_vote') {
        partnerVote = msg.choice;
        renderWyrVotes();
        if (myVote && myVote === partnerVote) {
          spawnFloatingEmoji('💖', 3);
          sfx.match();
        } else {
          sfx.soft();
        }
      }
      if (msg.type === 'cards_done') {
        sfx.match();
        launchConfetti(28);
        if (msg.rewardedRole === ctx.getMyRole()) ctx.addScores(1, 0);
        else ctx.addScores(0, 1);
        turnRole = msg.nextTurnRole;
        updateTurnBanner();
      }
    },
  };
}
