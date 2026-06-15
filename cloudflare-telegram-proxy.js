/**
 * Cloudflare Worker — reverse proxy tới api.telegram.org
 *
 * Triển khai:
 * 1. Đăng nhập https://dash.cloudflare.com → Workers & Pages → Create Worker
 * 2. Dán toàn bộ nội dung file này → Deploy
 * 3. Thêm vào .env trên server:
 *    TELEGRAM_API_BASE=https://purple-sun-f6ca.hungtd2180.workers.dev
 * 4. systemctl restart wc2026-bot
 */
export default {
  async fetch(request) {
    const url = new URL(request.url);
    url.hostname = "api.telegram.org";
    return fetch(url.toString(), request);
  },
};
