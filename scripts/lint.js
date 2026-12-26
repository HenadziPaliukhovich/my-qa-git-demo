const fs = require('fs');
const { spawnSync } = require('child_process');

for (const dir of ['app', 'bin', 'scripts', 'tests']) {
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.js'))) {
    const { status } = spawnSync(process.execPath, ['--check', `${dir}/${file}`], { stdio: 'inherit' });
    if (status !== 0) {
      console.error(`Lint failed: syntax error in ${dir}/${file}`);
      process.exit(1);
    }
  }
}

const content = fs.readFileSync('app/app.js', 'utf8');
if (!content.includes('addEventListener')) {
  console.error('Lint failed: addEventListener not found');
  process.exit(1);
}
console.log('Lint passed');
