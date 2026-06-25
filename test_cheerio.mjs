import fs from 'fs';
import * as cheerio from 'cheerio';

const html = fs.readFileSync('asianbookie.html', 'utf8');
const $ = cheerio.load(html);

// Find typical rows for matches
const rows = $('tr').filter((i, el) => $(el).attr('class') && ($(el).attr('class').includes('even') || $(el).attr('class').includes('odd')));

console.log(`Found ${rows.length} rows`);

rows.slice(0, 5).each((i, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const htmlSnippet = $(el).html().replace(/\s+/g, ' ').substring(0, 200);
    console.log(`Row ${i}:`);
    console.log(text);
    console.log(htmlSnippet);
    console.log('---');
});
