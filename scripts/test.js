const fs = require('fs');
const html = fs.readFileSync('app/index.html', 'utf8');
const js = fs.readFileSync('app/app.js', 'utf8');

if (!html.includes('QA Git Demo')) {
  console.error('Test failed: page title missing');
  process.exit(1);
}
if (!js.includes('UI smoke check passed')) {
  console.error('Test failed: success text missing');
  process.exit(1);
}
console.log('Tests passed');
