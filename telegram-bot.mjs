#!/usr/bin/env node
// Telegram Bot integration for World Cup 2026 Prediction Model.
// Zero-dependency Long Polling Telegram Bot client in ESM Node.js.
import { readFileSync, writeFileSync } from "node:fs";
import { matchProb } from "./elo.mjs";
import { getTeamName } from "./simulate-tournament.mjs";
import { getMatchAnalysis } from "./ai-analyst.mjs";
import { loadWcFixtures } from "./wc-fixtures.mjs";
import { updateOdds } from "./update-odds.mjs";

// Load environment variables from .env manually (zero-dependency)
try {
  const envContent = readFileSync(new URL("./.env", import.meta.url), "utf8");
  for (const line of envContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx !== -1) {
      const key = trimmed.substring(0, eqIdx).trim();
      const val = trimmed.substring(eqIdx + 1).trim();
      process.env[key] = val;
    }
  }
} catch (e) {
  // Ignore
}
const model = process.env.MODEL || "AI";
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token || token.startsWith("YOUR_")) {
  console.error("Error: TELEGRAM_BOT_TOKEN is not configured in .env file.");
  process.exit(1);
}

const targetChatId = process.env.CHAT_ID || process.env.TELEGRAM_CHAT_ID;
if (!targetChatId || targetChatId.startsWith("YOUR_")) {
  console.error("Error: CHAT_ID or TELEGRAM_CHAT_ID is not configured in .env file.");
  process.exit(1);
}


const apiBase = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/$/, "");

// Hỗ trợ Proxy cho Node.js fetch (Node 18+) nếu cấu hình HTTPS_PROXY / HTTP_PROXY
const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
if (proxyUrl) {
  try {
    const { ProxyAgent, setGlobalDispatcher } = await import("undici");
    const proxyAgent = new ProxyAgent(proxyUrl);
    setGlobalDispatcher(proxyAgent);
    console.log(`[Proxy] Toàn bộ request fetch được chuyển qua proxy: ${proxyUrl}`);
  } catch (e) {
    console.error("[Proxy Error] Không thể thiết lập ProxyAgent cho fetch:", e.message);
  }
}

function telegramUrl(method) {
  return `${apiBase}/bot${token}/${method}`;
}

// 48 teams flags mapping
const TEAM_FLAGS = {
  "argentina": "🇦🇷", "france": "🇫🇷", "spain": "🇪🇸", "brazil": "🇧🇷", "england": "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
  "portugal": "🇵🇹", "netherlands": "🇳🇱", "germany": "🇩🇪", "belgium": "🇧🇪", "italy": "🇮🇹",
  "colombia": "🇨🇴", "uruguay": "🇺🇾", "croatia": "🇭🇷", "morocco": "🇲🇦", "switzerland": "🇨🇭",
  "usa": "🇺🇸", "mexico": "🇲🇽", "japan": "🇯🇵", "senegal": "🇸🇳", "denmark": "🇩🇰",
  "ecuador": "🇪🇨", "australia": "🇦🇺", "south-korea": "🇰🇷", "iran": "🇮🇷", "poland": "🇵🇱",
  "canada": "🇨🇦", "serbia": "🇷🇸", "wales": "🏴󠁧󠁢󠁷󠁬󠁳󠁿", "ghana": "🇬🇭", "tunisia": "🇹🇳",
  "ivory-coast": "🇨🇮", "nigeria": "🇳🇬", "saudi-arabia": "🇸🇦", "qatar": "🇶🇦", "egypt": "🇪🇬",
  "algeria": "🇩🇿", "scotland": "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "cameroon": "🇨🇲", "paraguay": "🇵🇾", "venezuela": "🇻🇪",
  "chile": "🇨🇱", "peru": "🇵🇪", "czech-republic": "🇨🇿", "bosnia-and-herzegovina": "🇧🇦",
  "south-africa": "🇿🇦", "new-zealand": "🇳🇿", "panama": "🇵🇦", "jamaica": "🇯🇲", "honduras": "🇭🇳",
  "jordan": "🇯🇴", "haiti": "🇭🇹", "el-salvador": "🇸🇻", "trinidad-and-tobago": "🇹🇹", "guatemala": "🇬🇹",
  "norway": "🇳🇴", "sweden": "🇸🇪", "turkey": "🇹🇷", "austria": "🇦🇹", "iraq": "🇮🇶",
  "uzbekistan": "🇺🇿", "cape-verde": "🇨🇻", "dr-congo": "🇨🇩", "curacao": "🇨🇼"
};



function escapeHTML(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}



async function sendTelegramMessage(chatId, text, replyToMessageId = null) {
  const url = telegramUrl("sendMessage");
  const payload = {
    chat_id: chatId,
    text: text,
    parse_mode: "HTML",
    disable_web_page_preview: true
  };
  if (replyToMessageId) {
    payload.reply_to_message_id = replyToMessageId;
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        throw new Error(`Failed to send message: ${res.status} ${await res.text()}`);
      }
      return; // success
    } catch (e) {
      console.error(`[Telegram API] Error (Attempt ${attempt}/3):`, e.message);
      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }
  console.error("Failed to send message to Telegram after 3 attempts.");
}












// Daily Prediction Scheduler (Zero-dependency)

function getLocalDateStr(date) {
  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - (offset * 60 * 1000));
  return localDate.toISOString().split("T")[0];
}

async function predictAndSendMatch(chatId, fixture) {
  const slugA = fixture.homeSlug;
  const slugB = fixture.awaySlug;
  
  // Load calibrated Elo ratings
  let ratings;
  try {
    const calibratedData = JSON.parse(readFileSync(new URL("./data/elo-calibrated.json", import.meta.url), "utf8"));
    ratings = calibratedData.ratings;
  } catch (e) {
    console.error("Error reading ELO ratings:", e);
    return;
  }
  
  const eloA = ratings[slugA];
  const eloB = ratings[slugB];
  
  if (eloA == null || eloB == null) {
    console.error(`Error: Elo ratings not found for ${slugA} or ${slugB}`);
    return;
  }
  
  // Determine home bonus
  // Determine home bonus (only host countries get home advantage in WC 2026)
  const HOSTS = new Set(["usa", "canada", "mexico"]);
  let hb = 0;
  let venueLabel = "sân trung lập";
  const isAHost = HOSTS.has(slugA);
  const isBHost = HOSTS.has(slugB);
  if (isAHost && !isBHost) {
    hb = 75;
    venueLabel = `${getTeamName(slugA)} sân nhà`;
  } else if (!isAHost && isBHost) {
    hb = -75;
    venueLabel = `${getTeamName(slugB)} sân nhà`;
  } else if (isAHost && isBHost) {
    if (fixture.homeSlug === slugA) {
      hb = 75;
      venueLabel = `${getTeamName(slugA)} sân nhà`;
    } else if (fixture.homeSlug === slugB) {
      hb = -75;
      venueLabel = `${getTeamName(slugB)} sân nhà`;
    }
  }
  
  const fixtureDate = fixture.date ? fixture.date.split("-").reverse().join("/") : null;
  const fixtureMeta = fixtureDate ? ` · ${fixtureDate}` : "";
  
  // Calculate match probabilities
  const p = matchProb(eloA, eloB, hb);
  
  const displayA = getTeamName(slugA);
  const displayB = getTeamName(slugB);
  const flagA = TEAM_FLAGS[slugA] || "🏳️";
  const flagB = TEAM_FLAGS[slugB] || "🏳️";
  
  // Create probability bar
  const totalLength = 10;
  const winA_len = Math.round(p.winA * totalLength);
  const draw_len = Math.round(p.draw * totalLength);
  const winB_len = Math.max(0, totalLength - winA_len - draw_len);
  const bar = "🔵".repeat(winA_len) + "⚪".repeat(draw_len) + "🔴".repeat(winB_len);
  
  // Get AI Analysis
  const aiText = await getMatchAnalysis(slugA, slugB, eloA, eloB, p);
  
  // Build final HTML response
  const response = `⚽ <b>${flagA} ${escapeHTML(displayA)} vs ${escapeHTML(displayB)} ${flagB}</b> <i>[WC 2026 · ${escapeHTML(venueLabel)}${fixtureMeta}]</i>
📈 <i>Chỉ số Elo:</i> ${escapeHTML(displayA)} (${eloA}) vs ${escapeHTML(displayB)} (${eloB})

🏆 <b>TỶ LỆ KẾT QUẢ (90 PHÚT)</b>
${flagA} <b>${escapeHTML(displayA)} thắng:</b> ${(p.winA * 100).toFixed(1)}%
⚖️ <b>Hòa:</b> ${(p.draw * 100).toFixed(1)}%
${flagB} <b>${escapeHTML(displayB)} thắng:</b> ${(p.winB * 100).toFixed(1)}%
📊 <code>${bar}</code>

🎯 <b>BÀN THẮNG KỲ VỌNG (xG)</b>
${flagA} ${escapeHTML(displayA)}: <b>${p.expectedGoalsA.toFixed(2)}</b> bàn
${flagB} ${escapeHTML(displayB)}: <b>${p.expectedGoalsB.toFixed(2)}</b> bàn

📝 <b>NHẬN ĐỊNH CHUYÊN GIA (${model})</b>
${escapeHTML(aiText)}`;

  await sendTelegramMessage(chatId, response);
}

async function runDailyPredictions() {
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  
  // Since the user is in GMT+7 and the dataset uses local American match dates,
  // matches scheduled on date D in the dataset kickoff on date D+1 (tomorrow) in GMT+7.
  // Therefore, to predict tomorrow's matches for GMT+7, we look for matches with date D (todayStr) in results.json.
  console.log(`[Scheduler] Checking matches for database date ${todayStr} (kickoff tomorrow in GMT+7) to send predictions...`);
  
  const fixtures = Array.from(loadWcFixtures().values());
  const todayMatches = fixtures.filter(m => m.date === todayStr);
  
  const todayParts = todayStr.split("-");
  const displayPeriod = `${todayParts[2]}/${todayParts[1]}/${todayParts[0]}`;
  
  if (todayMatches.length === 0) {
    console.log(`[Scheduler] No matches scheduled for database date ${todayStr}.`);
    await sendTelegramMessage(targetChatId, `📅 <b>LỊCH THI ĐẤU (${displayPeriod})</b>\n\nKhông có trận đấu nào diễn ra.`);
    return;
  }
  
  console.log(`[Scheduler] Found ${todayMatches.length} match(es) for database date ${todayStr}. Sending predictions...`);
  
  await sendTelegramMessage(targetChatId, `📅 <b>DỰ ĐOÁN & NHẬN ĐỊNH CÁC TRẬN ĐẤU (${displayPeriod})</b>`);
  
  for (const match of todayMatches) {
    try {
      await predictAndSendMatch(targetChatId, match);
    } catch (e) {
      console.error(`[Scheduler] Error predicting match ${match.homeSlug} vs ${match.awaySlug}:`, e);
    }
    // Sleep 2 seconds between matches to avoid rate limits
    await new Promise(r => setTimeout(r, 2000));
  }
}


async function startScheduler() {
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  
  const lastSentPath = new URL("./data/last-sent-date.txt", import.meta.url);
  let lastSentDate = "";
  try {
    lastSentDate = readFileSync(lastSentPath, "utf8").trim();
  } catch (e) {
    // Ignore, file doesn't exist yet
  }
  
  const currentHour = now.getHours();
  
  if (currentHour >= 8) {
    // Started after 8:00 AM
    if (lastSentDate !== todayStr) {
      console.log(`[Scheduler] Service started after 8:00 AM (${now.toLocaleTimeString()}) and predictions for today have not been sent yet. Running immediately.`);
      try {
        await runDailyPredictions();
        writeFileSync(lastSentPath, todayStr, "utf8");
      } catch (e) {
        console.error("[Scheduler] Error running startup predictions:", e);
      }
    } else {
      console.log(`[Scheduler] Service started after 8:00 AM (${now.toLocaleTimeString()}), but predictions for today have already been sent.`);
    }
  } else {
    console.log(`[Scheduler] Service started before 8:00 AM (${now.toLocaleTimeString()}). Waiting for 8:00 AM schedule.`);
  }
  
  // Calculate milliseconds until next 8:00 AM
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0, 0);
  if (now >= target) {
    target.setDate(target.getDate() + 1);
  }
  
  const msToNext = target.getTime() - now.getTime();
  console.log(`[Scheduler] Next daily run scheduled at: ${target.toString()} (in ${(msToNext / 3600000).toFixed(2)} hours)`);
  
  setTimeout(async () => {
    const todayRunStr = getLocalDateStr(new Date());
    console.log(`[Scheduler] Executing scheduled 8:00 AM run...`);
    try {
      await runDailyPredictions();
      writeFileSync(lastSentPath, todayRunStr, "utf8");
    } catch (e) {
      console.error("[Scheduler] Error running daily predictions:", e);
    }
    
    // Repeat daily for predictions
    setInterval(async () => {
      const dailyRunStr = getLocalDateStr(new Date());
      console.log(`[Scheduler] Executing scheduled 8:00 AM run...`);
      try {
        await runDailyPredictions();
        writeFileSync(lastSentPath, dailyRunStr, "utf8");
      } catch (e) {
        console.error("[Scheduler] Error running daily predictions:", e);
      }
    }, 24 * 60 * 60 * 1000);
  }, msToNext);

  // ----------------------------------------------------
  // Calculate milliseconds until next midnight (0:00 AM)
  const midnightTarget = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  if (now >= midnightTarget) {
    midnightTarget.setDate(midnightTarget.getDate() + 1);
  }
  const msToMidnight = midnightTarget.getTime() - now.getTime();
  console.log(`[Scheduler] Next odds update scheduled at: ${midnightTarget.toString()} (in ${(msToMidnight / 3600000).toFixed(2)} hours)`);

  setTimeout(async () => {
    console.log(`[Scheduler] Executing scheduled 0:00 AM odds update...`);
    try {
      await updateOdds();
    } catch (e) {
      console.error("[Scheduler] Error running odds update:", e);
    }
    
    // Repeat daily for odds
    setInterval(async () => {
      console.log(`[Scheduler] Executing scheduled 0:00 AM odds update...`);
      try {
        await updateOdds();
      } catch (e) {
        console.error("[Scheduler] Error running odds update:", e);
      }
    }, 24 * 60 * 60 * 1000);
  }, msToMidnight);
}

console.log("--------------------------------------------------");
console.log("🏆 World Cup 2026 Telegram Bot is starting...");
console.log("Using zero-dependency scheduled broadcast mode.");
console.log(`Telegram API base: ${apiBase}`);
if (proxyUrl) {
  console.log(`HTTP proxy: ${proxyUrl}`);
}
console.log("Press Ctrl+C to stop.");
console.log("--------------------------------------------------");

startScheduler();

