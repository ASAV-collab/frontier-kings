// ============================================================================
// Frontier Kings — Pure Game Data Tables & Formulas (Roblox Luau-Port Friendly)
// ============================================================================
// All buildings, troops, research, gang perks, AI rivals, map nodes, and
// formulas are pure data + stateless functions so they can be mirrored 1:1
// into Roblox ReplicatedStorage ModuleScripts later.

window.FK_DATA = (function () {
  const RESOURCES = {
    food:  { id: "food",  name: "Food",  color: "#f2c155", icon: "food" },
    wood:  { id: "wood",  name: "Wood",  color: "#d48d4d", icon: "wood" },
    stone: { id: "stone", name: "Stone", color: "#c2bbb0", icon: "stone" }
  };

  // 10 City Buildings (max level 10)
  const BUILDINGS = {
    townHall: {
      id: "townHall",
      name: "Town Hall",
      category: "core",
      icon: "townHall",
      maxLevel: 10,
      baseCost: { food: 180, wood: 220, stone: 160 },
      costScale: 1.62,
      baseTimeSec: 25,
      timeScale: 1.55,
      powerPerLevel: 180,
      desc: "Heart of your frontier town. Raises building level cap & unlocks extra March slots (Lv 1: 1, Lv 3: 2, Lv 6: 3)."
    },
    ranch: {
      id: "ranch",
      name: "Ranch",
      category: "economy",
      icon: "ranch",
      maxLevel: 10,
      baseCost: { food: 60, wood: 110, stone: 60 },
      costScale: 1.55,
      baseTimeSec: 15,
      timeScale: 1.48,
      powerPerLevel: 65,
      produces: "food",
      baseProdPerHour: 360,
      prodScale: 1.42,
      desc: "Raises cattle and grain to produce Food every hour."
    },
    lumberMill: {
      id: "lumberMill",
      name: "Lumber Mill",
      category: "economy",
      icon: "lumberMill",
      maxLevel: 10,
      baseCost: { food: 100, wood: 70, stone: 60 },
      costScale: 1.55,
      baseTimeSec: 15,
      timeScale: 1.48,
      powerPerLevel: 65,
      produces: "wood",
      baseProdPerHour: 340,
      prodScale: 1.42,
      desc: "Saws frontier pine into sturdy Wood every hour."
    },
    stoneQuarry: {
      id: "stoneQuarry",
      name: "Stone Quarry",
      category: "economy",
      icon: "stoneQuarry",
      maxLevel: 10,
      baseCost: { food: 110, wood: 110, stone: 50 },
      costScale: 1.55,
      baseTimeSec: 18,
      timeScale: 1.48,
      powerPerLevel: 70,
      produces: "stone",
      baseProdPerHour: 280,
      prodScale: 1.42,
      desc: "Blasts canyon rock to supply Stone every hour."
    },
    barracks: {
      id: "barracks",
      name: "Barracks",
      category: "military",
      icon: "barracks",
      maxLevel: 10,
      baseCost: { food: 140, wood: 160, stone: 100 },
      costScale: 1.58,
      baseTimeSec: 20,
      timeScale: 1.5,
      powerPerLevel: 95,
      trains: "gunner",
      desc: "Trains Gunners (T1 & T2). Higher levels boost training batch size & speed."
    },
    rifleRange: {
      id: "rifleRange",
      name: "Rifle Range",
      category: "military",
      icon: "rifleRange",
      maxLevel: 10,
      baseCost: { food: 150, wood: 180, stone: 120 },
      costScale: 1.58,
      baseTimeSec: 22,
      timeScale: 1.5,
      powerPerLevel: 95,
      trains: "sniper",
      desc: "Trains Snipers (T1 & T2). Sharpshooters with high attack that counter Gunners."
    },
    stable: {
      id: "stable",
      name: "Stable",
      category: "military",
      icon: "stable",
      maxLevel: 10,
      baseCost: { food: 190, wood: 150, stone: 110 },
      costScale: 1.58,
      baseTimeSec: 22,
      timeScale: 1.5,
      powerPerLevel: 100,
      trains: "cowboy",
      desc: "Trains Cowboys on horseback (T1 & T2). Fast cavalry that counters Snipers."
    },
    wagonYard: {
      id: "wagonYard",
      name: "Wagon Yard",
      category: "military",
      icon: "wagonYard",
      maxLevel: 10,
      baseCost: { food: 140, wood: 210, stone: 140 },
      costScale: 1.58,
      baseTimeSec: 24,
      timeScale: 1.5,
      powerPerLevel: 95,
      trains: "wagon",
      desc: "Builds Horsewagons (T1 & T2). Massive gathering carry load & siege bonus vs Fort Walls."
    },
    academy: {
      id: "academy",
      name: "Research Academy",
      category: "research",
      icon: "academy",
      maxLevel: 10,
      baseCost: { food: 180, wood: 200, stone: 180 },
      costScale: 1.6,
      baseTimeSec: 25,
      timeScale: 1.52,
      powerPerLevel: 120,
      desc: "Unlocks Economy & Military tech, including T2 troops. Each level adds +6% research speed."
    },
    fortWall: {
      id: "fortWall",
      name: "Fort Wall",
      category: "defense",
      icon: "fortWall",
      maxLevel: 10,
      baseCost: { food: 100, wood: 190, stone: 240 },
      costScale: 1.6,
      baseTimeSec: 24,
      timeScale: 1.5,
      powerPerLevel: 110,
      desc: "Timber & stone palisade defending your town. Adds +8% garrison defense per level."
    }
  };

  const BUILDING_ORDER = [
    "townHall", "ranch", "lumberMill", "stoneQuarry",
    "barracks", "rifleRange", "stable", "wagonYard",
    "academy", "fortWall"
  ];

  // 4 Troop Types x T1 & T2
  // Counter triangle: Gunner > Cowboy > Sniper > Gunner; Wagon = Gather & Siege specialist
  const TROOPS = {
    gunner_t1: {
      id: "gunner_t1",
      name: "Gunner",
      tier: 1,
      type: "gunner",
      icon: "gunner",
      building: "barracks",
      researchReq: null,
      counters: "cowboy",
      atk: 12, def: 13, hp: 14, speed: 10, load: 20, power: 4,
      trainTimeSec: 3,
      cost: { food: 25, wood: 20, stone: 10 },
      role: "Frontline infantry • Counters Cowboys"
    },
    gunner_t2: {
      id: "gunner_t2",
      name: "Veteran Gunner",
      tier: 2,
      type: "gunner",
      icon: "gunner",
      building: "barracks",
      researchReq: "t2_gunner",
      counters: "cowboy",
      atk: 22, def: 24, hp: 26, speed: 11, load: 30, power: 9,
      trainTimeSec: 5,
      cost: { food: 55, wood: 45, stone: 25 },
      role: "Elite frontline infantry • Counters Cowboys"
    },
    sniper_t1: {
      id: "sniper_t1",
      name: "Sniper",
      tier: 1,
      type: "sniper",
      icon: "sniper",
      building: "rifleRange",
      researchReq: null,
      counters: "gunner",
      atk: 16, def: 9, hp: 11, speed: 10, load: 15, power: 4,
      trainTimeSec: 3,
      cost: { food: 22, wood: 30, stone: 12 },
      role: "High-damage marksman • Counters Gunners"
    },
    sniper_t2: {
      id: "sniper_t2",
      name: "Deadeye Sniper",
      tier: 2,
      type: "sniper",
      icon: "sniper",
      building: "rifleRange",
      researchReq: "t2_sniper",
      counters: "gunner",
      atk: 30, def: 16, hp: 20, speed: 11, load: 24, power: 9,
      trainTimeSec: 5,
      cost: { food: 48, wood: 65, stone: 30 },
      role: "Deadly long-range rifleman • Counters Gunners"
    },
    cowboy_t1: {
      id: "cowboy_t1",
      name: "Cowboy (Horse)",
      tier: 1,
      type: "cowboy",
      icon: "cowboy",
      building: "stable",
      researchReq: null,
      counters: "sniper",
      atk: 15, def: 11, hp: 13, speed: 16, load: 25, power: 5,
      trainTimeSec: 3.5,
      cost: { food: 35, wood: 18, stone: 10 },
      role: "Fast mounted cavalry • Counters Snipers"
    },
    cowboy_t2: {
      id: "cowboy_t2",
      name: "Frontier Rider",
      tier: 2,
      type: "cowboy",
      icon: "cowboy",
      building: "stable",
      researchReq: "t2_cowboy",
      counters: "sniper",
      atk: 28, def: 20, hp: 24, speed: 19, load: 38, power: 10,
      trainTimeSec: 5.5,
      cost: { food: 75, wood: 40, stone: 25 },
      role: "Armored outrider cavalry • Counters Snipers"
    },
    wagon_t1: {
      id: "wagon_t1",
      name: "Horsewagon",
      tier: 1,
      type: "wagon",
      icon: "wagon",
      building: "wagonYard",
      researchReq: null,
      counters: "wall",
      atk: 9, def: 12, hp: 18, speed: 8, load: 240, power: 4,
      trainTimeSec: 3.5,
      cost: { food: 24, wood: 36, stone: 16 },
      role: "Huge gather load (240) • +40% Siege vs Walls"
    },
    wagon_t2: {
      id: "wagon_t2",
      name: "Armored Wagon",
      tier: 2,
      type: "wagon",
      icon: "wagon",
      building: "wagonYard",
      researchReq: "t2_wagon",
      counters: "wall",
      atk: 18, def: 24, hp: 34, speed: 9, load: 500, power: 9,
      trainTimeSec: 5.5,
      cost: { food: 50, wood: 80, stone: 40 },
      role: "Massive gather load (500) • +40% Siege vs Walls"
    }
  };

  const TROOP_ORDER = [
    "gunner_t1", "gunner_t2",
    "sniper_t1", "sniper_t2",
    "cowboy_t1", "cowboy_t2",
    "wagon_t1",  "wagon_t2"
  ];

  // Research Academy Trees
  const RESEARCH = {
    // Economy Tree
    plows: {
      id: "plows", name: "Iron Plows", tree: "economy", icon: "food",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 120, wood: 140, stone: 80 }, costScale: 1.65,
      baseTimeSec: 20, timeScale: 1.5, powerPerLevel: 85,
      effectText: (lv) => `+${lv * 15}% Food production`
    },
    saws: {
      id: "saws", name: "Cross-Cut Saws", tree: "economy", icon: "wood",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 140, wood: 120, stone: 80 }, costScale: 1.65,
      baseTimeSec: 20, timeScale: 1.5, powerPerLevel: 85,
      effectText: (lv) => `+${lv * 15}% Wood production`
    },
    drills: {
      id: "drills", name: "Quarry Drills", tree: "economy", icon: "stone",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 140, wood: 140, stone: 100 }, costScale: 1.65,
      baseTimeSec: 22, timeScale: 1.5, powerPerLevel: 90,
      effectText: (lv) => `+${lv * 15}% Stone production`
    },
    fastWagons: {
      id: "fastWagons", name: "Fast Wagons", tree: "economy", icon: "wagon",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 150, wood: 180, stone: 120 }, costScale: 1.65,
      baseTimeSec: 25, timeScale: 1.5, powerPerLevel: 100,
      effectText: (lv) => `+${lv * 20}% Gather speed & carry load`
    },
    builders: {
      id: "builders", name: "Frontier Builders", tree: "economy", icon: "townHall",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 160, wood: 190, stone: 160 }, costScale: 1.65,
      baseTimeSec: 24, timeScale: 1.5, powerPerLevel: 100,
      effectText: (lv) => `+${lv * 12}% Building construction speed`
    },

    // Military Tree
    t2_gunner: {
      id: "t2_gunner", name: "T2 Veteran Gunner", tree: "military", icon: "gunner",
      maxLevel: 1, academyReq: 1,
      baseCost: { food: 350, wood: 300, stone: 200 }, costScale: 1,
      baseTimeSec: 40, timeScale: 1, powerPerLevel: 260,
      effectText: () => "Unlocks T2 Veteran Gunners in Barracks"
    },
    t2_sniper: {
      id: "t2_sniper", name: "T2 Deadeye Sniper", tree: "military", icon: "sniper",
      maxLevel: 1, academyReq: 1,
      baseCost: { food: 320, wood: 380, stone: 220 }, costScale: 1,
      baseTimeSec: 40, timeScale: 1, powerPerLevel: 260,
      effectText: () => "Unlocks T2 Deadeye Snipers in Rifle Range"
    },
    t2_cowboy: {
      id: "t2_cowboy", name: "T2 Frontier Rider", tree: "military", icon: "cowboy",
      maxLevel: 1, academyReq: 1,
      baseCost: { food: 420, wood: 280, stone: 220 }, costScale: 1,
      baseTimeSec: 42, timeScale: 1, powerPerLevel: 280,
      effectText: () => "Unlocks T2 Frontier Riders in Stable"
    },
    t2_wagon: {
      id: "t2_wagon", name: "T2 Armored Wagon", tree: "military", icon: "wagon",
      maxLevel: 1, academyReq: 1,
      baseCost: { food: 300, wood: 420, stone: 280 }, costScale: 1,
      baseTimeSec: 42, timeScale: 1, powerPerLevel: 260,
      effectText: () => "Unlocks T2 Armored Wagons in Wagon Yard"
    },
    ironSights: {
      id: "ironSights", name: "Iron Sights", tree: "military", icon: "rifleRange",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 220, wood: 220, stone: 180 }, costScale: 1.7,
      baseTimeSec: 28, timeScale: 1.5, powerPerLevel: 120,
      effectText: (lv) => `+${lv * 10}% All Troop Attack`
    },
    leatherArmor: {
      id: "leatherArmor", name: "Leather Armor", tree: "military", icon: "fortWall",
      maxLevel: 5, academyReq: 1,
      baseCost: { food: 220, wood: 200, stone: 220 }, costScale: 1.7,
      baseTimeSec: 28, timeScale: 1.5, powerPerLevel: 120,
      effectText: (lv) => `+${lv * 10}% All Troop Defense & HP`
    }
  };

  const RESEARCH_ORDER = {
    economy: ["plows", "saws", "drills", "fastWagons", "builders"],
    military: ["t2_gunner", "t2_sniper", "t2_cowboy", "t2_wagon", "ironSights", "leatherArmor"]
  };

  // Gang Perks (upgraded with Gang Coins earned from Helping, Raiding, Gathering)
  const GANG_PERKS = {
    frontierSpirit: {
      id: "frontierSpirit", name: "Frontier Spirit", maxLevel: 5,
      baseCoinCost: 40, coinScale: 1.6,
      desc: (lv) => `+${lv * 10}% Food, Wood & Stone production`
    },
    quickHands: {
      id: "quickHands", name: "Quick Hands", maxLevel: 5,
      baseCoinCost: 45, coinScale: 1.6,
      desc: (lv) => `+${lv * 10}% Build & Research speed + stronger Gang Helps`
    },
    outlawBounty: {
      id: "outlawBounty", name: "Outlaw Bounty", maxLevel: 5,
      baseCoinCost: 50, coinScale: 1.6,
      desc: (lv) => `+${lv * 15}% Loot from Bandit Camps & Rival Towns`
    },
    wagonTrain: {
      id: "wagonTrain", name: "Wagon Train", maxLevel: 5,
      baseCoinCost: 45, coinScale: 1.6,
      desc: (lv) => `+${lv * 15}% World Map gather load & march speed`
    }
  };

  // Simulated NPC Recruits for Player's Gang
  const NPC_RECRUITS = [
    { id: "npc_1", name: "Calamity Kate", role: "Sharpshooter", power: 1450, recruitCost: 25, quote: "Ready to cover your flank, Boss." },
    { id: "npc_2", name: "Dusty Pete", role: "Wagon Boss", power: 1850, recruitCost: 40, quote: "Wagons greased and loaded for the canyon!" },
    { id: "npc_3", name: "Red-Eye Jackson", role: "Outrider", power: 2400, recruitCost: 60, quote: "Fastest saddle west of the Pecos." },
    { id: "npc_4", name: "Sheriff Harlan", role: "Fort Captain", power: 3100, recruitCost: 85, quote: "Nobody breaches our palisade on my watch." },
    { id: "npc_5", name: "Laredo Rose", role: "Quartermaster", power: 3900, recruitCost: 115, quote: "I'll keep the ranches and mills humming." },
    { id: "npc_6", name: "Ironhand Cole", role: "Enforcer", power: 5200, recruitCost: 160, quote: "Point me at the rival towns, Boss." }
  ];

  // Pre-existing AI Gangs (player can join one OR create their own)
  const AI_GANGS = [
    {
      id: "iron_spurs",
      name: "Iron Spurs",
      tag: "IRON",
      motto: "Ride fast, build faster.",
      basePower: 14800,
      members: [
        { name: "Marshal Vance", role: "Boss", power: 5400 },
        { name: "Copper Jake", role: "Officer", power: 4900 },
        { name: "Mesa Annie", role: "Member", power: 4500 }
      ]
    },
    {
      id: "dust_devils",
      name: "Dust Devils",
      tag: "DUST",
      motto: "All gold belongs to the desert.",
      basePower: 11200,
      members: [
        { name: "Viper McGraw", role: "Boss", power: 4300 },
        { name: "Rattlesnake Sal", role: "Officer", power: 3700 },
        { name: "Gravel Gus", role: "Member", power: 3200 }
      ]
    },
    {
      id: "goldtooth",
      name: "Goldtooth Syndicate",
      tag: "GOLD",
      motto: "Wagons full, rifles loaded.",
      basePower: 21500,
      members: [
        { name: "Baron Goldtooth", role: "Boss", power: 8200 },
        { name: "Silver Belle", role: "Officer", power: 7100 },
        { name: "Canyon Buck", role: "Member", power: 6200 }
      ]
    },
    {
      id: "red_mesa",
      name: "Red Mesa Posse",
      tag: "MESA",
      motto: "Hold the ridge, protect the ranch.",
      basePower: 7400,
      members: [
        { name: "Dakota Sam", role: "Boss", power: 2900 },
        { name: "Sagebrush Lou", role: "Member", power: 2400 },
        { name: "Pecos Kid", role: "Member", power: 2100 }
      ]
    }
  ];

  // AI Rival Outlaw Towns placed on the 11x11 Frontier Map
  const AI_RIVALS = [
    {
      id: "rival_1", name: "Blackhat Billy", gangTag: "MESA", townName: "Coyote Gulch",
      x: 3, y: 2, wallLevel: 1, power: 1650,
      garrison: { gunner_t1: 18, sniper_t1: 10, cowboy_t1: 8 },
      loot: { food: 480, wood: 450, stone: 320 }
    },
    {
      id: "rival_2", name: "Rattlesnake Sal", gangTag: "DUST", townName: "Drybone Fort",
      x: 8, y: 2, wallLevel: 2, power: 2900,
      garrison: { gunner_t1: 28, sniper_t1: 22, cowboy_t1: 18 },
      loot: { food: 820, wood: 780, stone: 600 }
    },
    {
      id: "rival_3", name: "Copper Jake", gangTag: "IRON", townName: "Spur Crossing",
      x: 2, y: 8, wallLevel: 3, power: 4600,
      garrison: { gunner_t1: 40, sniper_t1: 30, cowboy_t1: 28, gunner_t2: 10 },
      loot: { food: 1350, wood: 1250, stone: 1050 }
    },
    {
      id: "rival_4", name: "Viper McGraw", gangTag: "DUST", townName: "Viper Ridge",
      x: 9, y: 7, wallLevel: 4, power: 6400,
      garrison: { gunner_t2: 24, sniper_t2: 20, cowboy_t2: 18 },
      loot: { food: 2100, wood: 1950, stone: 1650 }
    },
    {
      id: "rival_5", name: "Marshal Vance", gangTag: "IRON", townName: "Ironhold",
      x: 1, y: 4, wallLevel: 5, power: 8800,
      garrison: { gunner_t2: 38, sniper_t2: 32, cowboy_t2: 30, wagon_t2: 10 },
      loot: { food: 3100, wood: 2900, stone: 2500 }
    },
    {
      id: "rival_6", name: "Baron Goldtooth", gangTag: "GOLD", townName: "El Dorado Keep",
      x: 9, y: 9, wallLevel: 6, power: 12800,
      garrison: { gunner_t2: 60, sniper_t2: 52, cowboy_t2: 48, wagon_t2: 16 },
      loot: { food: 4800, wood: 4500, stone: 4000 }
    }
  ];

  // Deterministic 11x11 Frontier World Map generator
  function generateWorldMap() {
    const size = 11;
    const tiles = [];
    const rivalMap = {};
    AI_RIVALS.forEach(r => { rivalMap[r.x + "," + r.y] = r; });

    // Seeded pseudo-random for consistent layout
    let seed = 1876;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const key = x + "," + y;
        if (x === 5 && y === 5) {
          tiles.push({ x, y, kind: "playerTown", label: "Your Town" });
          continue;
        }
        if (rivalMap[key]) {
          const r = rivalMap[key];
          tiles.push({ x, y, kind: "rivalTown", rivalId: r.id, label: r.townName, level: r.wallLevel });
          continue;
        }
        const dist = Math.hypot(x - 5, y - 5);
        const roll = rand();
        const lv = dist < 2.6 ? 1 : dist < 4.5 ? 2 : 3;
        if (roll < 0.16) {
          tiles.push({ x, y, kind: "foodNode", resource: "food", level: lv, amount: lv * 950, label: `Lv.${lv} Grazing Ranch` });
        } else if (roll < 0.32) {
          tiles.push({ x, y, kind: "woodNode", resource: "wood", level: lv, amount: lv * 900, label: `Lv.${lv} Timber Grove` });
        } else if (roll < 0.47) {
          tiles.push({ x, y, kind: "stoneNode", resource: "stone", level: lv, amount: lv * 800, label: `Lv.${lv} Canyon Quarry` });
        } else if (roll < 0.62) {
          const blv = Math.min(4, dist < 2.3 ? 1 : dist < 3.8 ? 2 : dist < 5.2 ? 3 : 4);
          tiles.push({ x, y, kind: "bandit", level: blv, label: `Lv.${blv} Outlaw Camp` });
        } else {
          tiles.push({ x, y, kind: "plains", label: "Frontier Plains" });
        }
      }
    }
    return { size, tiles };
  }

  function getBanditGarrison(level) {
    if (level === 1) return { gunner_t1: 8, cowboy_t1: 4 };
    if (level === 2) return { gunner_t1: 18, sniper_t1: 12, cowboy_t1: 10 };
    if (level === 3) return { gunner_t1: 30, sniper_t1: 24, cowboy_t1: 22, gunner_t2: 6 };
    return { gunner_t2: 26, sniper_t2: 22, cowboy_t2: 20 };
  }

  function getBanditLoot(level) {
    const base = [0, 260, 580, 1150, 2100][level] || 300;
    return { food: base, wood: Math.round(base * 0.95), stone: Math.round(base * 0.8), gangCoins: level * 8, speedups: level >= 2 ? 1 : 0 };
  }

  // === PURE FORMULAS (Easy to mirror in Luau) ===
  function getBuildingCost(buildingId, nextLevel) {
    const b = BUILDINGS[buildingId];
    const mult = Math.pow(b.costScale, nextLevel - 1);
    return {
      food: Math.round(b.baseCost.food * mult),
      wood: Math.round(b.baseCost.wood * mult),
      stone: Math.round(b.baseCost.stone * mult)
    };
  }

  function getBuildingTimeSec(buildingId, nextLevel, state) {
    const b = BUILDINGS[buildingId];
    const raw = b.baseTimeSec * Math.pow(b.timeScale, nextLevel - 1);
    const builderLv = state.research.builders || 0;
    const gangQuick = state.gang ? (state.gang.perks.quickHands || 0) : 0;
    const speedBonus = 1 + builderLv * 0.12 + gangQuick * 0.10;
    return Math.max(8, Math.round(raw / speedBonus));
  }

  function getResearchCost(techId, nextLevel) {
    const r = RESEARCH[techId];
    const mult = Math.pow(r.costScale, nextLevel - 1);
    return {
      food: Math.round(r.baseCost.food * mult),
      wood: Math.round(r.baseCost.wood * mult),
      stone: Math.round(r.baseCost.stone * mult)
    };
  }

  function getResearchTimeSec(techId, nextLevel, state) {
    const r = RESEARCH[techId];
    const raw = r.baseTimeSec * Math.pow(r.timeScale, nextLevel - 1);
    const acadLv = state.buildings.academy || 0;
    const gangQuick = state.gang ? (state.gang.perks.quickHands || 0) : 0;
    const speedBonus = 1 + acadLv * 0.06 + gangQuick * 0.10;
    return Math.max(10, Math.round(raw / speedBonus));
  }

  function getProductionPerHour(state) {
    const gangSpirit = state.gang ? (state.gang.perks.frontierSpirit || 0) : 0;
    const prod = { food: 60, wood: 60, stone: 45 }; // Town Hall base trickle
    const bFood = state.buildings.ranch || 0;
    const bWood = state.buildings.lumberMill || 0;
    const bStone = state.buildings.stoneQuarry || 0;

    if (bFood > 0) prod.food += BUILDINGS.ranch.baseProdPerHour * Math.pow(BUILDINGS.ranch.prodScale, bFood - 1);
    if (bWood > 0) prod.wood += BUILDINGS.lumberMill.baseProdPerHour * Math.pow(BUILDINGS.lumberMill.prodScale, bWood - 1);
    if (bStone > 0) prod.stone += BUILDINGS.stoneQuarry.baseProdPerHour * Math.pow(BUILDINGS.stoneQuarry.prodScale, bStone - 1);

    prod.food = Math.round(prod.food * (1 + (state.research.plows || 0) * 0.15 + gangSpirit * 0.10));
    prod.wood = Math.round(prod.wood * (1 + (state.research.saws || 0) * 0.15 + gangSpirit * 0.10));
    prod.stone = Math.round(prod.stone * (1 + (state.research.drills || 0) * 0.15 + gangSpirit * 0.10));
    return prod;
  }

  function getMaxMarches(state) {
    const th = state.buildings.townHall || 1;
    if (th >= 6) return 3;
    if (th >= 3) return 2;
    return 1;
  }

  function getMaxTrainBatch(buildingLevel) {
    return 10 + Math.max(0, buildingLevel - 1) * 8;
  }

  function getTrainTimeSec(troopId, count, buildingLevel) {
    const t = TROOPS[troopId];
    const speedMult = 1 + Math.max(0, buildingLevel - 1) * 0.08;
    return Math.max(4, Math.round((t.trainTimeSec * count) / speedMult));
  }

  function calcArmyStats(troopMap, state, wallLevel = 0) {
    const atkMult = state ? (1 + (state.research.ironSights || 0) * 0.10) : 1;
    const defMult = state ? (1 + (state.research.leatherArmor || 0) * 0.10) : 1;
    const loadMult = state
      ? (1 + (state.research.fastWagons || 0) * 0.20 + (state.gang ? (state.gang.perks.wagonTrain || 0) * 0.15 : 0))
      : 1;

    let atk = 0, def = 0, hp = 0, load = 0, power = 0, count = 0, minSpeed = 99;
    const byType = { gunner: 0, sniper: 0, cowboy: 0, wagon: 0 };

    for (const [tid, qty] of Object.entries(troopMap || {})) {
      if (!qty || qty <= 0) continue;
      const t = TROOPS[tid];
      if (!t) continue;
      count += qty;
      byType[t.type] += qty;
      atk += t.atk * qty * atkMult;
      def += t.def * qty * defMult;
      hp += t.hp * qty * defMult;
      load += t.load * qty * loadMult;
      power += t.power * qty;
      if (t.speed < minSpeed) minSpeed = t.speed;
    }

    if (wallLevel > 0) {
      def *= (1 + wallLevel * 0.08);
    }

    return {
      atk: Math.round(atk),
      def: Math.round(def),
      hp: Math.round(hp),
      load: Math.round(load),
      power: Math.round(power),
      count,
      speed: count > 0 ? minSpeed : 10,
      byType
    };
  }

  // Rock-paper-scissors combat resolver (Gunner > Cowboy > Sniper > Gunner, Wagon > Wall)
  function resolveBattle(attackerTroops, defenderTroops, state, wallLevel = 0) {
    const aStats = calcArmyStats(attackerTroops, state, 0);
    const dStats = calcArmyStats(defenderTroops, null, wallLevel);

    // Compute counter bonuses
    let aBonus = 1.0;
    let dBonus = 1.0;
    if (aStats.count > 0 && dStats.count > 0) {
      if (aStats.byType.gunner > 0 && dStats.byType.cowboy > 0) aBonus += 0.14 * (aStats.byType.gunner / aStats.count);
      if (aStats.byType.sniper > 0 && dStats.byType.gunner > 0) aBonus += 0.14 * (aStats.byType.sniper / aStats.count);
      if (aStats.byType.cowboy > 0 && dStats.byType.sniper > 0) aBonus += 0.14 * (aStats.byType.cowboy / aStats.count);
      if (aStats.byType.wagon > 0 && wallLevel > 0) aBonus += 0.25 * (aStats.byType.wagon / aStats.count);

      if (dStats.byType.gunner > 0 && aStats.byType.cowboy > 0) dBonus += 0.14 * (dStats.byType.gunner / dStats.count);
      if (dStats.byType.sniper > 0 && aStats.byType.gunner > 0) dBonus += 0.14 * (dStats.byType.sniper / dStats.count);
      if (dStats.byType.cowboy > 0 && aStats.byType.sniper > 0) dBonus += 0.14 * (dStats.byType.cowboy / dStats.count);
    }

    const aScore = (aStats.atk * 1.15 + aStats.def * 0.75 + aStats.hp * 0.6) * aBonus;
    const dScore = (dStats.atk * 1.1 + dStats.def * 0.85 + dStats.hp * 0.6) * dBonus;

    const victory = aScore >= dScore;
    const ratio = victory
      ? Math.min(0.45, Math.max(0.04, (dScore / Math.max(1, aScore)) * 0.35))
      : Math.min(0.60, Math.max(0.25, 0.35 + (1 - aScore / Math.max(1, dScore)) * 0.25));

    const lost = {};
    const surviving = {};
    let totalLost = 0;

    for (const [tid, qty] of Object.entries(attackerTroops)) {
      if (!qty || qty <= 0) continue;
      const l = Math.min(qty, Math.floor(qty * ratio));
      lost[tid] = l;
      surviving[tid] = qty - l;
      totalLost += l;
    }

    return {
      victory,
      attackerPower: aStats.power,
      defenderPower: dStats.power,
      aScore: Math.round(aScore),
      dScore: Math.round(dScore),
      lost,
      surviving,
      totalLost,
      carryCapacity: calcArmyStats(surviving, state, 0).load
    };
  }

  function calcTotalPower(state) {
    let power = 0;
    for (const [bid, lv] of Object.entries(state.buildings || {})) {
      if (BUILDINGS[bid] && lv > 0) power += BUILDINGS[bid].powerPerLevel * lv;
    }
    for (const [rid, lv] of Object.entries(state.research || {})) {
      if (RESEARCH[rid] && lv > 0) power += RESEARCH[rid].powerPerLevel * lv;
    }
    for (const [tid, qty] of Object.entries(state.troops || {})) {
      if (TROOPS[tid] && qty > 0) power += TROOPS[tid].power * qty;
    }
    // Include troops currently out on marches
    for (const m of (state.marches || [])) {
      for (const [tid, qty] of Object.entries(m.troops || {})) {
        if (TROOPS[tid] && qty > 0) power += TROOPS[tid].power * qty;
      }
    }
    return Math.round(power);
  }

  return {
    RESOURCES,
    BUILDINGS,
    BUILDING_ORDER,
    TROOPS,
    TROOP_ORDER,
    RESEARCH,
    RESEARCH_ORDER,
    GANG_PERKS,
    NPC_RECRUITS,
    AI_GANGS,
    AI_RIVALS,
    generateWorldMap,
    getBanditGarrison,
    getBanditLoot,
    getBuildingCost,
    getBuildingTimeSec,
    getResearchCost,
    getResearchTimeSec,
    getProductionPerHour,
    getMaxMarches,
    getMaxTrainBatch,
    getTrainTimeSec,
    calcArmyStats,
    resolveBattle,
    calcTotalPower
  };
})();
