const fs = require('fs');
const content = fs.readFileSync('app/app.js', 'utf8');
if (!content.includes('addEventListener')) {
  console.error('Lint failed: addEventListener not found');
  process.exit(1);
}
console.log('Lint passed');
