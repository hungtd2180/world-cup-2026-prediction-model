const fs = require('fs');
const html = fs.readFileSync('asianbookie.html', 'utf8');
const matches = html.match(/<tr[^>]*class=["'](even|odd)["'][^>]*>([\s\S]*?)<\/tr>/gi);
if (matches) {
  matches.slice(0, 5).forEach(m => {
    console.log(m.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    console.log("---");
  });
} else {
  console.log("No matches found.");
}
