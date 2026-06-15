#!/usr/bin/env node
// Monte Carlo simulation for the 2026 FIFA World Cup.
// Simulates the group stage, third-place qualification, and the knockout tree.
// Supports running directly from CLI and importing as a module.
import { readFileSync, writeFileSync } from "node:fs";
import { sampleMatch, expectedScore } from "./elo.mjs";

const D = (f) => new URL(`./data/${f}`, import.meta.url);

export const GROUPS = {
  A: ["mexico", "south-africa", "czech-republic", "south-korea"],
  B: ["bosnia-and-herzegovina", "canada", "qatar", "switzerland"],
  C: ["brazil", "haiti", "morocco", "scotland"],
  D: ["australia", "paraguay", "turkey", "usa"],
  E: ["curacao", "ecuador", "germany", "ivory-coast"],
  F: ["japan", "netherlands", "sweden", "tunisia"],
  G: ["belgium", "egypt", "iran", "new-zealand"],
  H: ["spain", "cape-verde", "saudi-arabia", "uruguay"],
  I: ["france", "senegal", "iraq", "norway"],
  J: ["argentina", "algeria", "austria", "jordan"],
  K: ["portugal", "dr-congo", "uzbekistan", "colombia"],
  L: ["england", "croatia", "ghana", "panama"]
};

const HOST = new Set(["mexico", "usa", "canada"]);
const HOME_ADV = 75;

const WINNER_CONSTRAINTS = {
  E: ["A", "B", "C", "D", "F"],
  I: ["C", "D", "F", "G", "H"],
  A: ["C", "E", "F", "H", "I"],
  L: ["E", "H", "I", "J", "K"],
  G: ["A", "E", "H", "I", "J"],
  D: ["B", "E", "F", "I", "J"],
  B: ["E", "F", "G", "I", "J"],
  K: ["D", "E", "I", "J", "L"]
};

// Home advantage calculation
function getHomeBonus(teamA, teamB) {
  let hb = 0;
  if (HOST.has(teamA)) hb += HOME_ADV;
  if (HOST.has(teamB)) hb -= HOME_ADV;
  return hb;
}

// Bipartite matching for 3rd place teams using backtracking
function matchThirdPlaces(thirdGroups) {
  const winners = ["E", "I", "A", "L", "G", "D", "B", "K"];
  const assignment = {};
  const used = new Set();

  function backtrack(index) {
    if (index === winners.length) return true;
    const w = winners[index];
    const allowed = WINNER_CONSTRAINTS[w];
    for (const g of thirdGroups) {
      if (!used.has(g) && g !== w && allowed.includes(g)) {
        assignment[w] = g;
        used.add(g);
        if (backtrack(index + 1)) return true;
        used.delete(g);
        delete assignment[w];
      }
    }
    return false;
  }

  if (backtrack(0)) return assignment;

  // Fallback greedy matching
  const fallback = {};
  const remaining = [...thirdGroups];
  for (const w of winners) {
    const idx = remaining.findIndex(g => g !== w && WINNER_CONSTRAINTS[w].includes(g));
    if (idx !== -1) {
      fallback[w] = remaining.splice(idx, 1)[0];
    } else {
      fallback[w] = remaining.pop();
    }
  }
  return fallback;
}

// Get display name for teams
export function getTeamName(slug) {
  return slug.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export function runSimulation(iterations = 10000) {
  // Load calibrated ratings
  const { ratings } = JSON.parse(readFileSync(D("elo-calibrated.json"), "utf8"));
  
  // Load finished tournament matches
  let finishedMatches = [];
  try {
    const finishedData = JSON.parse(readFileSync(D("wc2026-results.json"), "utf8"));
    finishedMatches = finishedData.matches || [];
  } catch (e) {
    // If file doesn't exist or is invalid, treat as empty
  }

  // Map finished matches for quick lookup
  const finishedLookup = {};
  for (const m of finishedMatches) {
    if (m.status === "FT" || m.status === "AET" || m.status === "PEN") {
      const key = [m.t1, m.t2].sort().join(":");
      finishedLookup[key] = m;
    }
  }

  // Initialize statistics for all 48 teams
  const stats = {};
  for (const group of Object.values(GROUPS)) {
    for (const team of group) {
      stats[team] = {
        r32: 0,
        r16: 0,
        qf: 0,
        sf: 0,
        final: 0,
        champion: 0
      };
    }
  }

  // Run Monte Carlo trials
  for (let t = 0; t < iterations; t++) {
    const rng = Math.random;
    const groupStandings = {};

    // 1. Simulate Group Stage
    for (const [groupName, teams] of Object.entries(GROUPS)) {
      const points = {};
      const gd = {};
      const gf = {};
      
      for (const team of teams) {
        points[team] = 0;
        gd[team] = 0;
        gf[team] = 0;
      }

      // 6 matches per group
      const matchups = [
        [teams[0], teams[1]],
        [teams[2], teams[3]],
        [teams[0], teams[2]],
        [teams[1], teams[3]],
        [teams[0], teams[3]],
        [teams[1], teams[2]]
      ];

      for (const [t1, t2] of matchups) {
        const lookupKey = [t1, t2].sort().join(":");
        const finished = finishedLookup[lookupKey];
        
        let goals1, goals2;
        if (finished) {
          // Use real results
          if (finished.t1 === t1) {
            goals1 = finished.g1;
            goals2 = finished.g2;
          } else {
            goals1 = finished.g2;
            goals2 = finished.g1;
          }
        } else {
          // Simulate using Dixon-Coles Poisson
          const ra = ratings[t1] || 1500;
          const rb = ratings[t2] || 1500;
          const hb = getHomeBonus(t1, t2);
          const score = sampleMatch(ra, rb, hb, true, rng);
          goals1 = score.goalsA;
          goals2 = score.goalsB;
        }

        gf[t1] += goals1;
        gf[t2] += goals2;
        gd[t1] += (goals1 - goals2);
        gd[t2] += (goals2 - goals1);

        if (goals1 > goals2) {
          points[t1] += 3;
        } else if (goals1 < goals2) {
          points[t2] += 3;
        } else {
          points[t1] += 1;
          points[t2] += 1;
        }
      }

      // Rank group
      const ranked = [...teams].sort((x, y) => {
        if (points[x] !== points[y]) return points[y] - points[x];
        if (gd[x] !== gd[y]) return gd[y] - gd[x];
        if (gf[x] !== gf[y]) return gf[y] - gf[x];
        const eloX = ratings[x] || 1500;
        const eloY = ratings[y] || 1500;
        return eloY - eloX; // Elo rating tie-breaker
      });

      groupStandings[groupName] = ranked.map(team => ({
        team,
        pts: points[team],
        gd: gd[team],
        gf: gf[team],
        elo: ratings[team] || 1500
      }));
    }

    // 2. Identify qualifiers (top 2 from each group + 8 best 3rd placed teams)
    const top2 = [];
    const thirdPlaces = [];

    for (const [groupName, standings] of Object.entries(groupStandings)) {
      top2.push({ group: groupName, rank: 1, team: standings[0].team });
      top2.push({ group: groupName, rank: 2, team: standings[1].team });
      thirdPlaces.push({ group: groupName, stats: standings[2] });
    }

    // Sort third-place teams
    thirdPlaces.sort((x, y) => {
      if (x.stats.pts !== y.stats.pts) return y.stats.pts - x.stats.pts;
      if (x.stats.gd !== y.stats.gd) return y.stats.gd - x.stats.gd;
      if (x.stats.gf !== y.stats.gf) return y.stats.gf - x.stats.gf;
      return y.stats.elo - x.stats.elo;
    });

    const bestThird = thirdPlaces.slice(0, 8);
    const bestThirdGroups = bestThird.map(x => x.group);
    
    // Assign 3rd place teams to group winners in R32 using constraints
    const thirdAssign = matchThirdPlaces(bestThirdGroups);

    // Build the Round of 32
    // Map winners, runners-up, and 3rd places
    const W = {}, RU = {}, T3 = {};
    for (const q of top2) {
      if (q.rank === 1) W[q.group] = q.team;
      else RU[q.group] = q.team;
    }
    for (const t3 of bestThird) {
      T3[t3.group] = t3.stats.team;
    }

    // Round of 32 Pairings
    const r32Matches = [
      [RU["A"], RU["B"]], // Match 1
      [W["C"], RU["F"]],  // Match 2
      [W["E"], T3[thirdAssign["E"]]], // Match 3
      [W["F"], RU["C"]],  // Match 4
      [RU["E"], RU["I"]], // Match 5
      [W["I"], T3[thirdAssign["I"]]], // Match 6
      [W["A"], T3[thirdAssign["A"]]], // Match 7
      [W["L"], T3[thirdAssign["L"]]], // Match 8
      [W["G"], T3[thirdAssign["G"]]], // Match 9
      [W["D"], T3[thirdAssign["D"]]], // Match 10
      [W["H"], RU["J"]],  // Match 11
      [RU["K"], RU["L"]], // Match 12
      [W["B"], T3[thirdAssign["B"]]], // Match 13
      [RU["D"], RU["G"]], // Match 14
      [W["J"], RU["H"]],  // Match 15
      [W["K"], T3[thirdAssign["K"]]]  // Match 16
    ];

    // Record R32 participation
    for (const pair of r32Matches) {
      stats[pair[0]].r32++;
      stats[pair[1]].r32++;
    }

    // Helper to simulate a knockout match
    const simulateKnockout = (t1, t2) => {
      const ra = ratings[t1] || 1500;
      const rb = ratings[t2] || 1500;
      const hb = getHomeBonus(t1, t2);
      const score = sampleMatch(ra, rb, hb, false, rng); // allowDraw = false
      return score.goalsA > score.goalsB ? t1 : t2;
    };

    // 3. Simulate Round of 32 -> Round of 16
    const r16Teams = [];
    for (const [t1, t2] of r32Matches) {
      const winner = simulateKnockout(t1, t2);
      r16Teams.push(winner);
      stats[winner].r16++;
    }

    // 4. Simulate Round of 16 -> Quarterfinals
    const qfTeams = [];
    for (let i = 0; i < 16; i += 2) {
      const winner = simulateKnockout(r16Teams[i], r16Teams[i+1]);
      qfTeams.push(winner);
      stats[winner].qf++;
    }

    // 5. Simulate Quarterfinals -> Semifinals
    const sfTeams = [];
    for (let i = 0; i < 8; i += 2) {
      const winner = simulateKnockout(qfTeams[i], qfTeams[i+1]);
      sfTeams.push(winner);
      stats[winner].sf++;
    }

    // 6. Simulate Semifinals -> Final
    const finalistTeams = [];
    for (let i = 0; i < 4; i += 2) {
      const winner = simulateKnockout(sfTeams[i], sfTeams[i+1]);
      finalistTeams.push(winner);
      stats[winner].final++;
    }

    // 7. Simulate Final
    const champion = simulateKnockout(finalistTeams[0], finalistTeams[1]);
    stats[champion].champion++;
  }

  // Convert stats to percentages
  const results = {};
  for (const team of Object.keys(stats)) {
    results[team] = {
      r32: stats[team].r32 / iterations,
      r16: stats[team].r16 / iterations,
      qf: stats[team].qf / iterations,
      sf: stats[team].sf / iterations,
      final: stats[team].final / iterations,
      champion: stats[team].champion / iterations
    };
  }

  return results;
}

// Run CLI output if called directly
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1].endsWith("simulate-tournament.mjs")) {
  const iterations = parseInt(process.argv[2], 10) || 10000;
  console.log(`Running World Cup 2026 Monte Carlo Simulation (${iterations} trials)...`);
  
  const start = Date.now();
  const results = runSimulation(iterations);
  const end = Date.now();

  const sorted = Object.entries(results).sort((x, y) => y[1].champion - x[1].champion);

  console.log("\n=== TOP 20 WORLD CUP 2026 TITLE ODDS ===");
  console.log("Team".padEnd(20) + "R32".padStart(8) + "R16".padStart(8) + "QF".padStart(8) + "SF".padStart(8) + "Final".padStart(8) + "Champ".padStart(8));
  console.log("-".repeat(68));
  
  for (let i = 0; i < 20; i++) {
    const [team, p] = sorted[i];
    const pct = (val) => (val * 100).toFixed(1) + "%";
    console.log(
      getTeamName(team).padEnd(20) +
      pct(p.r32).padStart(8) +
      pct(p.r16).padStart(8) +
      pct(p.qf).padStart(8) +
      pct(p.sf).padStart(8) +
      pct(p.final).padStart(8) +
      pct(p.champion).padStart(8)
    );
  }
  
  console.log(`\nSimulation took ${((end - start) / 1000).toFixed(2)} seconds.`);
}
