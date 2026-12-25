const fs = require('fs');
fs.mkdirSync('dist', { recursive: true });
for (const file of ['index.html', 'style.css', 'checks.js', 'report.js', 'app.js']) {
  fs.copyFileSync(`app/${file}`, `dist/${file}`);
}
console.log('Build passed');
