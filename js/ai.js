import { hexDistance } from './hex.js';
import { computeAreas, getLegalPlacements } from './engine.js';

/**
 * Chooses a placement hex for the AI during the prep phase (unrestricted placement).
 * difficulty: 'random' | 'tactical'
 */
export function chooseAIMove(state, difficulty = 'tactical', rng = Math.random) {
  const legal = getLegalPlacements(state);
  if (legal.length === 0) return null;
  if (legal.length === 1 || difficulty === 'random') {
    return legal[Math.floor(rng() * legal.length)];
  }

  const me = state.currentPlayer;
  const opp = 3 - me;
  const { cellToAreaId, areas } = computeAreas(state);

  const myMarkers = [];
  for (const [key, owner] of state.cells.entries()) {
    if (owner === me) myMarkers.push(state.coordMap.get(key));
  }

  const center = { q: 0, r: 0 };
  let bestKey = legal[0];
  let bestScore = -Infinity;

  for (let i = 0; i < legal.length; i++) {
    const key = legal[i];
    const coord = state.coordMap.get(key);
    const neighbors = state.neighborMap.get(key);
    let score = 0;

    // 1. Evaluate immediate friendly area merging and adjacent enemy area size
    const adjFriendlyIds = new Set();
    const adjOppIds = new Set();
    let mergedSize = 1;
    let maxAdjOppSize = 0;

    for (let n = 0; n < neighbors.length; n++) {
      const nKey = neighbors[n];
      const nOwner = state.cells.get(nKey);
      if (nOwner === me) {
        const areaId = cellToAreaId.get(nKey);
        if (!adjFriendlyIds.has(areaId)) {
          adjFriendlyIds.add(areaId);
          mergedSize += areas[areaId].size;
        }
      } else if (nOwner === opp) {
        const areaId = cellToAreaId.get(nKey);
        if (!adjOppIds.has(areaId)) {
          adjOppIds.add(areaId);
          const oppSize = areas[areaId].size;
          if (oppSize > maxAdjOppSize) maxAdjOppSize = oppSize;
        }
      }
    }

    // Strongly reward clustering directly adjacent to build a dominant territory
    if (adjFriendlyIds.size > 0) {
      score += mergedSize * 5.2;
      if (adjFriendlyIds.size >= 2) {
        score += 4.5 * (adjFriendlyIds.size - 1); // bonus for bridging separate areas
      }
    }

    // 2. Evaluate enemy adjacency clash geometry
    if (maxAdjOppSize > 0) {
      if (mergedSize > maxAdjOppSize) {
        // Bordering a smaller enemy area generates immediate clash points
        score += 6.5 + (mergedSize - maxAdjOppSize) * 2.2;
      } else if (mergedSize === maxAdjOppSize) {
        // Mild upside when contesting evenly (ties go to attacker)
        score += 1.4;
      } else {
        // Avoid feeding a smaller territory directly into a bigger opponent cluster
        score -= 5.0 + (maxAdjOppSize - mergedSize) * 2.5;
      }
    }

    // 3. Friendly distance-2 proximity (keeps future merges easy when not yet touching)
    for (let m = 0; m < myMarkers.length; m++) {
      const d = hexDistance(coord, myMarkers[m]);
      if (d === 2) score += 1.25;
      else if (d === 3) score += 0.35;
    }

    // 4. Open growth room within distance 1 and distance 2
    const seenDist2 = new Set([key]);
    let openD1 = 0;
    let openD2 = 0;
    for (let n = 0; n < neighbors.length; n++) {
      const nKey = neighbors[n];
      seenDist2.add(nKey);
      if (state.cells.get(nKey) === null) openD1 += 1;
      const n2s = state.neighborMap.get(nKey);
      for (let m = 0; m < n2s.length; m++) {
        const n2Key = n2s[m];
        if (!seenDist2.has(n2Key)) {
          seenDist2.add(n2Key);
          if (state.cells.get(n2Key) === null) openD2 += 1;
        }
      }
    }
    score += openD1 * 0.65 + openD2 * 0.25;

    // 5. Centrality and degree
    score += neighbors.length * 1.1;
    score += (state.radius - hexDistance(coord, center)) * 0.7;

    // Small organic jitter so games vary naturally
    score += rng() * 0.35;

    if (score > bestScore) {
      bestScore = score;
      bestKey = key;
    }
  }

  return bestKey;
}
