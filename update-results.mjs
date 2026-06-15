#!/usr/bin/env node
// Fetch the latest international match results from martj42/international_results and update data/results.json.
// Then run calibrate.mjs to rebuild ratings.
import { writeFileSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const D = (f) => new URL(`./data/${f}`, import.meta.url);

const TARGET_SLUGS = new Set([
  "argentina", "france", "spain", "brazil", "england", "portugal", "netherlands", "germany",
  "belgium", "italy", "colombia", "uruguay", "croatia", "morocco", "switzerland", "usa",
  "mexico", "japan", "senegal", "denmark", "ecuador", "australia", "south-korea", "iran",
  "poland", "canada", "serbia", "wales", "ghana", "tunisia", "ivory-coast", "nigeria",
  "saudi-arabia", "qatar", "egypt", "algeria", "scotland", "cameroon", "paraguay", "venezuela",
  "chile", "peru", "czech-republic", "bosnia-and-herzegovina", "south-africa", "new-zealand",
  "panama", "jamaica", "honduras", "jordan", "haiti", "el-salvador", "trinidad-and-tobago",
  "guatemala", "norway", "sweden", "turkey", "austria", "iraq", "uzbekistan", "cape-verde",
  "dr-congo", "curacao"
]);

function nameToSlug(name) {
  if (!name) return null;
  let s = name.toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
  
  const mappings = {
    "united-states": "usa",
    "korea-republic": "south-korea",
    "cote-divoire": "ivory-coast",
    "cote-d-ivoire": "ivory-coast",
    "bosnia-herzegovina": "bosnia-and-herzegovina",
    "trinidad-tobago": "trinidad-and-tobago",
  };
  return mappings[s] || s;
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

async function run() {
  console.log("Fetching latest match results from martj42/international_results...");
  const url = "https://raw.githubusercontent.com/martj42/international_results/master/results.csv";
  
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const csvData = await res.text();
    const lines = csvData.split(/\r?\n/);
    if (lines.length < 2) throw new Error("Empty or invalid CSV file received");

    // Header: date,home_team,away_team,home_score,away_score,tournament,city,country,neutral
    const matches = [];
    
    // We only care about matches from 2023-11-16 (beginning of the original results.json)
    const startDate = "2023-11-16";

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const row = parseCsvLine(line);
      if (row.length < 5) continue;

      const date = row[0];
      if (date < startDate) continue;

      const homeName = row[1];
      const awayName = row[2];
      const hgRaw = row[3];
      const agRaw = row[4];
      const leagueName = row[5];

      if (hgRaw === "" || agRaw === "") continue; // Match not played yet

      const hg = parseInt(hgRaw, 10);
      const ag = parseInt(agRaw, 10);
      const ts = Math.floor(new Date(date + "T12:00:00Z").getTime() / 1000);

      const hSlug = nameToSlug(homeName);
      const aSlug = nameToSlug(awayName);

      const homeSlug = TARGET_SLUGS.has(hSlug) ? hSlug : null;
      const awaySlug = TARGET_SLUGS.has(aSlug) ? aSlug : null;

      matches.push({
        id: i, // simple mock ID
        ts,
        date,
        homeId: null,
        awayId: null,
        homeSlug,
        awaySlug,
        homeName,
        awayName,
        hg,
        ag,
        leagueId: null,
        leagueName
      });
    }

    // Sort matches by date and timestamp
    matches.sort((x, y) => x.ts - y.ts);

    const output = {
      generatedAt: new Date().toISOString(),
      matches
    };

    writeFileSync(D("results.json"), JSON.stringify(output, null, 2) + "\n");
    console.log(`Successfully updated data/results.json with ${matches.length} matches.`);

    // Run calibration to rebuild ratings
    console.log("Recalibrating Elo ratings...");
    execSync("node calibrate.mjs", { stdio: "inherit" });
    console.log("Recalibration complete!");

  } catch (error) {
    console.error("Error updating match results:", error);
    process.exit(1);
  }
}

run();
