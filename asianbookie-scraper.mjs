import * as cheerio from 'cheerio';

import { readFileSync, existsSync } from 'fs';

/**
 * Reads Asianbookie odds from pre-fetched local JSON file.
 * @param {string} teamA
 * @param {string} teamB
 * @returns {string|null} Odds text or null if not found
 */
export async function getMatchOdds(teamA, teamB) {
  try {
    const oddsPath = new URL('./data/asianbookie-odds.json', import.meta.url);
    if (!existsSync(oddsPath)) {
      return null;
    }

    const rawData = readFileSync(oddsPath, 'utf8');
    const oddsData = JSON.parse(rawData);

    const normA = teamA.replace(/-/g, ' ').toLowerCase();
    const normB = teamB.replace(/-/g, ' ').toLowerCase();

    const match = oddsData.matches.find(m => {
      return (m.homeTeam.includes(normA) && m.awayTeam.includes(normB)) ||
             (m.homeTeam.includes(normB) && m.awayTeam.includes(normA));
    });

    if (match) {
      const actualHomeDisplay = match.homeTeam.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      const actualAwayDisplay = match.awayTeam.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

      return `[Tỷ lệ cược từ Asianbookie.net (cập nhật lúc ${new Date(oddsData.updatedAt).toLocaleString('vi-VN')})]
- Kèo Châu Á (Asian Handicap): ${actualHomeDisplay} chấp ${actualAwayDisplay} [${match.ahLine}] (Tỷ lệ ăn: Chủ nhà ${match.ahRateA} | Khách ${match.ahRateB})
- Kèo Tài Xỉu (Over/Under): Mức bàn thắng [${match.ouLine}] (Tỷ lệ ăn: Tài/Over ${match.ouRateA} | Xỉu/Under ${match.ouRateB})`;
    }

    return null;
  } catch (err) {
    console.error("Error reading Asianbookie odds:", err.message);
    return null;
  }
}

// Simple test block
if (process.argv[1]?.endsWith("asianbookie-scraper.mjs")) {
  getMatchOdds("france", "senegal").then(console.log);
}
