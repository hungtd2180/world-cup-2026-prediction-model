import fs from 'fs';
import * as cheerio from 'cheerio';
const html = fs.readFileSync('asianbookie-mock.html', 'utf8');
const $ = cheerio.load(html);
$('span[id^="home_"]').each((i, el) => {
    console.log("home:", $(el).text().trim());
});
