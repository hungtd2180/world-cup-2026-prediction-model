#!/usr/bin/env node
// Telegram Bot integration for World Cup 2026 Prediction Model.
// Zero-dependency Long Polling Telegram Bot client in ESM Node.js.
import { readFileSync, writeFileSync } from "node:fs";
import { matchProb } from "./elo.mjs";
import { runSimulation, getTeamName } from "./simulate-tournament.mjs";
import { getMatchAnalysis } from "./ai-analyst.mjs";
import { findWcFixture, getWcGroup, isWcParticipant, clearWcFixtureCache, loadWcFixtures } from "./wc-fixtures.mjs";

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
const model = process.env.DEEPSEEK_MODEL || "AI";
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

// Vietnamese and common names synonyms mapping (keys without diacritics — matched after removeVietnameseTones)
const TEAM_SYNONYMS = {
  "vietnam": "vietnam", "viet nam": "vietnam", "anh": "england", "england": "england",
  "phap": "france", "france": "france", "tay ban nha": "spain", "spain": "spain",
  "y": "italy", "italia": "italy", "italy": "italy", "duc": "germany", "germany": "germany",
  "bo dao nha": "portugal", "portugal": "portugal", "ha lan": "netherlands", "netherlands": "netherlands",
  "bi": "belgium", "belgium": "belgium", "brazil": "brazil", "bo ra xin": "brazil",
  "argentina": "argentina", "ac hen ti na": "argentina", "uruguay": "uruguay", "u ru guay": "uruguay",
  "colombia": "colombia", "co lom bi a": "colombia", "croatia": "croatia", "croat ti a": "croatia",
  "morocco": "morocco", "ma roc": "morocco", "thuy si": "switzerland", "switzerland": "switzerland",
  "my": "usa", "usa": "usa", "hoa ky": "usa", "mexico": "mexico", "me hi co": "mexico",
  "nhat ban": "japan", "nhat": "japan", "japan": "japan", "han quoc": "south-korea",
  "han": "south-korea", "south korea": "south-korea", "senegal": "senegal", "dan mach": "denmark",
  "denmark": "denmark", "ecuador": "ecuador", "uc": "australia", "australia": "australia",
  "iran": "iran", "ba lan": "poland", "poland": "poland", "canada": "canada", "serbia": "serbia",
  "ghana": "ghana", "tunisia": "tunisia", "bo bien nga": "ivory-coast", "ivory coast": "ivory-coast",
  "nigeria": "nigeria", "saudi arabia": "saudi-arabia", "a rap xe ut": "saudi-arabia",
  "a rap": "saudi-arabia", "qatar": "qatar", "ai cap": "egypt", "egypt": "egypt",
  "algeria": "algeria", "scotland": "scotland", "cameroon": "cameroon", "paraguay": "paraguay",
  "venezuela": "venezuela", "chile": "chile", "peru": "peru", "sec": "czech-republic",
  "czechia": "czech-republic", "czech republic": "czech-republic", "nam phi": "south-africa",
  "south africa": "south-africa", "new zealand": "new-zealand", "tan tay lan": "new-zealand",
  "panama": "panama", "jamaica": "jamaica", "honduras": "honduras", "jordan": "jordan",
  "haiti": "haiti", "el salvador": "el-salvador", "trinidad": "trinidad-and-tobago",
  "guatemala": "guatemala", "na uy": "norway", "norway": "norway", "thuy dien": "sweden",
  "sweden": "sweden", "tho nhi ky": "turkey", "turkey": "turkey", "ao": "austria",
  "austria": "austria", "iraq": "iraq", "i rac": "iraq", "uzbekistan": "uzbekistan",
  "cape verde": "cape-verde", "dr congo": "dr-congo", "curacao": "curacao"
};

function removeVietnameseTones(str) {
  str = str.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g, "a");
  str = str.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g, "e");
  str = str.replace(/ì|í|ị|ỉ|ĩ/g, "i");
  str = str.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g, "o");
  str = str.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g, "u");
  str = str.replace(/ỳ|ý|ỵ|ỷ|ỹ/g, "y");
  str = str.replace(/đ/g, "d");
  str = str.replace(/À|Á|Ạ|Ả|Ã|Â|Ầ|Ấ|Ậ|Ẩ|Ẫ|Ă|Ằ|Ắ|Ặ|Ẳ|Ẵ/g, "A");
  str = str.replace(/È|É|Ẹ|Ẻ|Ẽ|Ê|Ề|Ế|Ệ|Ể|Ễ/g, "E");
  str = str.replace(/Ì|Í|Ị|Ỉ|Ĩ/g, "I");
  str = str.replace(/Ò|Ó|Ọ|Ỏ|Õ|Ô|Ồ|Ố|Ộ|Ổ|Ỗ|Ơ|Ờ|Ớ|Ợ|Ở|Ỡ/g, "O");
  str = str.replace(/Ù|Ú|Ụ|Ủ|Ũ|Ư|Ừ|Ứ|Ự|Ử|Ữ/g, "U");
  str = str.replace(/Ý|Ỵ|Ỷ|Ỹ/g, "Y");
  str = str.replace(/Đ/g, "D");
  str = str.replace(/\u0300|\u0301|\u0303|\u0309|\u0323/g, ""); 
  str = str.replace(/\u02C6|\u0306|\u031B/g, ""); 
  return str;
}

function resolveTeamSlug(input) {
  if (!input) return null;
  const normalized = removeVietnameseTones(input.trim().toLowerCase())
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, " ").toLowerCase();

  // Direct lookup in synonyms
  if (TEAM_SYNONYMS[normalized]) return TEAM_SYNONYMS[normalized];

  // Try replacing spaces with hyphens and look up
  const hyphenated = normalized.replace(/\s/g, "-");
  if (TEAM_SYNONYMS[hyphenated]) return TEAM_SYNONYMS[hyphenated];

  // Fuzzy substring match
  const slugs = Object.keys(TEAM_FLAGS);
  for (const slug of slugs) {
    if (slug.includes(normalized) || normalized.includes(slug)) {
      return slug;
    }
  }

  return null;
}

function escapeHTML(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function getProgressBar(pct, symbol = "🔵", length = 10) {
  const count = Math.round(pct * length);
  return symbol.repeat(count);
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

async function handlePredict(chatId, messageId, cleanText) {
  // Parse arguments
  let teamAInput = "";
  let teamBInput = "";
  let homeInput = "";

  const separators = [/\s+vs\s+/i, /\s+vs\.\s+/i, /\s+ đấu với \s+/i, /\s*-\s*/, /\s*,\s*/];
  let matchedSep = false;
  for (const sep of separators) {
    if (sep.test(cleanText)) {
      const parts = cleanText.split(sep);
      if (parts.length >= 2) {
        teamAInput = parts[0].trim();
        const secondPart = parts[1].trim();
        const subparts = secondPart.split(/\s+/);
        teamBInput = subparts[0].trim();
        if (subparts.length > 1) {
          homeInput = subparts.slice(1).join(" ").trim();
        }
        matchedSep = true;
        break;
      }
    }
  }

  if (!matchedSep) {
    const words = cleanText.split(/\s+/).filter(Boolean);
    if (words.length === 2) {
      teamAInput = words[0];
      teamBInput = words[1];
    } else if (words.length >= 3) {
      teamAInput = words[0];
      teamBInput = words[1];
      homeInput = words[2];
    }
  }

  if (!teamAInput || !teamBInput) {
    await sendTelegramMessage(chatId, "⚠️ <b>Sai cú pháp!</b>\nVui lòng sử dụng:\n<code>/predict &lt;đội 1&gt; vs &lt;đội 2&gt; [đội nhà]</code>\nVí dụ: <code>/predict Brazil vs Argentina</code>", messageId);
    return;
  }

  const slugA = resolveTeamSlug(teamAInput);
  const slugB = resolveTeamSlug(teamBInput);

  if (!slugA || !slugB) {
    let errorMsg = "⚠️ <b>Không tìm thấy đội tuyển:</b>\n";
    if (!slugA) errorMsg += `• Không tìm thấy đội: <i>${escapeHTML(teamAInput)}</i>\n`;
    if (!slugB) errorMsg += `• Không tìm thấy đội: <i>${escapeHTML(teamBInput)}</i>\n`;
    errorMsg += "\nHãy thử gõ tên chuẩn tiếng Anh hoặc tiếng Việt (Ví dụ: Tây Ban Nha, Pháp, Brazil...).";
    await sendTelegramMessage(chatId, errorMsg, messageId);
    return;
  }

  if (slugA === slugB) {
    await sendTelegramMessage(chatId, "⚠️ Một đội tuyển không thể tự thi đấu với chính mình!", messageId);
    return;
  }

  if (!isWcParticipant(slugA) || !isWcParticipant(slugB)) {
    const missing = [];
    if (!isWcParticipant(slugA)) missing.push(getTeamName(slugA));
    if (!isWcParticipant(slugB)) missing.push(getTeamName(slugB));
    await sendTelegramMessage(
      chatId,
      `⚠️ <b>Không thuộc World Cup 2026:</b> ${missing.map((n) => escapeHTML(n)).join(", ")}\n\nBot chỉ dự đoán các đội trong danh sách 48 đội tham dự. Dùng <code>/groups</code> để xem danh sách.`,
      messageId
    );
    return;
  }

  const fixture = findWcFixture(slugA, slugB);
  if (!fixture) {
    const flagA = TEAM_FLAGS[slugA] || "🏳️";
    const flagB = TEAM_FLAGS[slugB] || "🏳️";
    const groupA = getWcGroup(slugA);
    const groupB = getWcGroup(slugB);
    await sendTelegramMessage(
      chatId,
      `⚠️ <b>Không có trận đấu trên lịch World Cup 2026</b>\n\n${flagA} <b>${escapeHTML(getTeamName(slugA))}</b> (Bảng ${groupA}) và ${flagB} <b>${escapeHTML(getTeamName(slugB))}</b> (Bảng ${groupB}) không đối đầu ở vòng bảng.\n\nBot chỉ dự đoán các cặp đấu <b>đã có trên lịch</b> giải. Dùng <code>/groups</code> để xem bảng đấu.`,
      messageId
    );
    return;
  }

  // Load calibrated Elo ratings
  let ratings;
  try {
    const calibratedData = JSON.parse(readFileSync(new URL("./data/elo-calibrated.json", import.meta.url), "utf8"));
    ratings = calibratedData.ratings;
  } catch (e) {
    await sendTelegramMessage(chatId, "❌ Lỗi hệ thống: Không thể đọc dữ liệu Elo hiệu chuẩn.", messageId);
    return;
  }

  const eloA = ratings[slugA];
  const eloB = ratings[slugB];

  if (eloA == null || eloB == null) {
    await sendTelegramMessage(chatId, `❌ Lỗi: Chỉ số Elo cho một trong hai đội không tồn tại.`, messageId);
    return;
  }

  // Determine home bonus (only host countries get home advantage in WC 2026)
  const HOSTS = new Set(["usa", "canada", "mexico"]);
  let hb = 0;
  let venueLabel = "sân trung lập";
  if (homeInput) {
    const slugHome = resolveTeamSlug(homeInput);
    if (slugHome === slugA) {
      hb = 75;
      venueLabel = `${getTeamName(slugA)} sân nhà`;
    } else if (slugHome === slugB) {
      hb = -75;
      venueLabel = `${getTeamName(slugB)} sân nhà`;
    }
  } else {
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

  // Send "thinking" message before calling AI
  const tempMsgUrl = telegramUrl("sendMessage");
  let tempMsgId = null;
  try {
    const tempRes = await fetch(tempMsgUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `⏳ Đang tính toán Poisson và gọi AI phân tích trận đấu...`,
        reply_to_message_id: messageId
      })
    });
    if (tempRes.ok) {
      const tempJson = await tempRes.json();
      tempMsgId = tempJson.result?.message_id;
    }
  } catch (e) {
    // ignore
  }

  // Get AI Analysis
  const aiText = await getMatchAnalysis(slugA, slugB, eloA, eloB, p);

  // Delete temp message if created
  if (tempMsgId) {
    try {
      await fetch(telegramUrl("deleteMessage"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, message_id: tempMsgId })
      });
    } catch (e) {
      // ignore
    }
  }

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

  await sendTelegramMessage(chatId, response, messageId);
}

async function handleSimulate(chatId, messageId) {
  // Send working message
  const tempMsgUrl = telegramUrl("sendMessage");
  let tempMsgId = null;
  try {
    const tempRes = await fetch(tempMsgUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `⏳ Đang giả lập giải đấu World Cup 2026 với 10,000 lượt mô phỏng Monte Carlo...`,
        reply_to_message_id: messageId
      })
    });
    if (tempRes.ok) {
      const tempJson = await tempRes.json();
      tempMsgId = tempJson.result?.message_id;
    }
  } catch (e) {
    // ignore
  }

  // Run simulation
  const results = runSimulation(10000);
  const sorted = Object.entries(results).sort((x, y) => y[1].champion - x[1].champion);

  // Delete temp message
  if (tempMsgId) {
    try {
      await fetch(telegramUrl("deleteMessage"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, message_id: tempMsgId })
      });
    } catch (e) {
      // ignore
    }
  }

  let response = `🏆 <b>MÔ PHỎNG GIẢI ĐẤU WORLD CUP 2026</b>\n`;
  response += `<i>(Chạy 10,000 lượt giả lập Monte Carlo)</i>\n\n`;
  response += `<b>Cơ hội vô địch (Top 15 ứng cử viên):</b>\n`;

  for (let i = 0; i < 15; i++) {
    const [team, p] = sorted[i];
    const flag = TEAM_FLAGS[team] || "🏳️";
    const name = getTeamName(team);
    const champPct = (p.champion * 100).toFixed(1);
    const finalPct = (p.final * 100).toFixed(1);
    const sfPct = (p.sf * 100).toFixed(1);

    response += `${i + 1}. ${flag} <b>${name}</b>: <b>${champPct}%</b> <i>(Vào CK: ${finalPct}%, BK: ${sfPct}%)</i>\n`;
  }

  response += `\n<i>*Giả lập tính toán dựa trên Elo hiện tại, sơ đồ nhánh đấu của FIFA và cập nhật trực tiếp kết quả các trận đã đá.</i>`;

  await sendTelegramMessage(chatId, response, messageId);
}

async function handleGroups(chatId, messageId) {
  // Display the 12 groups
  const GROUPS_DISPLAY = {
    A: "Mexico 🇲🇽, Nam Phi 🇿🇦, Séc 🇨🇿, Hàn Quốc 🇰🇷",
    B: "Bosnia & Herzegovina 🇧🇦, Canada 🇨🇦, Qatar 🇶🇦, Thụy Sĩ 🇨🇭",
    C: "Brazil 🇧🇷, Haiti 🇭🇹, Morocco 🇲🇦, Scotland 🏴󠁧󠁢󠁳󠁣󠁴󠁿",
    D: "Australia 🇦🇺, Paraguay 🇵🇾, Thổ Nhĩ Kỳ 🇹🇷, Mỹ 🇺🇸",
    E: "Curacao 🇨🇼, Ecuador 🇪🇨, Đức 🇩🇪, Bờ Biển Ngà 🇨🇮",
    F: "Nhật Bản 🇯🇵, Hà Lan 🇳🇱, Thụy Điển 🇸🇪, Tunisia 🇹🇳",
    G: "Bỉ 🇧🇪, Ai Cập 🇪🇬, Iran 🇮🇷, New Zealand 🇳🇿",
    H: "Tây Ban Nha 🇪🇸, Cape Verde 🇨🇻, Ả Rập Xê Út 🇸🇦, Uruguay 🇺🇾",
    I: "Pháp 🇫🇷, Senegal 🇸🇳, Iraq 🇮🇶, Na Uy 🇳🇴",
    J: "Argentina 🇦🇷, Algeria 🇩🇿, Áo 🇦🇹, Jordan 🇯🇴",
    K: "Bồ Đào Nha 🇵🇹, Congo DR 🇨🇩, Uzbekistan 🇺🇿, Colombia 🇨🇴",
    L: "Anh 🏴󠁧󠁢󠁥󠁮󠁧󠁿, Croatia 🇭🇷, Ghana 🇬🇭, Panama 🇵🇦"
  };

  let response = `📅 <b>CÁC BẢNG ĐẤU WORLD CUP 2026</b>\n\n`;
  for (const [g, teams] of Object.entries(GROUPS_DISPLAY)) {
    response += `<b>Bảng ${g}:</b> ${teams}\n`;
  }
  response += `\nDùng <code>/predict &lt;đội 1&gt; vs &lt;đội 2&gt;</code> để dự đoán — chỉ các cặp đấu <b>đã có trên lịch</b> vòng bảng WC 2026.`;

  await sendTelegramMessage(chatId, response, messageId);
}

async function handleUpdateCommand(chatId, messageId) {
  const tempMsgUrl = telegramUrl("sendMessage");
  let tempMsgId = null;
  try {
    const tempRes = await fetch(tempMsgUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `⏳ Đang tải kết quả thi đấu quốc tế mới nhất và recalibrate Elo...`,
        reply_to_message_id: messageId
      })
    });
    if (tempRes.ok) {
      const tempJson = await tempRes.json();
      tempMsgId = tempJson.result?.message_id;
    }
  } catch (e) {
    // ignore
  }

  try {
    // Run update script
    const { execSync } = await import("node:child_process");
    execSync("node update-results.mjs");
    clearWcFixtureCache();

    if (tempMsgId) {
      await fetch(telegramUrl("deleteMessage"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, message_id: tempMsgId })
      });
    }

    await sendTelegramMessage(chatId, "✅ <b>Cập nhật dữ liệu thành công!</b>\nDữ liệu trận đấu quốc tế mới nhất đã được tải xuống và chỉ số Elo của các đội tuyển đã được tính toán lại.", messageId);
  } catch (e) {
    if (tempMsgId) {
      await fetch(telegramUrl("deleteMessage"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, message_id: tempMsgId })
      });
    }
    await sendTelegramMessage(chatId, `❌ <b>Cập nhật thất bại:</b>\n${escapeHTML(e.message)}`, messageId);
  }
}

async function handleUpdate(update) {
  const message = update.message;
  if (!message || !message.text) return;

  const chatId = message.chat.id;
  const messageId = message.message_id;
  const text = message.text.trim();

  if (text.startsWith("/start") || text.startsWith("/help")) {
    const welcome = `🏆 <b>Chào mừng bạn đến với BOT DỰ ĐOÁN WORLD CUP 2026!</b> ⚽

Bot sử dụng mô hình toán học thống kê:
• <b>Elo Rating:</b> Hiệu chuẩn liên tục từ kết quả thi đấu quốc tế.
• <b>Dixon-Coles Poisson:</b> Ước lượng số bàn thắng kỳ vọng và tỉ số.
• <b>Monte Carlo:</b> Giả lập giải đấu 10,000 lần.
• <b>AI DeepSeek:</b> Nhận định phân tích chiến thuật, chuyên môn.

✍️ <b>CÁC CÂU LỆNH HỖ TRỢ:</b>
👉 <code>/predict &lt;đội A&gt; vs &lt;đội B&gt;</code> : Dự đoán trận đấu <b>đã có trên lịch</b> WC 2026 (Ví dụ: <code>/predict Canada vs Bosnia</code>)
👉 <code>/simulate</code> : Chạy mô phỏng giải đấu Monte Carlo để tìm ra các ứng cử viên vô địch
👉 <code>/groups</code> : Xem 12 bảng đấu chính thức của World Cup 2026
👉 <code>/update</code> : Cập nhật kết quả quốc tế mới nhất và tính toán lại Elo`;
    await sendTelegramMessage(chatId, welcome, messageId);
  } else if (text.startsWith("/predict")) {
    const cleanText = text.replace(/\/predict\s*/i, "").trim();
    await handlePredict(chatId, messageId, cleanText);
  } else if (text.startsWith("/simulate")) {
    await handleSimulate(chatId, messageId);
  } else if (text.startsWith("/groups")) {
    await handleGroups(chatId, messageId);
  } else if (text.startsWith("/update")) {
    await handleUpdateCommand(chatId, messageId);
  }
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

📝 <b>NHẬN ĐỊNH CHUYÊN GIA (AI)</b>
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
    
    // Repeat daily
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

