import fs from 'fs';
import * as cheerio from 'cheerio';

const ODDS_FILE = new URL('./data/asianbookie-odds.json', import.meta.url);

export async function updateOdds() {
  console.log("Fetching live odds from Asianbookie...");
  try {
    const response = await fetch('https://www.asianbookie.net/index.cfm/World-Cup?classic=1', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    });
    
    if (!response.ok) {
      throw new Error(`Fetch failed: ${response.status}`);
    }
    
    const html = await response.text();
    if (!html || !html.includes('home_')) {
      throw new Error("No match data found in HTML.");
    }

    const $ = cheerio.load(html);
    const oddsData = {
      updatedAt: new Date().toISOString(),
      matches: []
    };

    $('span[id^="home_"]').each((i, el) => {
      const idStr = $(el).attr('id');
      const matchId = idStr.substring(5);
      
      const homeTeam = $(el).text().replace(/\n/g, '').trim().toLowerCase();
      const awayTeam = $(`#away_${matchId}`).text().replace(/\n/g, '').trim().toLowerCase();
      
      if (!homeTeam || !awayTeam) return;

      const ahLine = $(`#ah_${matchId}`).text().replace(/\n/g, '').trim();
      const ahRateA = $(`#ratea_${matchId}`).text().replace(/\n/g, '').trim();
      const ahRateB = $(`#rateb_${matchId}`).text().replace(/\n/g, '').trim();

      const ouLine = $(`#ou_${matchId}`).text().replace(/\n/g, '').trim();
      const ouRateA = $(`#ouratea_${matchId}`).text().replace(/\n/g, '').trim();
      const ouRateB = $(`#ourateb_${matchId}`).text().replace(/\n/g, '').trim();

      oddsData.matches.push({
        homeTeam,
        awayTeam,
        ahLine,
        ahRateA,
        ahRateB,
        ouLine,
        ouRateA,
        ouRateB
      });
    });

    fs.writeFileSync(ODDS_FILE, JSON.stringify(oddsData, null, 2), 'utf8');
    console.log(`Successfully updated odds for ${oddsData.matches.length} matches.`);

  } catch (error) {
    console.error("Failed to update odds:", error.message);
  }
}

if (process.argv[1]?.endsWith("update-odds.mjs")) {
  updateOdds();
}
