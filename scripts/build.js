const fs = require('fs');
fs.mkdirSync('dist', { recursive: true });
for (const file of fs.readdirSync('app')) {
  fs.copyFileSync(`app/${file}`, `dist/${file}`);
}
console.log('Build passed');
