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

/**
 * Generates match analysis using the Google Gemini API.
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
  const apiKey = process.env.GEMINI_API_KEY;

  const displayA = teamA.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  const displayB = teamB.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

  const winPctA = (probs.winA * 100).toFixed(1);
  const drawPct = (probs.draw * 100).toFixed(1);
  const winPctB = (probs.winB * 100).toFixed(1);
  const xGA = probs.expectedGoalsA.toFixed(2);
  const xGB = probs.expectedGoalsB.toFixed(2);

  const prompt = `Bạn là một nhà phân tích bóng đá chuyên nghiệp cấp cao.
Hãy sử dụng công cụ tìm kiếm trên internet để lấy các thông tin sau cho trận đấu sắp tới giữa ${displayA} và ${displayB} trong khuôn khổ World Cup 2026:
1. Lịch sử đối đầu gần nhất giữa hai đội tuyển.
2. Phong độ thi đấu trong 5 trận gần nhất của mỗi đội.
3. Tình hình nhân sự, chấn thương, phong độ của các cầu thủ chủ chốt (key players) của hai đội ở thời điểm hiện tại.
Tên của hai đội có thể là tiếng Anh hoặc tiếng Việt (Ví dụ: Spain, Germany, Tây Ban Nha, Đức). Hãy tìm kiếm bằng cả hai ngôn ngữ nếu cần thiết.

Dựa trên các thông tin tìm kiếm được và các số liệu thống kê mô hình dưới đây, hãy viết một bài nhận định bóng đá chuyên sâu:
- ${displayA}: Elo Rating hiện tại là ${eloA}. Cơ hội chiến thắng: ${winPctA}%. Bàn thắng kỳ vọng (xG): ${xGA}.
- ${displayB}: Elo Rating hiện tại là ${eloB}. Cơ hội chiến thắng: ${winPctB}%. Bàn thắng kỳ vọng (xG): ${xGB}.
- Khả năng hòa: ${drawPct}%.

Yêu cầu cụ thể:
1. Viết bằng Tiếng Việt với văn phong sắc sảo, chuyên sâu, giống như một nhà báo thể thao hay bình luận viên bóng đá chuyên nghiệp.
2. Nội dung phân tích phải kết hợp nhuần nhuyễn giữa số liệu thống kê (Elo, xG) và thông tin thực tế từ internet (lịch sử đối đầu, phong độ gần đây, cầu thủ chủ chốt).
3. Viết khoảng 200-350 từ, chia thành 3-4 đoạn rõ ràng.
4. Đưa ra dự đoán ngắn gọn về kịch bản/tỷ số khả dĩ (trong 90') ở cuối bài.
5. Chỉ trả về plain text thuần: KHÔNG dùng markdown (** ## *), KHÔNG dùng HTML (<b> <i>), KHÔNG viết tiêu đề — đi thẳng vào nội dung phân tích.`;

  if (!apiKey || apiKey.startsWith("YOUR_")) {
    console.log("Gemini API key is not configured. Using rule-based statistical fallback.");
    return generateFallbackAnalysis(displayA, displayB, eloA, eloB, probs);
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": `${apiKey}` },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: {
          maxOutputTokens: 8192,
          temperature: 0.5
        }
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini API returned status ${response.status}: ${errText}`);
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const analysis = parts.map(p => p.text || "").join("").trim();
    if (!analysis) throw new Error("Empty response from Gemini API");

    const cleaned = sanitizeAiText(analysis);
    if (cleaned.length < 80) {
      throw new Error(`Gemini response too short (${cleaned.length} chars, finishReason=${candidate?.finishReason})`);
    }
    return cleaned;
  } catch (error) {
    console.error("Gemini API error, falling back:", error.message);
    return generateFallbackAnalysis(displayA, displayB, eloA, eloB, probs);
  }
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
