// ============================================================================
// Frontier Kings — Offline Idle Strategy Engine (localStorage: frontier_kings_v1)
// ============================================================================

(function () {
  const SAVE_KEY = "frontier_kings_v1";
  const DATA = window.FK_DATA;
  const ICONS = window.FK_ICONS;
  const WORLD_MAP = DATA.generateWorldMap();

  let state = null;
  let activeTab = "city";
  let researchTree = "economy";
  let gangSubTab = "members";
  let selectedTileKey = "5,5";
  let trainQtyCache = {};
  let marchDraft = {};
  let lastRenderHash = "";

  // === HELPERS ===
  function nowMs() { return Date.now(); }

  function fmtNum(n) {
    n = Math.floor(n || 0);
    if (n >= 1000000) return (n / 1000000).toFixed(2).replace(/\.00$/, "") + "M";
    if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
    return n.toLocaleString();
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg, durationMs = 3400) {
    const box = document.getElementById("toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, durationMs);
  }

  function canAfford(cost) {
    return (
      state.resources.food >= (cost.food || 0) &&
      state.resources.wood >= (cost.wood || 0) &&
      state.resources.stone >= (cost.stone || 0)
    );
  }

  function spendResources(cost) {
    state.resources.food -= (cost.food || 0);
    state.resources.wood -= (cost.wood || 0);
    state.resources.stone -= (cost.stone || 0);
  }

  function addResources(gain) {
    state.resources.food += (gain.food || 0);
    state.resources.wood += (gain.wood || 0);
    state.resources.stone += (gain.stone || 0);
  }

  function renderCostRow(cost) {
    const parts = [];
    for (const r of ["food", "wood", "stone"]) {
      const need = cost[r] || 0;
      if (need <= 0) continue;
      const short = state.resources[r] < need;
      parts.push(`<span class="cost-item ${short ? "short" : ""}">${ICONS[r]}${fmtNum(need)}</span>`);
    }
    return parts.join("");
  }

  // === STATE INIT / LOAD / SAVE ===
  function createDefaultState() {
    return {
      version: 1,
      playerName: "Frontier Boss",
      townName: "Dusty Creek",
      lastTickMs: nowMs(),
      resources: { food: 950, wood: 950, stone: 750 },
      speedups: 5,
      gangCoins: 60,
      buildings: {
        townHall: 1,
        ranch: 1,
        lumberMill: 1,
        stoneQuarry: 1,
        barracks: 1,
        rifleRange: 1,
        stable: 1,
        wagonYard: 1,
        academy: 1,
        fortWall: 1
      },
      troops: {
        gunner_t1: 20,
        gunner_t2: 0,
        sniper_t1: 10,
        sniper_t2: 0,
        cowboy_t1: 10,
        cowboy_t2: 0,
        wagon_t1: 10,
        wagon_t2: 0
      },
      research: {},
      queues: {
        build: null,
        research: null,
        train: {}
      },
      marches: [],
      reports: [],
      unreadReports: 0,
      gang: null,
      gangHelpsPending: 3,
      lastHelpRefreshMs: nowMs(),
      stats: {
        banditsDefeated: 0,
        rivalsDefeated: 0,
        totalGathered: 0
      }
    };
  }

  function saveState() {
    try {
      state.lastTickMs = nowMs();
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Save failed:", e);
    }
  }

  function loadState() {
    let raw = null;
    try {
      raw = localStorage.getItem(SAVE_KEY);
    } catch (e) {
      raw = null;
    }
    if (!raw) {
      state = createDefaultState();
      saveState();
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      state = Object.assign(def, parsed);
      state.resources = Object.assign(def.resources, parsed.resources || {});
      state.buildings = Object.assign(def.buildings, parsed.buildings || {});
      state.troops = Object.assign(def.troops, parsed.troops || {});
      state.research = Object.assign({}, parsed.research || {});
      state.queues = Object.assign({ build: null, research: null, train: {} }, parsed.queues || {});
      state.queues.train = state.queues.train || {};
      state.marches = Array.isArray(parsed.marches) ? parsed.marches : [];
      state.reports = Array.isArray(parsed.reports) ? parsed.reports : [];
      state.stats = Object.assign(def.stats, parsed.stats || {});
    } catch (e) {
      console.warn("Corrupt save, resetting:", e);
      state = createDefaultState();
    }

    // Offline catch-up (capped at 12 hours)
    const elapsedSec = Math.min(43200, Math.max(0, (nowMs() - (state.lastTickMs || nowMs())) / 1000));
    if (elapsedSec >= 5) {
      const prod = DATA.getProductionPerHour(state);
      const gainFood = Math.floor((prod.food / 3600) * elapsedSec);
      const gainWood = Math.floor((prod.wood / 3600) * elapsedSec);
      const gainStone = Math.floor((prod.stone / 3600) * elapsedSec);
      addResources({ food: gainFood, wood: gainWood, stone: gainStone });
      processQueues(nowMs(), true);
      if (elapsedSec >= 20 && (gainFood + gainWood + gainStone > 0)) {
        showToast(`Welcome back! Collected +${fmtNum(gainFood)} Food, +${fmtNum(gainWood)} Wood, +${fmtNum(gainStone)} Stone`, 4600);
      }
    }
    saveState();
  }

  // === QUEUE & MARCH PROCESSING ===
  function addReport(report) {
    state.reports.unshift(Object.assign({ id: "rep_" + nowMs() + "_" + Math.random().toString(36).slice(2, 6), time: nowMs() }, report));
    if (state.reports.length > 30) state.reports.length = 30;
    state.unreadReports = (state.unreadReports || 0) + 1;
  }

  function addGangLog(who, text) {
    if (!state.gang) return;
    state.gang.board.unshift({ who, text, time: nowMs() });
    if (state.gang.board.length > 30) state.gang.board.length = 30;
  }

  function processQueues(now, silent = false) {
    let changed = false;

    // 1. Build Queue
    if (state.queues.build && now >= state.queues.build.endMs) {
      const q = state.queues.build;
      state.buildings[q.buildingId] = q.targetLevel;
      state.queues.build = null;
      changed = true;
      if (!silent) showToast(`🏛️ ${DATA.BUILDINGS[q.buildingId].name} reached Lv.${q.targetLevel}!`);
    }

    // 2. Research Queue
    if (state.queues.research && now >= state.queues.research.endMs) {
      const q = state.queues.research;
      state.research[q.techId] = q.targetLevel;
      state.queues.research = null;
      changed = true;
      if (!silent) showToast(`📜 Research complete: ${DATA.RESEARCH[q.techId].name} Lv.${q.targetLevel}!`);
    }

    // 3. Training Queues (per building)
    for (const [bId, q] of Object.entries(state.queues.train)) {
      if (q && now >= q.endMs) {
        state.troops[q.troopId] = (state.troops[q.troopId] || 0) + q.count;
        delete state.queues.train[bId];
        changed = true;
        if (!silent) showToast(`🤠 Trained ${q.count}x ${DATA.TROOPS[q.troopId].name}!`);
      }
    }

    // 4. World Map Marches
    const remainingMarches = [];
    for (const m of state.marches) {
      if (m.phase === "outbound" && now >= m.phaseEndMs) {
        if (m.mission === "gather") {
          m.phase = "gathering";
          const fastLv = state.research.fastWagons || 0;
          const gangWagon = state.gang ? (state.gang.perks.wagonTrain || 0) : 0;
          const gatherDur = Math.max(8, Math.round(16 / (1 + fastLv * 0.2 + gangWagon * 0.15)));
          m.phaseEndMs = now + gatherDur * 1000;
          changed = true;
        } else {
          // Resolve combat against Bandit or Rival Town
          const enemyGarrison = m.mission === "bandit"
            ? DATA.getBanditGarrison(m.targetLevel)
            : (DATA.AI_RIVALS.find(r => r.id === m.rivalId) || {}).garrison || {};
          const wallLv = m.mission === "rival"
            ? ((DATA.AI_RIVALS.find(r => r.id === m.rivalId) || {}).wallLevel || 1)
            : 0;

          const res = DATA.resolveBattle(m.troops, enemyGarrison, state, wallLv);
          m.troops = res.surviving;
          const lootMult = 1 + (state.gang ? (state.gang.perks.outlawBounty || 0) * 0.15 : 0);
          let loot = { food: 0, wood: 0, stone: 0 };
          let bonusCoins = 0;
          let bonusSpeedups = 0;

          if (res.victory) {
            let rawLoot;
            if (m.mission === "bandit") {
              rawLoot = DATA.getBanditLoot(m.targetLevel);
              bonusCoins = rawLoot.gangCoins || 0;
              bonusSpeedups = rawLoot.speedups || 0;
              state.stats.banditsDefeated++;
            } else {
              const riv = DATA.AI_RIVALS.find(r => r.id === m.rivalId);
              rawLoot = riv ? riv.loot : { food: 400, wood: 400, stone: 300 };
              bonusCoins = 20;
              bonusSpeedups = 1;
              state.stats.rivalsDefeated++;
            }
            const totalWanted = (rawLoot.food + rawLoot.wood + rawLoot.stone) * lootMult;
            const capRatio = totalWanted > 0 ? Math.min(1, res.carryCapacity / totalWanted) : 0;
            loot = {
              food: Math.round(rawLoot.food * lootMult * capRatio),
              wood: Math.round(rawLoot.wood * lootMult * capRatio),
              stone: Math.round(rawLoot.stone * lootMult * capRatio)
            };
          }

          m.loot = loot;
          m.bonusCoins = bonusCoins;
          m.bonusSpeedups = bonusSpeedups;
          m.battleResult = res;
          m.phase = "returning";
          m.phaseEndMs = now + m.travelSec * 1000;
          changed = true;

          addReport({
            kind: res.victory ? "win" : "loss",
            title: `${res.victory ? "Victory" : "Defeat"} at ${m.targetLabel}`,
            summary: `Power ${fmtNum(res.attackerPower)} vs ${fmtNum(res.defenderPower)} • Lost ${res.totalLost} troops`,
            loot,
            bonusCoins,
            bonusSpeedups
          });
          if (!silent) {
            showToast(res.victory ? `⚔️ Victory at ${m.targetLabel}! Troops returning with loot.` : `💀 Defeated at ${m.targetLabel}. Survivors returning.`);
          }
        }
      } else if (m.phase === "gathering" && now >= m.phaseEndMs) {
        const stats = DATA.calcArmyStats(m.troops, state, 0);
        const gathered = Math.min(m.nodeAmount, stats.load);
        m.loot = { food: 0, wood: 0, stone: 0 };
        m.loot[m.resource] = gathered;
        m.bonusCoins = 5;
        m.phase = "returning";
        m.phaseEndMs = now + m.travelSec * 1000;
        changed = true;
      }

      if (m.phase === "returning" && now >= m.phaseEndMs) {
        // Return troops + deposit loot
        for (const [tid, qty] of Object.entries(m.troops || {})) {
          if (qty > 0) state.troops[tid] = (state.troops[tid] || 0) + qty;
        }
        if (m.loot) {
          addResources(m.loot);
          const sum = (m.loot.food || 0) + (m.loot.wood || 0) + (m.loot.stone || 0);
          state.stats.totalGathered += sum;
          if (m.mission === "gather") {
            addReport({
              kind: "gather",
              title: `Gathered at ${m.targetLabel}`,
              summary: `Wagons returned with +${fmtNum(m.loot[m.resource])} ${DATA.RESOURCES[m.resource].name}`,
              loot: m.loot,
              bonusCoins: m.bonusCoins || 0
            });
            if (!silent) showToast(`🧺 March returned: +${fmtNum(m.loot[m.resource])} ${DATA.RESOURCES[m.resource].name}!`);
          } else if (!silent && sum > 0) {
            showToast(`💰 Loot delivered: +${fmtNum(m.loot.food)}F +${fmtNum(m.loot.wood)}W +${fmtNum(m.loot.stone)}S!`);
          }
        }
        if (m.bonusCoins) state.gangCoins += m.bonusCoins;
        if (m.bonusSpeedups) state.speedups += m.bonusSpeedups;
        changed = true;
        continue; // march finished
      }
      remainingMarches.push(m);
    }
    state.marches = remainingMarches;

    // Refresh simulated Gang Helps every 90s
    if (state.gang && (now - (state.lastHelpRefreshMs || 0)) >= 90000) {
      state.gangHelpsPending = Math.min(5, (state.gangHelpsPending || 0) + 2);
      state.lastHelpRefreshMs = now;
      changed = true;
    }

    if (changed) saveState();
    return changed;
  }

  // === GAME ACTIONS ===
  function startUpgrade(buildingId) {
    if (state.queues.build) {
      showToast("Builder is already busy! Speed up or wait.");
      return;
    }
    const b = DATA.BUILDINGS[buildingId];
    const cur = state.buildings[buildingId] || 0;
    if (cur >= b.maxLevel) return;
    const next = cur + 1;
    if (buildingId !== "townHall" && next > (state.buildings.townHall || 1)) {
      showToast(`Upgrade Town Hall to Lv.${next} first!`);
      return;
    }
    const cost = DATA.getBuildingCost(buildingId, next);
    if (!canAfford(cost)) {
      showToast("Not enough Food, Wood, or Stone!");
      return;
    }
    spendResources(cost);
    const dur = DATA.getBuildingTimeSec(buildingId, next, state);
    state.queues.build = {
      buildingId,
      targetLevel: next,
      startMs: nowMs(),
      endMs: nowMs() + dur * 1000,
      helped: false
    };
    saveState();
    showToast(`🔨 Upgrading ${b.name} to Lv.${next} (${fmtTime(dur)})`);
    renderAll();
  }

  function startResearch(techId) {
    if (state.queues.research) {
      showToast("Research Academy is already busy!");
      return;
    }
    const r = DATA.RESEARCH[techId];
    const cur = state.research[techId] || 0;
    if (cur >= r.maxLevel) return;
    const next = cur + 1;
    const cost = DATA.getResearchCost(techId, next);
    if (!canAfford(cost)) {
      showToast("Not enough resources for this research!");
      return;
    }
    spendResources(cost);
    const dur = DATA.getResearchTimeSec(techId, next, state);
    state.queues.research = {
      techId,
      targetLevel: next,
      startMs: nowMs(),
      endMs: nowMs() + dur * 1000,
      helped: false
    };
    saveState();
    showToast(`📜 Researching ${r.name} Lv.${next} (${fmtTime(dur)})`);
    renderAll();
  }

  function startTrain(troopId, count) {
    const t = DATA.TROOPS[troopId];
    if (t.researchReq && !(state.research[t.researchReq] >= 1)) {
      showToast(`Unlock ${DATA.RESEARCH[t.researchReq].name} in Research first!`);
      return;
    }
    if (state.queues.train[t.building]) {
      showToast(`${DATA.BUILDINGS[t.building].name} is already training troops!`);
      return;
    }
    const bLv = state.buildings[t.building] || 1;
    const maxBatch = DATA.getMaxTrainBatch(bLv);
    count = Math.max(1, Math.min(maxBatch, Math.floor(count || 1)));
    const totalCost = {
      food: t.cost.food * count,
      wood: t.cost.wood * count,
      stone: t.cost.stone * count
    };
    if (!canAfford(totalCost)) {
      showToast("Not enough resources to train that batch!");
      return;
    }
    spendResources(totalCost);
    const dur = DATA.getTrainTimeSec(troopId, count, bLv);
    state.queues.train[t.building] = {
      troopId,
      count,
      startMs: nowMs(),
      endMs: nowMs() + dur * 1000
    };
    saveState();
    showToast(`🤠 Training ${count}x ${t.name} (${fmtTime(dur)})`);
    renderAll();
  }

  function speedUpQueue(kind, subKey, isFree) {
    let q = null;
    if (kind === "build") q = state.queues.build;
    else if (kind === "research") q = state.queues.research;
    else if (kind === "train") q = state.queues.train[subKey];
    if (!q) return;

    const remSec = (q.endMs - nowMs()) / 1000;
    if (isFree) {
      if (remSec > 15) return;
      q.endMs = nowMs();
    } else {
      if (state.speedups <= 0) {
        showToast("No 5m Speedups left! Raid Bandits or Help Gangmates to earn more.");
        return;
      }
      state.speedups -= 1;
      q.endMs = Math.max(nowMs(), q.endMs - 300 * 1000);
      showToast("⏩ Used 5m Speedup!");
    }
    processQueues(nowMs());
    saveState();
    renderAll();
  }

  function askGangHelp(kind) {
    if (!state.gang) {
      showToast("Create or join a Gang first to use Gang Help!");
      return;
    }
    const q = kind === "build" ? state.queues.build : state.queues.research;
    if (!q || q.helped) return;
    q.helped = true;
    const remMs = Math.max(0, q.endMs - nowMs());
    const quickLv = state.gang.perks.quickHands || 0;
    const memberCount = (state.gang.members || []).length;
    const pct = Math.min(0.65, 0.25 + quickLv * 0.05 + Math.min(6, memberCount) * 0.03);
    const shavedMs = Math.max(8000, Math.round(remMs * pct));
    q.endMs = Math.max(nowMs(), q.endMs - shavedMs);
    const helper = state.gang.members.length > 0
      ? state.gang.members[Math.floor(Math.random() * state.gang.members.length)].name
      : "Your Gang";
    addGangLog(helper, `helped speed up your ${kind} by ${fmtTime(shavedMs / 1000)}!`);
    processQueues(nowMs());
    saveState();
    showToast(`🤝 ${helper} shaved ${fmtTime(shavedMs / 1000)} off your ${kind}!`);
    renderAll();
  }

  // === GANG ACTIONS ===
  function createGang(name, tag, motto) {
    name = (name || "").trim().slice(0, 24);
    tag = (tag || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    motto = (motto || "Ride together, rule the frontier.").trim().slice(0, 60);
    if (name.length < 2 || tag.length < 2) {
      showToast("Enter a Gang Name and a 2–4 letter TAG.");
      return;
    }
    state.gang = {
      id: "player_gang_" + nowMs(),
      isCustom: true,
      name,
      tag,
      motto,
      role: "Boss",
      perks: { frontierSpirit: 0, quickHands: 0, outlawBounty: 0, wagonTrain: 0 },
      members: [
        { id: "npc_starter", name: "Deputy Buck", role: "Officer", power: 1100 }
      ],
      board: [
        { who: "Deputy Buck", text: `Welcome to [${tag}] ${name}, Boss! Tap Help to speed up builds.`, time: nowMs() }
      ]
    };
    state.gangHelpsPending = 3;
    saveState();
    showToast(`⭐ Founded [${tag}] ${name}!`);
    renderAll();
  }

  function joinAiGang(aiId) {
    const g = DATA.AI_GANGS.find(x => x.id === aiId);
    if (!g) return;
    state.gang = {
      id: g.id,
      isCustom: false,
      name: g.name,
      tag: g.tag,
      motto: g.motto,
      role: "Officer",
      perks: { frontierSpirit: 1, quickHands: 0, outlawBounty: 0, wagonTrain: 0 },
      members: g.members.map((m, idx) => ({ id: "ai_" + idx, name: m.name, role: m.role, power: m.power })),
      board: [
        { who: g.members[0].name, text: `Glad to have you in [${g.tag}] ${g.name}! Let's dominate the frontier.`, time: nowMs() }
      ]
    };
    state.gangHelpsPending = 3;
    saveState();
    showToast(`⭐ Joined [${g.tag}] ${g.name}!`);
    renderAll();
  }

  function leaveGang() {
    if (!state.gang) return;
    const oldName = state.gang.name;
    state.gang = null;
    saveState();
    showToast(`Left ${oldName}.`);
    renderAll();
  }

  function helpGangmates() {
    if (!state.gang || (state.gangHelpsPending || 0) <= 0) return;
    const count = state.gangHelpsPending;
    state.gangHelpsPending = 0;
    const coinsEarned = count * 15;
    state.gangCoins += coinsEarned;
    const gotSpeedup = count >= 2 ? 1 : 0;
    if (gotSpeedup) state.speedups += gotSpeedup;
    addGangLog(state.playerName, `helped ${count} gangmates (+${coinsEarned} Gang Coins${gotSpeedup ? ", +1 Speedup" : ""}).`);
    saveState();
    showToast(`🤝 Helped ${count} gangmates! +${coinsEarned} Gang Coins${gotSpeedup ? " & +1 Speedup" : ""}`);
    renderAll();
  }

  function recruitNpc(npcId) {
    if (!state.gang) return;
    const npc = DATA.NPC_RECRUITS.find(n => n.id === npcId);
    if (!npc) return;
    if (state.gang.members.some(m => m.id === npcId)) return;
    if (state.gangCoins < npc.recruitCost) {
      showToast(`Need ${npc.recruitCost} Gang Coins to recruit ${npc.name}.`);
      return;
    }
    state.gangCoins -= npc.recruitCost;
    state.gang.members.push({ id: npc.id, name: npc.name, role: npc.role, power: npc.power });
    addGangLog(npc.name, npc.quote);
    saveState();
    showToast(`🤠 Recruited ${npc.name} (+${fmtNum(npc.power)} Gang Power)!`);
    renderAll();
  }

  function upgradeGangPerk(perkId) {
    if (!state.gang) return;
    const p = DATA.GANG_PERKS[perkId];
    const cur = state.gang.perks[perkId] || 0;
    if (cur >= p.maxLevel) return;
    const cost = Math.round(p.baseCoinCost * Math.pow(p.coinScale, cur));
    if (state.gangCoins < cost) {
      showToast(`Need ${cost} Gang Coins!`);
      return;
    }
    state.gangCoins -= cost;
    state.gang.perks[perkId] = cur + 1;
    addGangLog(state.playerName, `upgraded Gang Perk ${p.name} to Lv.${cur + 1}!`);
    saveState();
    showToast(`⭐ ${p.name} upgraded to Lv.${cur + 1}!`);
    renderAll();
  }

  function postGangMessage(text) {
    if (!state.gang) return;
    text = (text || "").trim().slice(0, 140);
    if (!text) return;
    addGangLog(state.playerName, text);
    saveState();
    renderMain();
  }

  // === WORLD MAP & MARCH DISPATCH ===
  function openMarchModal(tile) {
    const maxMarches = DATA.getMaxMarches(state);
    if (state.marches.length >= maxMarches) {
      showToast(`All ${maxMarches} March slot(s) busy! Upgrade Town Hall for more slots.`);
      return;
    }
    const available = DATA.TROOP_ORDER.filter(tid => (state.troops[tid] || 0) > 0);
    if (available.length === 0) {
      showToast("You have no idle troops in town! Train some troops first.");
      return;
    }
    marchDraft = {};
    // Smart default preset
    if (tile.kind === "foodNode" || tile.kind === "woodNode" || tile.kind === "stoneNode") {
      // Prioritize Horsewagons for gathering
      available.forEach(tid => {
        marchDraft[tid] = DATA.TROOPS[tid].type === "wagon" ? state.troops[tid] : 0;
      });
      const totalSelected = Object.values(marchDraft).reduce((a, b) => a + b, 0);
      if (totalSelected === 0) {
        available.forEach(tid => { marchDraft[tid] = state.troops[tid]; });
      }
    } else {
      available.forEach(tid => { marchDraft[tid] = state.troops[tid]; });
    }

    renderMarchModal(tile);
  }

  function renderMarchModal(tile) {
    const dist = Math.max(1, Math.hypot(tile.x - 5, tile.y - 5));
    const stats = DATA.calcArmyStats(marchDraft, state, 0);
    const gangWagon = state.gang ? (state.gang.perks.wagonTrain || 0) : 0;
    const travelSec = Math.max(5, Math.round((dist * 42) / (stats.speed * (1 + gangWagon * 0.15))));
    const isGather = tile.kind.endsWith("Node");
    const missionLabel = isGather ? "Gather Resources" : (tile.kind === "bandit" ? "Raid Outlaw Camp" : "Attack Rival Town");

    const rows = DATA.TROOP_ORDER.filter(tid => (state.troops[tid] || 0) > 0).map(tid => {
      const t = DATA.TROOPS[tid];
      const maxQ = state.troops[tid];
      const curQ = marchDraft[tid] || 0;
      return `
        <div class="march-troop-row">
          <div>
            <strong>T${t.tier} ${t.name}</strong>
            <div class="muted">Avail: ${maxQ} • Load: ${t.load} • Pwr: ${t.power}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="range" min="0" max="${maxQ}" value="${curQ}" data-march-tid="${tid}" style="width:90px;accent-color:var(--gold);" />
            <span style="min-width:28px;text-align:right;font-weight:800;color:var(--gold-bright);">${curQ}</span>
          </div>
        </div>
      `;
    }).join("");

    openModal(`${missionLabel} — ${tile.label}`, `
      <div class="stat-row" style="margin-bottom:10px;">
        <span class="stat-chip">⚔️ March Power: ${fmtNum(stats.power)}</span>
        <span class="stat-chip">🧺 Carry Load: ${fmtNum(stats.load)}</span>
        <span class="stat-chip">🐎 Travel: ${fmtTime(travelSec)}</span>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:10px;">
        <button class="btn btn-sm btn-secondary" type="button" id="btnMarchAll">Select All</button>
        <button class="btn btn-sm btn-secondary" type="button" id="btnMarchWagons">Wagons Only</button>
        <button class="btn btn-sm btn-secondary" type="button" id="btnMarchClear">Clear</button>
      </div>
      <div>${rows}</div>
      <div style="margin-top:12px;display:flex;justify-content:flex-end;gap:8px;">
        <button class="btn btn-secondary" type="button" id="btnCancelMarch">Cancel</button>
        <button class="btn ${isGather ? "btn-green" : "btn-red"}" type="button" id="btnConfirmMarch" ${stats.count === 0 ? "disabled" : ""}>
          ${isGather ? "🐎 Dispatch Gather" : "⚔️ Launch Attack"}
        </button>
      </div>
    `);

    document.querySelectorAll("[data-march-tid]").forEach(inp => {
      inp.addEventListener("input", (e) => {
        marchDraft[e.target.dataset.marchTid] = parseInt(e.target.value, 10) || 0;
        renderMarchModal(tile);
      });
    });
    document.getElementById("btnMarchAll").onclick = () => {
      DATA.TROOP_ORDER.forEach(tid => { if (state.troops[tid] > 0) marchDraft[tid] = state.troops[tid]; });
      renderMarchModal(tile);
    };
    document.getElementById("btnMarchWagons").onclick = () => {
      DATA.TROOP_ORDER.forEach(tid => {
        if (state.troops[tid] > 0) marchDraft[tid] = DATA.TROOPS[tid].type === "wagon" ? state.troops[tid] : 0;
      });
      renderMarchModal(tile);
    };
    document.getElementById("btnMarchClear").onclick = () => {
      marchDraft = {};
      renderMarchModal(tile);
    };
    document.getElementById("btnCancelMarch").onclick = closeModal;
    document.getElementById("btnConfirmMarch").onclick = () => {
      dispatchMarch(tile, marchDraft, travelSec);
      closeModal();
    };
  }

  function dispatchMarch(tile, troopsSent, travelSec) {
    const clean = {};
    let total = 0;
    for (const [tid, qty] of Object.entries(troopsSent)) {
      const q = Math.min(state.troops[tid] || 0, Math.max(0, Math.floor(qty)));
      if (q > 0) {
        clean[tid] = q;
        state.troops[tid] -= q;
        total += q;
      }
    }
    if (total === 0) return;

    const mission = tile.kind.endsWith("Node") ? "gather" : (tile.kind === "bandit" ? "bandit" : "rival");
    state.marches.push({
      id: "m_" + nowMs(),
      mission,
      targetLabel: tile.label,
      x: tile.x,
      y: tile.y,
      resource: tile.resource || null,
      nodeAmount: tile.amount || 0,
      targetLevel: tile.level || 1,
      rivalId: tile.rivalId || null,
      troops: clean,
      travelSec,
      phase: "outbound",
      phaseEndMs: nowMs() + travelSec * 1000
    });
    saveState();
    showToast(`🐎 March dispatched to ${tile.label} (${fmtTime(travelSec)})!`);
    renderAll();
  }

  // === RENDERING ===
  function renderHud() {
    const emblem = document.getElementById("hudEmblem");
    emblem.innerHTML = ICONS.gang;
    const tagPrefix = state.gang ? `[${state.gang.tag}] ` : "";
    document.getElementById("hudPlayerName").textContent = tagPrefix + state.playerName;
    document.getElementById("hudPlayerPower").innerHTML = `${ICONS.power} <span>Power: ${fmtNum(DATA.calcTotalPower(state))}</span>`;

    const badge = document.getElementById("reportsBadge");
    if (state.unreadReports > 0) {
      badge.style.display = "flex";
      badge.textContent = state.unreadReports > 9 ? "9+" : String(state.unreadReports);
    } else {
      badge.style.display = "none";
    }

    const prod = DATA.getProductionPerHour(state);
    document.getElementById("hudResBar").innerHTML = `
      <div class="res-pill">${ICONS.food}<div class="res-info"><span class="res-val">${fmtNum(state.resources.food)}</span><span class="res-rate">+${fmtNum(prod.food)}/h</span></div></div>
      <div class="res-pill">${ICONS.wood}<div class="res-info"><span class="res-val">${fmtNum(state.resources.wood)}</span><span class="res-rate">+${fmtNum(prod.wood)}/h</span></div></div>
      <div class="res-pill">${ICONS.stone}<div class="res-info"><span class="res-val">${fmtNum(state.resources.stone)}</span><span class="res-rate">+${fmtNum(prod.stone)}/h</span></div></div>
      <div class="res-pill">${ICONS.speedup}<div class="res-info"><span class="res-val">${state.speedups}x 5m</span><span class="res-rate" style="color:var(--gold);">Speedups</span></div></div>
    `;
  }

  function renderQueues() {
    const strip = document.getElementById("queuesStrip");
    const now = nowMs();
    const pills = [];

    if (state.queues.build) {
      const q = state.queues.build;
      const rem = Math.max(0, (q.endMs - now) / 1000);
      pills.push(`
        <div class="queue-pill">
          <div class="queue-pill-info">
            <div class="queue-pill-title">🔨 Building ${DATA.BUILDINGS[q.buildingId].name} Lv.${q.targetLevel}</div>
            <div class="queue-pill-sub">Remaining: ${fmtTime(rem)}</div>
          </div>
          <div class="queue-pill-btns">
            ${rem <= 15 ? `<button class="btn btn-sm btn-green" data-speed-free="build">Free</button>` : `<button class="btn btn-sm" data-speed-item="build">⏩ 5m</button>`}
            ${state.gang && !q.helped ? `<button class="btn btn-sm btn-secondary" data-gang-help="build">🤝 Ask Help</button>` : ""}
          </div>
        </div>
      `);
    }

    if (state.queues.research) {
      const q = state.queues.research;
      const rem = Math.max(0, (q.endMs - now) / 1000);
      pills.push(`
        <div class="queue-pill">
          <div class="queue-pill-info">
            <div class="queue-pill-title">📜 Researching ${DATA.RESEARCH[q.techId].name} Lv.${q.targetLevel}</div>
            <div class="queue-pill-sub">Remaining: ${fmtTime(rem)}</div>
          </div>
          <div class="queue-pill-btns">
            ${rem <= 15 ? `<button class="btn btn-sm btn-green" data-speed-free="research">Free</button>` : `<button class="btn btn-sm" data-speed-item="research">⏩ 5m</button>`}
            ${state.gang && !q.helped ? `<button class="btn btn-sm btn-secondary" data-gang-help="research">🤝 Ask Help</button>` : ""}
          </div>
        </div>
      `);
    }

    for (const [bId, q] of Object.entries(state.queues.train)) {
      const rem = Math.max(0, (q.endMs - now) / 1000);
      pills.push(`
        <div class="queue-pill">
          <div class="queue-pill-info">
            <div class="queue-pill-title">🤠 Training ${q.count}x ${DATA.TROOPS[q.troopId].name}</div>
            <div class="queue-pill-sub">${DATA.BUILDINGS[bId].name} • ${fmtTime(rem)}</div>
          </div>
          <div class="queue-pill-btns">
            ${rem <= 15 ? `<button class="btn btn-sm btn-green" data-speed-free="train" data-sub="${bId}">Free</button>` : `<button class="btn btn-sm" data-speed-item="train" data-sub="${bId}">⏩ 5m</button>`}
          </div>
        </div>
      `);
    }

    for (const m of state.marches) {
      const rem = Math.max(0, (m.phaseEndMs - now) / 1000);
      const phaseLabel = m.phase === "outbound" ? "Marching to" : m.phase === "gathering" ? "Gathering at" : "Returning from";
      pills.push(`
        <div class="queue-pill">
          <div class="queue-pill-info">
            <div class="queue-pill-title">🐎 ${phaseLabel} ${esc(m.targetLabel)}</div>
            <div class="queue-pill-sub">ETA: ${fmtTime(rem)}</div>
          </div>
        </div>
      `);
    }

    strip.innerHTML = pills.join("");
    strip.querySelectorAll("[data-speed-free]").forEach(btn => {
      btn.onclick = () => speedUpQueue(btn.dataset.speedFree, btn.dataset.sub, true);
    });
    strip.querySelectorAll("[data-speed-item]").forEach(btn => {
      btn.onclick = () => speedUpQueue(btn.dataset.speedItem, btn.dataset.sub, false);
    });
    strip.querySelectorAll("[data-gang-help]").forEach(btn => {
      btn.onclick = () => askGangHelp(btn.dataset.gangHelp);
    });
  }

  function renderCityTab() {
    const thLv = state.buildings.townHall || 1;
    const prod = DATA.getProductionPerHour(state);
    const cards = DATA.BUILDING_ORDER.map(bid => {
      const b = DATA.BUILDINGS[bid];
      const lv = state.buildings[bid] || 0;
      const isMax = lv >= b.maxLevel;
      const next = lv + 1;
      const cost = isMax ? null : DATA.getBuildingCost(bid, next);
      const dur = isMax ? 0 : DATA.getBuildingTimeSec(bid, next, state);
      const capped = !isMax && bid !== "townHall" && next > thLv;
      const busy = state.queues.build && state.queues.build.buildingId === bid;

      let statChip = "";
      if (b.produces) statChip = `Output: +${fmtNum(prod[b.produces])}/hr`;
      else if (b.trains) statChip = `Max Batch: ${DATA.getMaxTrainBatch(lv)} troops`;
      else if (bid === "townHall") statChip = `March Slots: ${DATA.getMaxMarches(state)} • Cap: Lv.${lv}`;
      else if (bid === "academy") statChip = `Research Speed: +${lv * 6}%`;
      else if (bid === "fortWall") statChip = `Garrison Def: +${lv * 8}%`;

      return `
        <article class="card ${busy ? "highlight" : ""}">
          <div class="card-top">
            <div class="card-icon">${ICONS[b.icon]}</div>
            <div class="card-body">
              <div class="card-title-row">
                <span class="card-title">${b.name}</span>
                <span class="lv-badge">Lv.${lv}/${b.maxLevel}</span>
              </div>
              <div class="card-desc">${b.desc}</div>
            </div>
          </div>
          <div class="stat-row">
            <span class="stat-chip">${statChip}</span>
            <span class="stat-chip">⭐ +${b.powerPerLevel} Power/lv</span>
          </div>
          ${isMax ? `<div class="muted"><strong>Max Level Reached</strong></div>` : `
            <div class="cost-row">${renderCostRow(cost)} <span class="muted">⏱ ${fmtTime(dur)}</span></div>
            <div class="card-footer">
              <span class="muted">${capped ? `Requires Town Hall Lv.${next}` : (busy ? "Upgrading now..." : `Next: Lv.${next}`)}</span>
              <button class="btn btn-sm" data-upgrade="${bid}" ${(capped || state.queues.build || !canAfford(cost)) ? "disabled" : ""}>
                ${busy ? "Building..." : `Upgrade Lv.${next}`}
              </button>
            </div>
          `}
        </article>
      `;
    }).join("");

    return `
      <div class="section-head">
        <div>
          <h1 class="section-title">🏛️ ${esc(state.townName)}</h1>
          <p class="section-sub">Upgrade your frontier buildings to boost idle income, troops & march slots.</p>
        </div>
      </div>
      <div class="card-grid">${cards}</div>
    `;
  }

  function renderTroopsTab() {
    const totalTroops = Object.values(state.troops).reduce((a, b) => a + b, 0);
    const armyStats = DATA.calcArmyStats(state.troops, state, 0);

    const cards = DATA.TROOP_ORDER.map(tid => {
      const t = DATA.TROOPS[tid];
      const owned = state.troops[tid] || 0;
      const bLv = state.buildings[t.building] || 1;
      const maxBatch = DATA.getMaxTrainBatch(bLv);
      const locked = t.researchReq && !(state.research[t.researchReq] >= 1);
      const busy = Boolean(state.queues.train[t.building]);
      const qty = Math.min(maxBatch, Math.max(1, trainQtyCache[tid] || Math.min(5, maxBatch)));
      trainQtyCache[tid] = qty;
      const batchCost = { food: t.cost.food * qty, wood: t.cost.wood * qty, stone: t.cost.stone * qty };
      const batchDur = DATA.getTrainTimeSec(tid, qty, bLv);

      return `
        <article class="card ${t.tier === 2 ? "highlight" : ""}">
          <div class="card-top">
            <div class="card-icon">${ICONS[t.icon]}</div>
            <div class="card-body">
              <div class="card-title-row">
                <span class="card-title">${t.name}</span>
                <span class="lv-badge ${t.tier === 2 ? "tier2" : ""}">T${t.tier} • Owned: ${fmtNum(owned)}</span>
              </div>
              <div class="card-desc">${t.role}</div>
            </div>
          </div>
          <div class="stat-row">
            <span class="stat-chip">⚔️ ATK ${t.atk}</span>
            <span class="stat-chip">🛡️ DEF ${t.def}</span>
            <span class="stat-chip">❤️ HP ${t.hp}</span>
            <span class="stat-chip">🧺 Load ${t.load}</span>
            <span class="stat-chip">🐎 Spd ${t.speed}</span>
          </div>
          ${locked ? `
            <div class="card-footer">
              <span class="muted">🔒 Unlock <strong>${DATA.RESEARCH[t.researchReq].name}</strong> in Research</span>
              <button class="btn btn-sm btn-secondary" data-goto-research="military">Go to Research</button>
            </div>
          ` : `
            <div class="train-controls">
              <input class="train-slider" type="range" min="1" max="${maxBatch}" value="${qty}" data-train-slider="${tid}" />
              <span class="train-qty" id="tqty_${tid}">${qty}x</span>
              <button class="btn btn-sm" data-train-btn="${tid}" ${(busy || !canAfford(batchCost)) ? "disabled" : ""}>
                ${busy ? "Busy" : `Train ${qty}`}
              </button>
            </div>
            <div class="cost-row" id="tcost_${tid}">${renderCostRow(batchCost)} <span class="muted">⏱ ${fmtTime(batchDur)}</span></div>
          `}
        </article>
      `;
    }).join("");

    return `
      <div class="section-head">
        <div>
          <h1 class="section-title">🤠 Frontier Army (${fmtNum(totalTroops)} idle)</h1>
          <p class="section-sub">Gunner &gt; Cowboy &gt; Sniper &gt; Gunner • Horsewagons carry huge gather loads &amp; siege walls.</p>
        </div>
        <span class="lv-badge">Army Power: ${fmtNum(armyStats.power)}</span>
      </div>
      <div class="card-grid">${cards}</div>
    `;
  }

  function renderResearchTab() {
    const ids = DATA.RESEARCH_ORDER[researchTree] || [];
    const cards = ids.map(rid => {
      const r = DATA.RESEARCH[rid];
      const lv = state.research[rid] || 0;
      const isMax = lv >= r.maxLevel;
      const next = lv + 1;
      const cost = isMax ? null : DATA.getResearchCost(rid, next);
      const dur = isMax ? 0 : DATA.getResearchTimeSec(rid, next, state);
      const busy = state.queues.research && state.queues.research.techId === rid;

      return `
        <article class="card ${busy ? "highlight" : ""}">
          <div class="card-top">
            <div class="card-icon">${ICONS[r.icon]}</div>
            <div class="card-body">
              <div class="card-title-row">
                <span class="card-title">${r.name}</span>
                <span class="lv-badge">Lv.${lv}/${r.maxLevel}</span>
              </div>
              <div class="card-desc">${r.effectText(Math.max(1, next))}</div>
            </div>
          </div>
          <div class="stat-row">
            <span class="stat-chip">${lv > 0 ? "Active: " + r.effectText(lv) : "Not researched yet"}</span>
            <span class="stat-chip">⭐ +${r.powerPerLevel} Power</span>
          </div>
          ${isMax ? `<div class="muted" style="color:var(--green);"><strong>✅ Completed</strong></div>` : `
            <div class="cost-row">${renderCostRow(cost)} <span class="muted">⏱ ${fmtTime(dur)}</span></div>
            <div class="card-footer">
              <span class="muted">${busy ? "Researching..." : `Next: Lv.${next}`}</span>
              <button class="btn btn-sm" data-research="${rid}" ${(state.queues.research || !canAfford(cost)) ? "disabled" : ""}>
                ${busy ? "Researching..." : "Research"}
              </button>
            </div>
          `}
        </article>
      `;
    }).join("");

    return `
      <div class="section-head">
        <div>
          <h1 class="section-title">📜 Research Academy (Lv.${state.buildings.academy || 1})</h1>
          <p class="section-sub">Unlock T2 troops and permanent economy & combat bonuses.</p>
        </div>
      </div>
      <div class="subtabs">
        <button class="subtab ${researchTree === "economy" ? "active" : ""}" data-rtree="economy" type="button">🌾 Economy Tree</button>
        <button class="subtab ${researchTree === "military" ? "active" : ""}" data-rtree="military" type="button">⚔️ Military &amp; T2 Troops</button>
      </div>
      <div class="card-grid">${cards}</div>
    `;
  }

  function tileIcon(t) {
    if (t.kind === "playerTown") return ICONS.townHall;
    if (t.kind === "rivalTown") return ICONS.rivalTown;
    if (t.kind === "bandit") return ICONS.bandit;
    if (t.kind === "foodNode") return ICONS.food;
    if (t.kind === "woodNode") return ICONS.wood;
    if (t.kind === "stoneNode") return ICONS.stone;
    return "";
  }

  function renderMapTab() {
    const tilesHtml = WORLD_MAP.tiles.map(t => {
      const key = t.x + "," + t.y;
      const sel = key === selectedTileKey ? "selected" : "";
      const lvBadge = t.level ? `<span class="tile-lv">${t.level}</span>` : "";
      return `<button class="map-tile kind-${t.kind} ${sel}" data-tile="${key}" type="button" title="${esc(t.label)} (${t.x},${t.y})">${tileIcon(t)}${lvBadge}</button>`;
    }).join("");

    const [sx, sy] = selectedTileKey.split(",").map(Number);
    const tile = WORLD_MAP.tiles.find(t => t.x === sx && t.y === sy) || WORLD_MAP.tiles[60];
    let inspectorHtml = "";

    if (tile.kind === "playerTown") {
      inspectorHtml = `
        <div class="card highlight">
          <div class="card-title-row"><span class="card-title">🏛️ ${esc(state.townName)} (5, 5)</span><span class="lv-badge">Your Town</span></div>
          <div class="card-desc">Tap any Ranch, Timber Grove, Stone Quarry, Outlaw Camp, or Rival Town on the map to dispatch a march!</div>
          <div class="stat-row">
            <span class="stat-chip">🐎 Active Marches: ${state.marches.length} / ${DATA.getMaxMarches(state)}</span>
            <span class="stat-chip">⚔️ Bandits Defeated: ${state.stats.banditsDefeated}</span>
            <span class="stat-chip">🏴 Rivals Raided: ${state.stats.rivalsDefeated}</span>
          </div>
        </div>
      `;
    } else if (tile.kind.endsWith("Node")) {
      const resName = DATA.RESOURCES[tile.resource].name;
      inspectorHtml = `
        <div class="card highlight">
          <div class="card-title-row"><span class="card-title">${tile.label} (${tile.x}, ${tile.y})</span><span class="lv-badge">${fmtNum(tile.amount)} ${resName}</span></div>
          <div class="card-desc">Send Horsewagons here for massive carry load! Earns ${resName} + 5 Gang Coins per trip.</div>
          <div class="card-footer">
            <span class="muted">Marches: ${state.marches.length}/${DATA.getMaxMarches(state)}</span>
            <button class="btn btn-sm btn-green" id="btnDispatchTile">🐎 Gather ${resName}</button>
          </div>
        </div>
      `;
    } else if (tile.kind === "bandit") {
      const garr = DATA.getBanditGarrison(tile.level);
      const estPower = DATA.calcArmyStats(garr, null, 0).power;
      const loot = DATA.getBanditLoot(tile.level);
      inspectorHtml = `
        <div class="card highlight">
          <div class="card-title-row"><span class="card-title">🏴 ${tile.label} (${tile.x}, ${tile.y})</span><span class="lv-badge tier2">Power ~${fmtNum(estPower)}</span></div>
          <div class="card-desc">PvE Outlaw Camp. Defeat them for Food, Wood, Stone, +${loot.gangCoins} Gang Coins${loot.speedups ? " & +1 Speedup" : ""}!</div>
          <div class="cost-row">${renderCostRow(loot)}</div>
          <div class="card-footer">
            <span class="muted">Marches: ${state.marches.length}/${DATA.getMaxMarches(state)}</span>
            <button class="btn btn-sm btn-red" id="btnDispatchTile">⚔️ Raid Outlaws</button>
          </div>
        </div>
      `;
    } else if (tile.kind === "rivalTown") {
      const riv = DATA.AI_RIVALS.find(r => r.id === tile.rivalId);
      const estPower = DATA.calcArmyStats(riv.garrison, null, riv.wallLevel).power;
      inspectorHtml = `
        <div class="card highlight">
          <div class="card-title-row">
            <span class="card-title">🏰 ${esc(riv.townName)} — [${riv.gangTag}] ${esc(riv.name)}</span>
            <span class="lv-badge tier2">Wall Lv.${riv.wallLevel}</span>
          </div>
          <div class="card-desc">AI Rival Outlaw Town. Bring Horsewagons for +40% Siege bonus vs Fort Walls and big loot carry!</div>
          <div class="stat-row">
            <span class="stat-chip">⚔️ Garrison Power: ~${fmtNum(estPower)}</span>
            <span class="stat-chip">🪙 +20 Gang Coins &amp; +1 Speedup</span>
          </div>
          <div class="cost-row">${renderCostRow(riv.loot)}</div>
          <div class="card-footer">
            <span class="muted">Coordinates (${tile.x}, ${tile.y})</span>
            <button class="btn btn-sm btn-red" id="btnDispatchTile">⚔️ Attack Rival Town</button>
          </div>
        </div>
      `;
    } else {
      inspectorHtml = `
        <div class="card">
          <div class="card-title">🏜️ Frontier Plains (${tile.x}, ${tile.y})</div>
          <div class="card-desc">Open prairie. Tap a resource node, Outlaw Camp, or Rival Town to dispatch troops.</div>
        </div>
      `;
    }

    return `
      <div class="section-head">
        <div>
          <h1 class="section-title">🗺️ Frontier Map</h1>
          <p class="section-sub">Gather Food, Wood &amp; Stone, raid Outlaw Camps, or attack Rival Towns.</p>
        </div>
        <span class="lv-badge">Marches: ${state.marches.length}/${DATA.getMaxMarches(state)}</span>
      </div>
      <div class="map-legend">
        <span class="legend-chip">🏛️ Your Town</span>
        <span class="legend-chip">🌾 Food</span>
        <span class="legend-chip">🪵 Wood</span>
        <span class="legend-chip">🪨 Stone</span>
        <span class="legend-chip">🏴 Bandits</span>
        <span class="legend-chip">🏰 Rival Towns</span>
      </div>
      <div class="map-wrap">
        <div class="map-grid">${tilesHtml}</div>
      </div>
      <div class="tile-inspector">${inspectorHtml}</div>
    `;
  }

  function calcPlayerGangPower() {
    if (!state.gang) return 0;
    const membersPower = (state.gang.members || []).reduce((s, m) => s + (m.power || 0), 0);
    return membersPower + DATA.calcTotalPower(state);
  }

  function renderGangTab() {
    if (!state.gang) {
      const dirCards = DATA.AI_GANGS.map(g => `
        <article class="card">
          <div class="card-title-row">
            <span class="card-title"><span class="gang-tag">${g.tag}</span>${esc(g.name)}</span>
            <span class="lv-badge">Power: ${fmtNum(g.basePower)}</span>
          </div>
          <div class="card-desc">"${esc(g.motto)}" • ${g.members.length} outlaws</div>
          <div class="card-footer">
            <span class="muted">Boss: ${esc(g.members[0].name)}</span>
            <button class="btn btn-sm btn-green" data-join-gang="${g.id}">Join Gang</button>
          </div>
        </article>
      `).join("");

      return `
        <div class="section-head">
          <div>
            <h1 class="section-title">⭐ Frontier Gangs</h1>
            <p class="section-sub">Found your own Gang or join an outlaw posse for Gang Help, Perks &amp; Leaderboard glory.</p>
          </div>
        </div>
        <div class="card highlight" style="margin-bottom:12px;">
          <div class="card-title">🤠 Create Your Own Gang</div>
          <div class="form-group">
            <label class="form-label" for="inpGangName">Gang Name</label>
            <input class="text-input" id="inpGangName" placeholder="e.g. Lone Star Outlaws" maxlength="24" />
          </div>
          <div class="form-group">
            <label class="form-label" for="inpGangTag">Gang Tag (2–4 letters)</label>
            <input class="text-input" id="inpGangTag" placeholder="e.g. STAR" maxlength="4" style="text-transform:uppercase;" />
          </div>
          <div class="form-group">
            <label class="form-label" for="inpGangMotto">Motto</label>
            <input class="text-input" id="inpGangMotto" placeholder="Fast horses, full wagons." maxlength="60" />
          </div>
          <button class="btn" id="btnCreateGang" type="button">⭐ Create Gang</button>
        </div>
        <h2 class="section-title" style="font-size:15px;margin-bottom:8px;">Or Join an Existing Frontier Gang</h2>
        <div class="card-grid">${dirCards}</div>
      `;
    }

    const g = state.gang;
    const gangPower = calcPlayerGangPower();
    let subHtml = "";

    if (gangSubTab === "members") {
      const roster = [
        { name: state.playerName + " (You)", role: g.role, power: DATA.calcTotalPower(state), isMe: true },
        ...(g.members || [])
      ].map(m => `
        <div class="rank-row ${m.isMe ? "is-me" : ""}">
          <div><strong>${esc(m.name)}</strong> <span class="muted">• ${esc(m.role)}</span></div>
          <span class="lv-badge">${fmtNum(m.power)}</span>
        </div>
      `).join("");

      const recruits = DATA.NPC_RECRUITS.filter(n => !(g.members || []).some(m => m.id === n.id)).map(n => `
        <div class="card">
          <div class="card-title-row">
            <span class="card-title">🤠 ${esc(n.name)}</span>
            <span class="lv-badge">+${fmtNum(n.power)} Power</span>
          </div>
          <div class="card-desc">${esc(n.role)} — "${esc(n.quote)}"</div>
          <div class="card-footer">
            <span class="cost-item">${ICONS.gangCoin} ${n.recruitCost} Gang Coins</span>
            <button class="btn btn-sm" data-recruit="${n.id}" ${state.gangCoins < n.recruitCost ? "disabled" : ""}>Recruit</button>
          </div>
        </div>
      `).join("");

      subHtml = `
        <div class="card" style="margin-bottom:10px;">
          <div class="card-title" style="margin-bottom:6px;">Gang Roster (${1 + (g.members || []).length})</div>
          ${roster}
        </div>
        ${recruits ? `<h3 class="section-title" style="font-size:15px;margin-bottom:8px;">Recruit Outlaws for Your Gang</h3><div class="card-grid">${recruits}</div>` : `<div class="muted">All Frontier Outlaws recruited!</div>`}
      `;
    } else if (gangSubTab === "perks") {
      subHtml = `<div class="card-grid">${Object.values(DATA.GANG_PERKS).map(p => {
        const lv = g.perks[p.id] || 0;
        const isMax = lv >= p.maxLevel;
        const cost = Math.round(p.baseCoinCost * Math.pow(p.coinScale, lv));
        return `
          <article class="card">
            <div class="card-title-row">
              <span class="card-title">⭐ ${p.name}</span>
              <span class="lv-badge">Lv.${lv}/${p.maxLevel}</span>
            </div>
            <div class="card-desc">${p.desc(Math.max(1, lv + (isMax ? 0 : 1)))}</div>
            <div class="card-footer">
              ${isMax ? `<span style="color:var(--green);font-weight:700;">✅ Maxed</span>` : `
                <span class="cost-item">${ICONS.gangCoin} ${cost} Gang Coins</span>
                <button class="btn btn-sm" data-perk="${p.id}" ${state.gangCoins < cost ? "disabled" : ""}>Upgrade</button>
              `}
            </div>
          </article>
        `;
      }).join("")}</div>`;
    } else {
      const msgs = (g.board || []).map(m => `
        <div class="log-msg">
          <span class="log-who">${esc(m.who)}</span>
          <span class="log-time">${new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          <div>${esc(m.text)}</div>
        </div>
      `).join("");

      subHtml = `
        <div class="card">
          <div class="card-title">💬 Gang Board &amp; Activity Log</div>
          <div class="board-log">${msgs || '<div class="muted">No messages yet.</div>'}</div>
          <div class="input-row">
            <input class="text-input" id="inpGangChat" placeholder="Post to your Gang Board..." maxlength="140" />
            <button class="btn btn-sm" id="btnSendGangChat" type="button">Post</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="gang-banner">
        <div>
          <div style="font-size:17px;font-weight:900;color:var(--gold-bright);">
            <span class="gang-tag">${esc(g.tag)}</span>${esc(g.name)}
          </div>
          <div class="muted">"${esc(g.motto)}" • Total Power: <strong>${fmtNum(gangPower)}</strong></div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="cost-item" style="font-weight:800;">${ICONS.gangCoin} ${fmtNum(state.gangCoins)} Coins</span>
          <button class="btn btn-sm btn-secondary" id="btnLeaveGang" type="button">Leave</button>
        </div>
      </div>

      <div class="card highlight" style="margin-bottom:10px;">
        <div class="card-footer" style="margin-top:0;">
          <div>
            <div class="card-title">🤝 Gang Help Center</div>
            <div class="muted">${state.gangHelpsPending > 0 ? `${state.gangHelpsPending} gangmates need help speeding up builds!` : "All gangmates helped! More requests arrive soon."}</div>
          </div>
          <button class="btn btn-sm btn-green" id="btnHelpAll" ${state.gangHelpsPending <= 0 ? "disabled" : ""}>
            🤝 Help All (${state.gangHelpsPending})
          </button>
        </div>
      </div>

      <div class="subtabs">
        <button class="subtab ${gangSubTab === "members" ? "active" : ""}" data-gsub="members" type="button">🤠 Members</button>
        <button class="subtab ${gangSubTab === "perks" ? "active" : ""}" data-gsub="perks" type="button">⭐ Perks</button>
        <button class="subtab ${gangSubTab === "board" ? "active" : ""}" data-gsub="board" type="button">💬 Board</button>
      </div>
      ${subHtml}
    `;
  }

  function renderMain() {
    const main = document.getElementById("mainContent");
    if (activeTab === "city") main.innerHTML = renderCityTab();
    else if (activeTab === "troops") main.innerHTML = renderTroopsTab();
    else if (activeTab === "research") main.innerHTML = renderResearchTab();
    else if (activeTab === "map") main.innerHTML = renderMapTab();
    else if (activeTab === "gang") main.innerHTML = renderGangTab();

    bindMainEvents();
  }

  function bindMainEvents() {
    const main = document.getElementById("mainContent");

    // City upgrades
    main.querySelectorAll("[data-upgrade]").forEach(btn => {
      btn.onclick = () => startUpgrade(btn.dataset.upgrade);
    });

    // Troops training
    main.querySelectorAll("[data-train-slider]").forEach(inp => {
      inp.oninput = (e) => {
        const tid = e.target.dataset.trainSlider;
        const qty = parseInt(e.target.value, 10) || 1;
        trainQtyCache[tid] = qty;
        const t = DATA.TROOPS[tid];
        const bLv = state.buildings[t.building] || 1;
        const cost = { food: t.cost.food * qty, wood: t.cost.wood * qty, stone: t.cost.stone * qty };
        const dur = DATA.getTrainTimeSec(tid, qty, bLv);
        const qEl = document.getElementById("tqty_" + tid);
        const cEl = document.getElementById("tcost_" + tid);
        if (qEl) qEl.textContent = qty + "x";
        if (cEl) cEl.innerHTML = `${renderCostRow(cost)} <span class="muted">⏱ ${fmtTime(dur)}</span>`;
        const bEl = main.querySelector(`[data-train-btn="${tid}"]`);
        if (bEl && !state.queues.train[t.building]) {
          bEl.textContent = "Train " + qty;
          bEl.disabled = !canAfford(cost);
        }
      };
    });
    main.querySelectorAll("[data-train-btn]").forEach(btn => {
      btn.onclick = () => {
        const tid = btn.dataset.trainBtn;
        startTrain(tid, trainQtyCache[tid] || 1);
      };
    });
    main.querySelectorAll("[data-goto-research]").forEach(btn => {
      btn.onclick = () => {
        researchTree = btn.dataset.gotoResearch;
        switchTab("research");
      };
    });

    // Research
    main.querySelectorAll("[data-rtree]").forEach(btn => {
      btn.onclick = () => { researchTree = btn.dataset.rtree; renderMain(); };
    });
    main.querySelectorAll("[data-research]").forEach(btn => {
      btn.onclick = () => startResearch(btn.dataset.research);
    });

    // World Map
    main.querySelectorAll("[data-tile]").forEach(btn => {
      btn.onclick = () => { selectedTileKey = btn.dataset.tile; renderMain(); };
    });
    const dispatchBtn = document.getElementById("btnDispatchTile");
    if (dispatchBtn) {
      dispatchBtn.onclick = () => {
        const [sx, sy] = selectedTileKey.split(",").map(Number);
        const tile = WORLD_MAP.tiles.find(t => t.x === sx && t.y === sy);
        if (tile) openMarchModal(tile);
      };
    }

    // Gang
    const createBtn = document.getElementById("btnCreateGang");
    if (createBtn) {
      createBtn.onclick = () => {
        createGang(
          document.getElementById("inpGangName").value,
          document.getElementById("inpGangTag").value,
          document.getElementById("inpGangMotto").value
        );
      };
    }
    main.querySelectorAll("[data-join-gang]").forEach(btn => {
      btn.onclick = () => joinAiGang(btn.dataset.joinGang);
    });
    const leaveBtn = document.getElementById("btnLeaveGang");
    if (leaveBtn) leaveBtn.onclick = leaveGang;
    const helpBtn = document.getElementById("btnHelpAll");
    if (helpBtn) helpBtn.onclick = helpGangmates;
    main.querySelectorAll("[data-gsub]").forEach(btn => {
      btn.onclick = () => { gangSubTab = btn.dataset.gsub; renderMain(); };
    });
    main.querySelectorAll("[data-recruit]").forEach(btn => {
      btn.onclick = () => recruitNpc(btn.dataset.recruit);
    });
    main.querySelectorAll("[data-perk]").forEach(btn => {
      btn.onclick = () => upgradeGangPerk(btn.dataset.perk);
    });
    const sendChatBtn = document.getElementById("btnSendGangChat");
    const chatInp = document.getElementById("inpGangChat");
    if (sendChatBtn && chatInp) {
      const send = () => {
        postGangMessage(chatInp.value);
      };
      sendChatBtn.onclick = send;
      chatInp.onkeydown = (e) => { if (e.key === "Enter") send(); };
    }
  }

  function renderAll() {
    renderHud();
    renderQueues();
    renderMain();
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll(".nav-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    renderMain();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // === MODALS ===
  function openModal(title, bodyHtml) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = bodyHtml;
    document.getElementById("modalBackdrop").classList.add("open");
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.remove("open");
  }

  function openReportsModal() {
    state.unreadReports = 0;
    saveState();
    renderHud();

    const list = state.reports.length === 0
      ? '<div class="muted">No reports yet. Send a Gather or Raid march from the World Map!</div>'
      : state.reports.map(r => `
          <div class="report-card ${r.kind}">
            <div class="card-title-row">
              <strong>${esc(r.title)}</strong>
              <span class="muted">${new Date(r.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            <div class="muted" style="margin:3px 0 5px;">${esc(r.summary)}</div>
            ${r.loot ? `<div class="cost-row">${renderCostRow(r.loot)} ${r.bonusCoins ? `<span class="cost-item">🪙 +${r.bonusCoins}</span>` : ""} ${r.bonusSpeedups ? `<span class="cost-item">⏩ +${r.bonusSpeedups}</span>` : ""}</div>` : ""}
          </div>
        `).join("");

    openModal("📜 Battle & Gather Reports", list);
  }

  function openLeaderboardModal(mode = "players") {
    const myPower = DATA.calcTotalPower(state);
    let rowsHtml = "";

    if (mode === "players") {
      const players = [
        { name: state.playerName, tag: state.gang ? state.gang.tag : "", power: myPower, isMe: true },
        ...DATA.AI_RIVALS.map(r => ({ name: r.name, tag: r.gangTag, power: r.power, isMe: false }))
      ].sort((a, b) => b.power - a.power);

      rowsHtml = players.map((p, idx) => `
        <div class="rank-row ${p.isMe ? "is-me" : ""}">
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="rank-num">#${idx + 1}</span>
            <span>${p.tag ? `<span class="gang-tag">${esc(p.tag)}</span>` : ""}<strong>${esc(p.name)}</strong></span>
          </div>
          <span class="lv-badge">${fmtNum(p.power)}</span>
        </div>
      `).join("");
    } else {
      const gangs = DATA.AI_GANGS
        .filter(g => !state.gang || state.gang.id !== g.id)
        .map(g => ({ name: g.name, tag: g.tag, power: g.basePower, isMe: false }));
      if (state.gang) {
        gangs.push({ name: state.gang.name, tag: state.gang.tag, power: calcPlayerGangPower(), isMe: true });
      }
      gangs.sort((a, b) => b.power - a.power);

      rowsHtml = gangs.map((g, idx) => `
        <div class="rank-row ${g.isMe ? "is-me" : ""}">
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="rank-num">#${idx + 1}</span>
            <span><span class="gang-tag">${esc(g.tag)}</span><strong>${esc(g.name)}</strong></span>
          </div>
          <span class="lv-badge">${fmtNum(g.power)}</span>
        </div>
      `).join("");
    }

    openModal("🏆 Frontier Leaderboards", `
      <div class="subtabs">
        <button class="subtab ${mode === "players" ? "active" : ""}" id="lbPlayers" type="button">🤠 Top Players</button>
        <button class="subtab ${mode === "gangs" ? "active" : ""}" id="lbGangs" type="button">⭐ Top Gangs</button>
      </div>
      ${rowsHtml}
    `);

    document.getElementById("lbPlayers").onclick = () => openLeaderboardModal("players");
    document.getElementById("lbGangs").onclick = () => openLeaderboardModal("gangs");
  }

  function openSettingsModal() {
    openModal("⚙️ Governor & Local Save", `
      <div class="form-group">
        <label class="form-label" for="setPlayerName">Governor / Outlaw Name</label>
        <input class="text-input" id="setPlayerName" value="${esc(state.playerName)}" maxlength="20" />
      </div>
      <div class="form-group">
        <label class="form-label" for="setTownName">Town Name</label>
        <input class="text-input" id="setTownName" value="${esc(state.townName)}" maxlength="24" />
      </div>
      <button class="btn btn-green" id="btnSaveNames" type="button" style="width:100%;margin-bottom:14px;">Save Profile</button>

      <div class="card" style="margin-bottom:10px;">
        <div class="card-title">💾 Offline Local Save (Roblox-Ready Data)</div>
        <div class="card-desc">All progress saves automatically on your device (<code>frontier_kings_v1</code>). Export JSON anytime for backup.</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-sm btn-secondary" id="btnExportSave" type="button">Copy Save JSON</button>
          <button class="btn btn-sm btn-red" id="btnResetSave" type="button">Reset Game</button>
        </div>
      </div>
    `);

    document.getElementById("btnSaveNames").onclick = () => {
      const pn = document.getElementById("setPlayerName").value.trim().slice(0, 20);
      const tn = document.getElementById("setTownName").value.trim().slice(0, 24);
      if (pn) state.playerName = pn;
      if (tn) state.townName = tn;
      saveState();
      showToast("✅ Profile updated!");
      closeModal();
      renderAll();
    };
    document.getElementById("btnExportSave").onclick = () => {
      const json = JSON.stringify(state);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(json).then(() => showToast("📋 Save JSON copied to clipboard!"));
      } else {
        showToast("Save stored in localStorage key frontier_kings_v1.");
      }
    };
    document.getElementById("btnResetSave").onclick = () => {
      if (confirm("Reset your Frontier Kings town and start fresh?")) {
        localStorage.removeItem(SAVE_KEY);
        state = createDefaultState();
        saveState();
        closeModal();
        showToast("Town reset to fresh frontier start.");
        renderAll();
      }
    };
  }

  // === 1-SECOND IDLE TICK ===
  function gameTick() {
    const now = nowMs();
    const dtSec = Math.min(10, Math.max(0, (now - state.lastTickMs) / 1000));
    state.lastTickMs = now;

    const prod = DATA.getProductionPerHour(state);
    state.resources.food += (prod.food / 3600) * dtSec;
    state.resources.wood += (prod.wood / 3600) * dtSec;
    state.resources.stone += (prod.stone / 3600) * dtSec;

    const queueChanged = processQueues(now, false);
    renderHud();
    renderQueues();

    // Refresh main tab only when a queue completes or resource affordability might shift noticeably
    if (queueChanged) {
      renderMain();
    } else {
      const hash = Math.floor(state.resources.food / 10) + "_" + Math.floor(state.resources.wood / 10) + "_" + Math.floor(state.resources.stone / 10);
      if (hash !== lastRenderHash && (activeTab === "city" || activeTab === "research")) {
        lastRenderHash = hash;
        renderMain();
      }
    }
  }

  // === BOOT ===
  function init() {
    loadState();

    document.querySelectorAll(".nav-btn").forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    document.getElementById("btnReports").onclick = openReportsModal;
    document.getElementById("btnLeaderboard").onclick = () => openLeaderboardModal("players");
    document.getElementById("btnSettings").onclick = openSettingsModal;
    document.getElementById("btnOpenSettingsFromBadge").onclick = openSettingsModal;
    document.getElementById("modalCloseBtn").onclick = closeModal;
    document.getElementById("modalBackdrop").onclick = (e) => {
      if (e.target.id === "modalBackdrop") closeModal();
    };

    window.addEventListener("beforeunload", saveState);
    setInterval(gameTick, 1000);
    setInterval(saveState, 15000);

    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
