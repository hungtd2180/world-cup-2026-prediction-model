import fs from 'fs';
import * as cheerio from 'cheerio';

const html = fs.readFileSync('asianbookie.html', 'utf8');
const $ = cheerio.load(html);

const tables = $('table.macauslotTable');
if (tables.length === 0) {
    const allTables = $('table');
    console.log(`No macauslotTable found. Total tables: ${allTables.length}`);
    allTables.slice(0, 3).each((i, el) => {
        console.log(`Table ${i} class:`, $(el).attr('class'));
        console.log($(el).text().substring(0, 100).replace(/\s+/g, ' '));
    });
}
