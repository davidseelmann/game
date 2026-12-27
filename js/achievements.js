export const ACHIEVEMENTS_STORAGE_KEY = 'hexclash.achievements.v1';

/**
 * Helper to create a crisp achievement definition.
 */
function ach(id, title, desc, rarity, category, icon, check) {
  return Object.freeze({ id, title, desc, rarity, category, icon, check });
}

function getUnlockCount(store) {
  if (!store || !store.unlocked) return 0;
  return Object.keys(store.unlocked).length;
}

function is3PModeId(mode) {
  return typeof mode === 'string' && (mode === 'ai-3p' || mode.startsWith('ai-3p-'));
}

function sumModes(map, pred) {
  if (!map || typeof map !== 'object') return 0;
  let total = 0;
  for (const [k, v] of Object.entries(map)) {
    if (pred(k)) total += v || 0;
  }
  return total;
}

/**
 * 116 creative, genuinely unlockable achievements spanning Common, Rare, and Epic tiers.
 */
export const ACHIEVEMENTS = Object.freeze([
  // ── 1. First Steps & UI Discovery (12) ─────────────────────────────────
  ach('first_stone', 'First Brick', 'Place your very first hex marker.', 'common', 'Starter', '🪨',
    (s) => s.totalStonesPlaced >= 1),
  ach('first_match', 'Into the Arena', 'Finish your first HexClash battle.', 'common', 'Starter', '⚔️',
    (s) => s.matchesPlayed >= 1),
  ach('first_win', 'Taste of Victory', 'Win your very first match.', 'common', 'Starter', '🏆',
    (s) => s.wins >= 1),
  ach('scholar', 'Field Manual', 'Open the How to Play guide.', 'common', 'Discovery', '📖',
    (s) => s.rulesOpened >= 1),
  ach('instant_replay', 'Instant Replay', 'Watch a match replay from start to finish.', 'common', 'Discovery', '🎬',
    (s) => s.replaysWatched >= 1),
  ach('speed_demon', 'Ludicrous Speed', 'Crank auto-fight playback up to Fast.', 'common', 'Discovery', '⏩',
    (s) => s.usedSpeed8x),
  ach('tactical_pause', 'Hold the Line', 'Pause an auto-fight mid-clash.', 'common', 'Discovery', '⏸️',
    (s) => s.usedPause),
  ach('impatient_general', 'Fast Forward', 'Skip straight to a match verdict.', 'common', 'Discovery', '⚡',
    (s) => s.usedSkip),
  ach('couch_commander', 'Couch Commander', 'Finish a 2P Local showdown.', 'common', 'Modes', '🎮',
    (s) => (s.modesPlayed['local-2p'] || 0) >= 1),
  ach('three_is_a_crowd', 'Three’s a Crowd', 'Finish a 3-Player battle.', 'common', 'Modes', '🔺',
    (s) => sumModes(s.modesPlayed, is3PModeId) >= 1),
  ach('world_tour', 'Cartographer', 'Play on all 3 board sizes (37, 61, 91).', 'rare', 'Discovery', '🗺️',
    (s) => ['small', 'standard', 'large'].every((p) => (s.sizesPlayed[p] || 0) >= 1)),
  ach('opponent_sampler', 'Arena Tour', 'Play Easy, Medium, Hard, and 3P modes.', 'rare', 'Modes', '🎪',
    (s) =>
      ((s.modesPlayed['ai-easy'] || 0) + (s.modesPlayed['ai-random'] || 0) >= 1) &&
      ((s.modesPlayed['ai-medium'] || 0) + (s.modesPlayed['ai-fast'] || 0) >= 1) &&
      ((s.modesPlayed['ai-hard'] || 0) + (s.modesPlayed['ai-trained'] || 0) >= 1) &&
      sumModes(s.modesPlayed, is3PModeId) >= 1),

  // ── 2. Match & Win Milestones (12) ─────────────────────────────────────
  ach('matches_3', 'Warming Up', 'Complete 3 matches.', 'common', 'Milestones', '🔥',
    (s) => s.matchesPlayed >= 3),
  ach('matches_5', 'Hex Regular', 'Complete 5 matches.', 'common', 'Milestones', '🛡️',
    (s) => s.matchesPlayed >= 5),
  ach('matches_10', 'Arena Veteran', 'Complete 10 matches.', 'common', 'Milestones', '🎖️',
    (s) => s.matchesPlayed >= 10),
  ach('matches_25', 'Battle Hardened', 'Complete 25 matches.', 'rare', 'Milestones', '🏅',
    (s) => s.matchesPlayed >= 25),
  ach('matches_50', 'Iron General', 'Complete 50 matches.', 'rare', 'Milestones', '⚙️',
    (s) => s.matchesPlayed >= 50),
  ach('matches_100', 'Century Fighter', 'Complete 100 matches.', 'epic', 'Milestones', '💯',
    (s) => s.matchesPlayed >= 100),
  ach('wins_3', 'Hat Trick', 'Win 3 matches total.', 'common', 'Milestones', '🎩',
    (s) => s.wins >= 3),
  ach('wins_5', 'High Five', 'Win 5 matches total.', 'common', 'Milestones', '✋',
    (s) => s.wins >= 5),
  ach('wins_10', 'Ten-Hut!', 'Win 10 matches total.', 'rare', 'Milestones', '⭐',
    (s) => s.wins >= 10),
  ach('wins_25', 'Warlord', 'Win 25 matches total.', 'rare', 'Milestones', '👑',
    (s) => s.wins >= 25),
  ach('wins_50', 'Grand Sovereign', 'Win 50 matches total.', 'epic', 'Milestones', '💎',
    (s) => s.wins >= 50),
  ach('wins_100', 'Immortal Champion', 'Win 100 matches total.', 'epic', 'Milestones', '🏛️',
    (s) => s.wins >= 100),

  // ── 3. Win Streaks & Comebacks (8) ─────────────────────────────────────
  ach('streak_2', 'Double Trouble', 'Win 2 matches in a row.', 'common', 'Streaks', '✌️',
    (s) => s.bestWinStreak >= 2),
  ach('streak_3', 'On a Roll', 'Win 3 matches in a row.', 'common', 'Streaks', '🎲',
    (s) => s.bestWinStreak >= 3),
  ach('streak_5', 'Hot Hand', 'Win 5 matches in a row.', 'rare', 'Streaks', '🔥',
    (s) => s.bestWinStreak >= 5),
  ach('streak_7', 'Lucky Seven', 'Win 7 matches in a row.', 'rare', 'Streaks', '🍀',
    (s) => s.bestWinStreak >= 7),
  ach('streak_10', 'Unstoppable', 'Win 10 matches in a row.', 'epic', 'Streaks', '☄️',
    (s) => s.bestWinStreak >= 10),
  ach('streak_15', 'Dynasty', 'Win 15 matches in a row.', 'epic', 'Streaks', '🐉',
    (s) => s.bestWinStreak >= 15),
  ach('bounce_back', 'Bounce Back', 'Win immediately after taking a loss.', 'common', 'Streaks', '🪃',
    (s) => s.bounceBacks >= 1),
  ach('never_give_up', 'Phoenix Rise', 'Win after losing 3+ matches in a row.', 'rare', 'Streaks', '🦅',
    (s) => s.phoenixWins >= 1),

  // ── 4. Territory Empires & Map Craft (14) ──────────────────────────────
  ach('tiles_20', 'Land Baron', 'Finish a match owning 20+ hexes.', 'common', 'Empire', '🏡',
    (s, c) => c?.type === 'match' && c.myTiles >= 20),
  ach('tiles_35', 'Regional Power', 'Finish a match owning 35+ hexes.', 'common', 'Empire', '🏰',
    (s, c) => c?.type === 'match' && c.myTiles >= 35),
  ach('tiles_50', 'Continental Force', 'Finish a match owning 50+ hexes.', 'rare', 'Empire', '🌆',
    (s, c) => c?.type === 'match' && c.myTiles >= 50),
  ach('tiles_65', 'Sprawling Realm', 'Finish a match owning 65+ hexes.', 'epic', 'Empire', '🌍',
    (s, c) => c?.type === 'match' && c.myTiles >= 65),
  ach('tiles_75', 'Total Occupation', 'Finish a match owning 75+ hexes.', 'epic', 'Empire', '🪐',
    (s, c) => c?.type === 'match' && c.myTiles >= 75),
  ach('majority_owner', 'Majority Holder', 'Control over 50% of all hexes on the board.', 'common', 'Empire', '📊',
    (s, c) => c?.type === 'match' && c.myTileShare > 0.5),
  ach('two_thirds', 'Supermajority', 'Control at least 66% of the board.', 'rare', 'Empire', '🧭',
    (s, c) => c?.type === 'match' && c.myTileShare >= 2 / 3),
  ach('three_quarters', 'Paint It Coral', 'Control at least 75% of the entire board.', 'epic', 'Empire', '🎨',
    (s, c) => c?.type === 'match' && c.myTileShare >= 0.75),
  ach('single_empire', 'One Kingdom', 'End with 1 single connected area of 15+ tiles.', 'common', 'Empire', '🧩',
    (s, c) => c?.type === 'match' && c.myAreas === 1 && c.myTiles >= 15),
  ach('mega_blob_25', 'Giant Amoeba', 'Grow one connected area to 25+ hexes.', 'common', 'Empire', '🫧',
    (s, c) => c?.type === 'match' && c.myLargestArea >= 25),
  ach('mega_blob_40', 'Colossus', 'Grow one connected area to 40+ hexes.', 'rare', 'Empire', '🗿',
    (s, c) => c?.type === 'match' && c.myLargestArea >= 40),
  ach('mega_blob_60', 'Leviathan', 'Grow one connected area to 60+ hexes.', 'epic', 'Empire', '🐋',
    (s, c) => c?.type === 'match' && c.myLargestArea >= 60),
  ach('archipelago', 'Archipelago', 'Finish a match with 3+ separate islands.', 'rare', 'Empire', '🏝️',
    (s, c) => c?.type === 'match' && c.myAreas >= 3),
  ach('underdog_win', 'Smaller But Fiercer', 'Win a match while owning fewer tiles than an opponent.', 'epic', 'Empire', '🥊',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.myTiles < c.maxOppTiles),

  // ── 5. Prep Tactics & Merging (12) ─────────────────────────────────────
  ach('bullseye', 'Dead Center', 'Place a marker right on the center hex (0,0).', 'common', 'Tactics', '🎯',
    (s) => s.centerPlacements >= 1),
  ach('corner_dweller', 'Rim Runner', 'Place a marker on the outer border rim.', 'common', 'Tactics', '🧭',
    (s) => s.rimPlacements >= 1),
  ach('twin_peaks', 'Twin Peaks', 'Link 2 adjacent markers during Prep.', 'common', 'Tactics', '⛰️',
    (s, c) => c?.type === 'prep' && c.maxClusterSize >= 2),
  ach('triad_fortress', 'Triad Fortress', 'Build a 3+ marker cluster during Prep.', 'rare', 'Tactics', '🧱',
    (s, c) => c?.type === 'prep' && c.maxClusterSize >= 3),
  ach('megacluster', 'All Eggs, One Basket', 'Link EVERY Prep marker into one giant cluster.', 'epic', 'Tactics', '🥚',
    (s, c) => c?.type === 'prep' && c.clusterCount === 1 && c.totalPlaced >= 3),
  ach('lone_wolves', 'Lone Wolves', 'Keep all Prep markers completely disconnected.', 'common', 'Tactics', '🐺',
    (s, c) => c?.type === 'prep' && c.maxClusterSize === 1 && c.totalPlaced >= 3),
  ach('bold_neighbor', 'Hello Neighbor', 'Place a marker right beside an opponent stone.', 'common', 'Tactics', '👋',
    (s) => s.adjacentOppPlacements >= 1),
  ach('ring_leader', 'Close Quarters', 'End Prep with 2+ markers touching opponents.', 'rare', 'Tactics', '🫂',
    (s, c) => c?.type === 'prep' && c.oppAdjacentCount >= 2),
  ach('edge_lord', 'Edge Lord', 'Place every single Prep marker on the outer rim.', 'rare', 'Tactics', '📐',
    (s, c) => c?.type === 'prep' && c.allOnRim && c.totalPlaced >= 3),
  ach('inner_sanctum', 'Inner Sanctum', 'Keep every Prep marker within 2 hexes of center.', 'rare', 'Tactics', '⭕',
    (s, c) => c?.type === 'prep' && c.allInner && c.totalPlaced >= 3),
  ach('first_merge', 'Fusion Dance', 'Merge two friendly areas during Auto-Fight.', 'common', 'Tactics', '🔗',
    (s) => s.totalMerges >= 1),
  ach('merge_party', 'Grand Union', 'Trigger 4+ territory merges in a single match.', 'rare', 'Tactics', '🎆',
    (s, c) => c?.type === 'match' && c.merges >= 4),

  // ── 6. Combat, Precision & Drama (14) ──────────────────────────────────
  ach('score_25', 'Bronze Brawler', 'Score 25+ points in a single match.', 'common', 'Combat', '🥉',
    (s, c) => c?.type === 'match' && c.myScore >= 25),
  ach('score_50', 'Silver Striker', 'Score 50+ points in a single match.', 'common', 'Combat', '🥈',
    (s, c) => c?.type === 'match' && c.myScore >= 50),
  ach('score_100', 'Centurion', 'Score 100+ points in a single match.', 'rare', 'Combat', '🥇',
    (s, c) => c?.type === 'match' && c.myScore >= 100),
  ach('score_150', 'Clash Titan', 'Score 150+ points in a single match.', 'epic', 'Combat', '💥',
    (s, c) => c?.type === 'match' && c.myScore >= 150),
  ach('score_200', 'Point Volcano', 'Score 200+ points in a single match.', 'epic', 'Combat', '🌋',
    (s, c) => c?.type === 'match' && c.myScore >= 200),
  ach('shutout', 'Flawless Victory', 'Win while holding every opponent to 0 points.', 'epic', 'Combat', '🧊',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.maxOppScore === 0 && c.clashes > 0),
  ach('blowout_30', 'Steamroller', 'Win by 30 or more points.', 'common', 'Combat', '🚜',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.margin >= 30),
  ach('blowout_75', 'Total Wipeout', 'Win by 75 or more points.', 'rare', 'Combat', '🌊',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.margin >= 75),
  ach('blowout_120', 'Absolute Annihilation', 'Win by 120 or more points.', 'epic', 'Combat', '☄️',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.margin >= 120),
  ach('nail_biter', 'Nail Biter', 'Win a match by 3 points or fewer.', 'rare', 'Combat', '😬',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.margin >= 1 && c.margin <= 3),
  ach('razor_edge', 'Photo Finish', 'Win a match by exactly 1 single point.', 'epic', 'Combat', '📸',
    (s, c) => c?.type === 'match' && c.isPlayerWin && c.margin === 1),
  ach('deadlock', 'Stalemate', 'Finish a match in an exact tie for first.', 'rare', 'Combat', '⚖️',
    (s, c) => c?.type === 'match' && c.isDraw),
  ach('tie_breaker', 'Coin Flip King', 'Win a tie clash as the attacker.', 'common', 'Combat', '🪙',
    (s) => s.totalTieWins >= 1),
  ach('tie_lord', 'Tie Breaker Supreme', 'Win 5+ tie clashes in one match.', 'rare', 'Combat', '⚔️',
    (s, c) => c?.type === 'match' && c.myTieWins >= 5),

  // ── 7. Opponents, Board Sizes & 3P Mastery (12) ────────────────────────
  ach('beat_random', 'Warm-Up Lap', 'Defeat the Easy Computer.', 'common', 'Opponents', '🤖',
    (s) => (s.modeWins['ai-easy'] || 0) + (s.modeWins['ai-random'] || 0) >= 1),
  ach('beat_fast', 'Quick Thinker', 'Defeat the Medium Computer.', 'common', 'Opponents', '🏎️',
    (s) => (s.modeWins['ai-medium'] || 0) + (s.modeWins['ai-fast'] || 0) >= 1),
  ach('beat_trained', 'Mind Over Silicon', 'Defeat the Hard Computer.', 'rare', 'Opponents', '🧠',
    (s) => (s.modeWins['ai-hard'] || 0) + (s.modeWins['ai-trained'] || 0) >= 1),
  ach('beat_trained_5', 'Ghost in the Grid', 'Defeat the Hard Computer 5 times.', 'rare', 'Opponents', '👻',
    (s) => (s.modeWins['ai-hard'] || 0) + (s.modeWins['ai-trained'] || 0) >= 5),
  ach('beat_trained_15', 'AI Whisperer', 'Defeat the Hard Computer 15 times.', 'epic', 'Opponents', '🧬',
    (s) => (s.modeWins['ai-hard'] || 0) + (s.modeWins['ai-trained'] || 0) >= 15),
  ach('win_small', 'Pocket Champ', 'Win on the 37 Hex board.', 'common', 'Boards', '🔹',
    (s) => (s.sizeWins.small || 0) >= 1),
  ach('win_standard', 'Classic Champ', 'Win on the 61 Hex board.', 'common', 'Boards', '🔷',
    (s) => (s.sizeWins.standard || 0) >= 1),
  ach('win_large', 'Grand Arena Champ', 'Win on the 91 Hex board.', 'rare', 'Boards', '💠',
    (s) => (s.sizeWins.large || 0) >= 1),
  ach('win_3p', 'Triple Threat', 'Win a 3-Player match vs 2 Computers.', 'rare', '3P Mode', '🥉',
    (s) => sumModes(s.modeWins, is3PModeId) >= 1),
  ach('win_3p_5', 'Triangle Ruler', 'Win 5 3-Player matches.', 'epic', '3P Mode', '🔺',
    (s) => sumModes(s.modeWins, is3PModeId) >= 5),
  ach('win_3p_large', 'Royal Rumble', 'Win a 3-Player match on the 91 Hex board.', 'epic', '3P Mode', '👑',
    (s, c) => c?.type === 'match' && is3PModeId(c.mode) && c.preset === 'large' && c.isPlayerWin),
  ach('win_3p_dominant', 'Two Against One', 'Win 3P with more points than both Computers combined.', 'epic', '3P Mode', '🌟',
    (s, c) => c?.type === 'match' && is3PModeId(c.mode) && c.isPlayerWin && c.myScore > c.sumOppScores),

  // ── 8. Elo Ladder & Surges (10) ────────────────────────────────────────
  ach('elo_first_gain', 'On the Board', 'Earn your first positive Elo rating gain.', 'common', 'Ranked', '📈',
    (s, c) => c?.type === 'match' && c.eloDelta > 0),
  ach('elo_1015', 'Spark Tier', 'Reach 2015 Elo or higher.', 'common', 'Ranked', '✨',
    (s) => s.peakElo >= 2015),
  ach('elo_1035', 'Bronze Crest', 'Reach 2035 Elo or higher.', 'common', 'Ranked', '🥉',
    (s) => s.peakElo >= 2035),
  ach('elo_1060', 'Silver Crest', 'Reach 2060 Elo or higher.', 'rare', 'Ranked', '🥈',
    (s) => s.peakElo >= 2060),
  ach('elo_1100', 'Gold Crest', 'Reach 2100 Elo or higher.', 'rare', 'Ranked', '🥇',
    (s) => s.peakElo >= 2100),
  ach('elo_1150', 'Crystal League', 'Reach 2150 Elo or higher.', 'rare', 'Ranked', '🔮',
    (s) => s.peakElo >= 2150),
  ach('elo_1200', 'Master League', 'Reach 2200 Elo or higher.', 'epic', 'Ranked', '💫',
    (s) => s.peakElo >= 2200),
  ach('elo_1300', 'Hex Legend', 'Reach 2300 Elo or higher.', 'epic', 'Ranked', '🌌',
    (s) => s.peakElo >= 2300),
  ach('elo_surge_15', 'Rocket Boost', 'Gain +15 or more Elo in one match.', 'rare', 'Ranked', '🚀',
    (s, c) => c?.type === 'match' && c.eloDelta >= 15),
  ach('elo_surge_20', 'Supernova Surge', 'Gain +20 or more Elo in one match.', 'epic', 'Ranked', '🌠',
    (s, c) => c?.type === 'match' && c.eloDelta >= 20),

  // ── 9. Career Feats, Quirks & Meta-Collectors (22) ─────────────────────
  ach('career_stones_25', 'Pebble Pusher', 'Place 25 stones across your career.', 'common', 'Career', '⚪',
    (s) => s.totalStonesPlaced >= 25),
  ach('career_stones_100', 'Mason', 'Place 100 stones across your career.', 'common', 'Career', '🧱',
    (s) => s.totalStonesPlaced >= 100),
  ach('career_stones_500', 'Grand Architect', 'Place 500 stones across your career.', 'rare', 'Career', '🏗️',
    (s) => s.totalStonesPlaced >= 500),
  ach('career_points_100', 'Hundred Club', 'Earn 100 career clash points.', 'common', 'Career', '💰',
    (s) => s.totalPoints >= 100),
  ach('career_points_500', 'Treasure Hoard', 'Earn 500 career clash points.', 'common', 'Career', '🪙',
    (s) => s.totalPoints >= 500),
  ach('career_points_2000', 'Royal Vault', 'Earn 2,000 career clash points.', 'rare', 'Career', '🏦',
    (s) => s.totalPoints >= 2000),
  ach('career_points_10000', 'Golden Treasury', 'Earn 10,000 career clash points.', 'epic', 'Career', '👑',
    (s) => s.totalPoints >= 10000),
  ach('career_clashes_100', 'Skirmisher', 'Witness 100 total clashes.', 'common', 'Career', '🗡️',
    (s) => s.totalClashes >= 100),
  ach('career_clashes_1000', 'Thousand Blades', 'Witness 1,000 total clashes.', 'rare', 'Career', '⚔️',
    (s) => s.totalClashes >= 1000),
  ach('career_clashes_5000', 'Eternal War', 'Witness 5,000 total clashes.', 'epic', 'Career', '🔥',
    (s) => s.totalClashes >= 5000),
  ach('career_tiles_500', 'Surveyor', 'Own 500 cumulative end-of-match tiles.', 'common', 'Career', '📏',
    (s) => s.totalTiles >= 500),
  ach('career_tiles_2500', 'Empire Builder', 'Own 2,500 cumulative end-of-match tiles.', 'rare', 'Career', '🏙️',
    (s) => s.totalTiles >= 2500),
  ach('career_merges_25', 'Unifier', 'Trigger 25 career territory merges.', 'rare', 'Career', '🤝',
    (s) => s.totalMerges >= 25),
  ach('marathon_match', 'Marathon', 'Finish a match lasting 120+ rounds.', 'rare', 'Quirks', '🐢',
    (s, c) => c?.type === 'match' && c.rounds >= 120),
  ach('blitz_match', 'Blitzkrieg', 'Finish a match in 35 rounds or fewer.', 'common', 'Quirks', '🐇',
    (s, c) => c?.type === 'match' && c.rounds > 0 && c.rounds <= 35),
  ach('clash_storm', 'Clash Storm', 'See 150+ clashes in a single match.', 'rare', 'Quirks', '🌪️',
    (s, c) => c?.type === 'match' && c.clashes >= 150),
  ach('peaceful_board', 'Quiet Diplomacy', 'Finish a match with 15 or fewer clashes.', 'rare', 'Quirks', '🕊️',
    (s, c) => c?.type === 'match' && c.clashes <= 15),
  ach('replay_buff', 'Film Critic', 'Watch 5 match replays.', 'rare', 'Discovery', '🍿',
    (s) => s.replaysWatched >= 5),
  ach('collector_10', 'Trophy Novice', 'Unlock 10 achievements.', 'common', 'Collector', '🎗️',
    (s, c, store) => getUnlockCount(store) >= 10),
  ach('collector_25', 'Badge Hunter', 'Unlock 25 achievements.', 'rare', 'Collector', '🎖️',
    (s, c, store) => getUnlockCount(store) >= 25),
  ach('collector_50', 'Cabinet Master', 'Unlock 50 achievements.', 'epic', 'Collector', '🏆',
    (s, c, store) => getUnlockCount(store) >= 50),
  ach('collector_75', 'Living Legend', 'Unlock 75 achievements.', 'epic', 'Collector', '🌈',
    (s, c, store) => getUnlockCount(store) >= 75),
]);

export function createDefaultStats() {
  return {
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    currentLossStreak: 0,
    bounceBacks: 0,
    phoenixWins: 0,
    totalStonesPlaced: 0,
    totalPoints: 0,
    totalClashes: 0,
    totalTiles: 0,
    totalMerges: 0,
    totalTieWins: 0,
    centerPlacements: 0,
    rimPlacements: 0,
    adjacentOppPlacements: 0,
    rulesOpened: 0,
    replaysWatched: 0,
    usedSpeed8x: false,
    usedPause: false,
    usedSkip: false,
    peakElo: 2000,
    modesPlayed: {},
    modeWins: {},
    sizesPlayed: {},
    sizeWins: {},
  };
}

export function createDefaultStore() {
  return {
    unlocked: {},
    unseenCount: 0,
    stats: createDefaultStats(),
  };
}

export function loadAchievementStore(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return createDefaultStore();
    const raw = storage.getItem(ACHIEVEMENTS_STORAGE_KEY);
    if (!raw) return createDefaultStore();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createDefaultStore();
    const base = createDefaultStore();
    const stats = parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {};
    return {
      unlocked: parsed.unlocked && typeof parsed.unlocked === 'object' ? { ...parsed.unlocked } : {},
      unseenCount: Number.isFinite(parsed.unseenCount) && parsed.unseenCount > 0 ? Math.floor(parsed.unseenCount) : 0,
      stats: {
        ...base.stats,
        ...stats,
        modesPlayed: stats.modesPlayed && typeof stats.modesPlayed === 'object' ? { ...stats.modesPlayed } : {},
        modeWins: stats.modeWins && typeof stats.modeWins === 'object' ? { ...stats.modeWins } : {},
        sizesPlayed: stats.sizesPlayed && typeof stats.sizesPlayed === 'object' ? { ...stats.sizesPlayed } : {},
        sizeWins: stats.sizeWins && typeof stats.sizeWins === 'object' ? { ...stats.sizeWins } : {},
      },
    };
  } catch {
    return createDefaultStore();
  }
}

export function saveAchievementStore(store, storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function evaluateAchievements(store, ctx = null, now = Date.now()) {
  const newlyUnlocked = [];
  // Two passes allow cascading meta-achievements (collector_10/25/50/75) to unlock immediately
  for (let pass = 0; pass < 2; pass++) {
    let unlockedInPass = 0;
    for (const item of ACHIEVEMENTS) {
      if (store.unlocked[item.id]) continue;
      let earned = false;
      try {
        earned = Boolean(item.check(store.stats, ctx, store));
      } catch {
        earned = false;
      }
      if (earned) {
        store.unlocked[item.id] = now;
        store.unseenCount = (store.unseenCount || 0) + 1;
        newlyUnlocked.push(item);
        unlockedInPass++;
      }
    }
    if (unlockedInPass === 0) break;
  }
  return newlyUnlocked;
}

export function recordAchievementEvent(store, eventName, payload = {}) {
  const s = store.stats;
  let ctx = null;

  switch (eventName) {
    case 'place_marker':
      s.totalStonesPlaced += 1;
      if (payload.isCenter) s.centerPlacements += 1;
      if (payload.isRim) s.rimPlacements += 1;
      if (payload.adjacentToOpp) s.adjacentOppPlacements += 1;
      break;

    case 'prep_complete':
      ctx = { type: 'prep', ...payload };
      break;

    case 'open_rules':
      s.rulesOpened += 1;
      break;

    case 'watch_replay':
      s.replaysWatched += 1;
      break;

    case 'use_speed_fast':
    case 'use_speed_8x':
      s.usedSpeed8x = true;
      break;

    case 'use_pause':
      s.usedPause = true;
      break;

    case 'use_skip':
      s.usedSkip = true;
      break;

    case 'match_complete': {
      const {
        mode,
        preset,
        isPlayerWin,
        isLoss,
        isDraw,
        myScore = 0,
        maxOppScore = 0,
        sumOppScores = 0,
        myTiles = 0,
        maxOppTiles = 0,
        totalCells = 61,
        myAreas = 0,
        myLargestArea = 0,
        clashes = 0,
        rounds = 0,
        merges = 0,
        myTieWins = 0,
        eloDelta = 0,
        newElo = 2000,
      } = payload;

      s.matchesPlayed += 1;
      s.totalPoints += myScore;
      s.totalClashes += clashes;
      s.totalTiles += myTiles;
      s.totalMerges += merges;
      s.totalTieWins += myTieWins;
      if (newElo > s.peakElo) s.peakElo = newElo;

      if (mode) s.modesPlayed[mode] = (s.modesPlayed[mode] || 0) + 1;
      if (preset) s.sizesPlayed[preset] = (s.sizesPlayed[preset] || 0) + 1;

      if (isPlayerWin) {
        if (s.currentLossStreak >= 1) s.bounceBacks += 1;
        if (s.currentLossStreak >= 3) s.phoenixWins += 1;
        s.wins += 1;
        s.currentWinStreak += 1;
        s.currentLossStreak = 0;
        if (s.currentWinStreak > s.bestWinStreak) s.bestWinStreak = s.currentWinStreak;
        if (mode) s.modeWins[mode] = (s.modeWins[mode] || 0) + 1;
        if (preset) s.sizeWins[preset] = (s.sizeWins[preset] || 0) + 1;
      } else if (isLoss) {
        s.losses += 1;
        s.currentLossStreak += 1;
        s.currentWinStreak = 0;
      } else {
        s.draws += 1;
        s.currentWinStreak = 0;
        s.currentLossStreak = 0;
      }

      ctx = {
        type: 'match',
        mode,
        preset,
        isPlayerWin,
        isLoss,
        isDraw,
        myScore,
        maxOppScore,
        sumOppScores,
        margin: myScore - maxOppScore,
        myTiles,
        maxOppTiles,
        myTileShare: totalCells > 0 ? myTiles / totalCells : 0,
        myAreas,
        myLargestArea,
        clashes,
        rounds,
        merges,
        myTieWins,
        eloDelta,
        newElo,
      };
      break;
    }

    default:
      break;
  }

  return evaluateAchievements(store, ctx);
}

export function markAchievementsSeen(store) {
  store.unseenCount = 0;
}

export function getAchievementSummary(store) {
  const counts = {
    total: ACHIEVEMENTS.length,
    unlocked: 0,
    common: { total: 0, unlocked: 0 },
    rare: { total: 0, unlocked: 0 },
    epic: { total: 0, unlocked: 0 },
  };
  for (const item of ACHIEVEMENTS) {
    counts[item.rarity].total += 1;
    if (store.unlocked[item.id]) {
      counts.unlocked += 1;
      counts[item.rarity].unlocked += 1;
    }
  }
  return counts;
}
