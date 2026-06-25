import { readFileSync } from "node:fs";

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
  // Ignore if .env file doesn't exist
}

import { getMatchOdds } from "./asianbookie-scraper.mjs";

function getRecentForm(slug, display) {
  let formText = `- ${display}:\n`;
  let wcMatches = [];
  try {
    const wcData = JSON.parse(readFileSync(new URL("./data/wc2026-results.json", import.meta.url), "utf8"));
    wcMatches = wcData.matches.filter(m => (m.t1 === slug || m.t2 === slug) && (m.status === "FT" || m.status === "AET" || m.status === "PEN"));
  } catch(e) {}

  if (wcMatches.length > 0) {
    formText += "  + Tại World Cup 2026: ";
    formText += wcMatches.map(m => `[${m.date}] ${m.team1} ${m.g1}-${m.g2} ${m.team2}`).join(", ") + "\n";
  } else {
    formText += "  + Chưa thi đấu trận nào tại vòng chung kết World Cup 2026.\n";
  }

  let recentMatches = [];
  try {
    const allData = JSON.parse(readFileSync(new URL("./data/results.json", import.meta.url), "utf8"));
    const played = allData.matches.filter(m => (m.homeSlug === slug || m.awaySlug === slug) && m.hg != null && m.ag != null);
    recentMatches = played.slice(-6);
  } catch(e) {}

  if (recentMatches.length > 0) {
    formText += "  + Các trận đấu trước đó (Giao hữu/Vòng loại): ";
    formText += recentMatches.map(m => `[${m.date}] ${m.homeName} ${m.hg}-${m.ag} ${m.awayName}`).join(", ") + "\n";
  }
  return formText;
}

/**
 * Generates match analysis using the DeepSeek API.
 * Falls back to a statistical rule-based text if the API fails or is not configured.
 *
 * @param {string} teamA Name of Team A
 * @param {string} teamB Name of Team B
 * @param {number} eloA Elo rating of Team A
 * @param {number} eloB Elo rating of Team B
 * @param {object} probs Win/Draw/Loss probabilities { winA, draw, winB, expectedGoalsA, expectedGoalsB }
 * @returns {Promise<string>} Analysis text in Vietnamese
 */
export async function getMatchAnalysis(teamA, teamB, eloA, eloB, probs) {
  const apiKey = process.env.API_KEY;
  const model = process.env.MODEL || "deepseek-v4-flash";

  const displayA = teamA.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  const displayB = teamB.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

  const winPctA = (probs.winA * 100).toFixed(1);
  const drawPct = (probs.draw * 100).toFixed(1);
  const winPctB = (probs.winB * 100).toFixed(1);
  const xGA = probs.expectedGoalsA.toFixed(2);
  const xGB = probs.expectedGoalsB.toFixed(2);

  const formA = getRecentForm(teamA, displayA);
  const formB = getRecentForm(teamB, displayB);
  
  let realOdds = await getMatchOdds(teamA, teamB);
  let oddsContext = realOdds 
    ? `\n- Tỷ lệ cược thực tế (Live từ Asianbookie.net):\n${realOdds}\n`
    : ``;

  const prompt = `Bạn là một nhà phân tích bóng đá chuyên nghiệp cấp cao.
Vui lòng dự đoán tỷ số trận đấu giữa ${displayA} vs ${displayB} tại World Cup 2026.

Hãy phân tích dựa trên các yếu tố sau (kết hợp với dữ kiện được cung cấp bên dưới):
- Phong độ 5–10 trận gần nhất và thành tích gần đây của cả hai đội.
- Thành tích sân nhà/sân khách.
- Lịch sử đối đầu (H2H) (nếu có trong chuỗi trận gần đây).
- Lực lượng, đội hình dự kiến, chấn thương, treo giò và chiến thuật của hai bên (dựa trên kiến thức chuyên môn của bạn).
- Tỷ lệ cược hiện tại (Thông tin kèo đấu được tham khảo trên https://www.asianbookie.net/?classic=1&tz=7, nếu không có dữ liệu thực tế thì tự thiết lập kèo Châu Á và Tài/Xỉu dựa trên xG và tỷ lệ thắng của mô hình).
- Các yếu tố khác (ví dụ: áp lực giải đấu, điều kiện sân bãi, sức mạnh hiện tại dựa trên chỉ số Elo).

[DỮ LIỆU ĐẦU VÀO CHO PHÂN TÍCH]
- Sức mạnh & Tỷ lệ dự đoán (Mô hình Dixon-Coles & Elo):
  + ${displayA}: Elo Rating ${eloA} | Tỷ lệ thắng: ${winPctA}% | xG (Bàn thắng kỳ vọng): ${xGA}
  + ${displayB}: Elo Rating ${eloB} | Tỷ lệ thắng: ${winPctB}% | xG (Bàn thắng kỳ vọng): ${xGB}
  + Tỷ lệ hòa: ${drawPct}%${oddsContext}
- Phong độ & Thành tích gần đây:
${formA}
${formB}

Sau khi phân tích, hãy đưa ra:
- Kết quả trận đấu (Thắng/Hòa/Thua).
- Tỷ số cụ thể.
- Lý do chính cho dự đoán của bạn.
- Kết luận & Lời khuyên: Dựa trên tỷ lệ cược của Asianbookie, đưa ra lời khuyên chi tiết cho kèo Châu Á (Asian Handicap) và kèo Tài Xỉu (Over/Under).

Yêu cầu định dạng:
Viết bằng Tiếng Việt, văn phong sắc sảo như một chuyên gia. Viết khoảng 250-400 từ.
Chỉ trả về plain text thuần: KHÔNG dùng markdown (** ## *), KHÔNG dùng HTML, đi thẳng vào nội dung phân tích và dự đoán.`;

  if (!apiKey || apiKey.startsWith("YOUR_")) {
    console.log("DeepSeek API key is not configured. Using rule-based statistical fallback.");
    return generateFallbackAnalysis(displayA, displayB, eloA, eloB, probs);
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const url = `https://api.deepseek.com/v1/chat/completions`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model,
          messages: [
            { role: "user", content: prompt }
          ],
          stream: false
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`DeepSeek API returned status ${response.status}: ${errText}`);
      }

      const data = await response.json();
      const analysis = data.choices?.[0]?.message?.content || "";
      if (!analysis.trim()) throw new Error("Empty response from DeepSeek API");

      const cleaned = sanitizeAiText(analysis);
      if (cleaned.length < 80) {
        throw new Error(`DeepSeek response too short (${cleaned.length} chars)`);
      }
      return cleaned;
    } catch (error) {
      console.error(`DeepSeek API error (Attempt ${attempt}/3):`, error.message);
      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }

  console.log("All 3 DeepSeek retries failed, falling back...");
  return generateFallbackAnalysis(displayA, displayB, eloA, eloB, probs);
}

function sanitizeAiText(text) {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function generateFallbackAnalysis(displayA, displayB, eloA, eloB, probs) {
  const eloDiff = Math.abs(eloA - eloB);
  const stronger = eloA > eloB ? displayA : displayB;
  const weaker = eloA > eloB ? displayB : displayA;
  
  let tacticalText = "";
  if (eloDiff > 150) {
    tacticalText = `Với sự chênh lệch Elo đáng kể (${eloDiff} điểm), ${stronger} được đánh giá vượt trội hoàn toàn so với ${weaker}. Nhiều khả năng ${stronger} sẽ chủ động kiểm soát thế trận và áp đặt lối chơi tấn công áp đảo, trong khi ${weaker} sẽ phải chơi phòng ngự lùi sâu để tìm kiếm cơ hội phản công.`;
  } else if (eloDiff > 50) {
    tacticalText = `${stronger} nắm giữ lợi thế nhất định nhờ chỉ số Elo cao hơn ${weaker} (${eloDiff} điểm). Trận đấu hứa hẹn sẽ diễn ra kịch tính khi ${stronger} cố gắng áp đặt thế trận nhưng ${weaker} hoàn toàn đủ khả năng gây bất ngờ nếu tận dụng tốt sai lầm của đối thủ.`;
  } else {
    tacticalText = `Đây là một cặp đấu cực kỳ cân tài cân sức khi khoảng cách Elo giữa hai đội chỉ là ${eloDiff} điểm. Cả ${displayA} và ${displayB} đều có cơ hội ngang nhau. Trận đấu dự kiến sẽ diễn ra chặt chẽ với tính chất thăm dò cao từ cả hai phía, nơi mà chiến thuật và sự tỏa sáng của các cá nhân sẽ quyết định kết quả.`;
  }

  const winPctA = (probs.winA * 100).toFixed(0);
  const drawPct = (probs.draw * 100).toFixed(0);
  const winPctB = (probs.winB * 100).toFixed(0);

  return `Trận đấu giữa ${displayA} và ${displayB} hứa hẹn sẽ rất hấp dẫn. ${tacticalText}

Mô hình Poisson Dixon-Coles ước lượng số bàn thắng kỳ vọng là ${probs.expectedGoalsA.toFixed(1)} cho ${displayA} và ${probs.expectedGoalsB.toFixed(1)} cho ${displayB}. Xác suất kết quả trận đấu là: ${displayA} thắng ${winPctA}%, Hòa ${drawPct}%, ${displayB} thắng ${winPctB}%.

Dự đoán kịch bản: Trận đấu có thể khép lại với kết quả ${probs.expectedGoalsA > probs.expectedGoalsB ? `${displayA} giành chiến thắng sát nút` : probs.expectedGoalsA < probs.expectedGoalsB ? `${displayB} giành chiến thắng sát nút` : "hai đội chia điểm kịch tính"}.`;
}

// Simple test CLI running
if (process.argv[1]?.endsWith("ai-analyst.mjs")) {
  const mockProbs = {
    winA: 0.532,
    draw: 0.268,
    winB: 0.200,
    expectedGoalsA: 1.65,
    expectedGoalsB: 0.95
  };
  console.log("Testing AI Analyst with mock Spain vs Germany...");
  getMatchAnalysis("spain", "germany", 2010, 1926, mockProbs).then(console.log);
}
