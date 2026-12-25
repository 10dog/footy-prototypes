// Builds all four prototypes into dist/footy-prototypes/.
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/footy-prototypes', { recursive: true });
cpSync('index.html', 'dist/footy-prototypes/index.html');
for (const dir of ['footy-autobattler', 'footy-grid-tactics', 'footy-aim-pass', 'footy-simultaneous']) {
  const run = cmd => execSync(cmd, { cwd: dir, stdio: 'inherit' });
  run('npm ci');
  run(`npx vite build --base=/footy-prototypes/${dir}/`);
  cpSync(`${dir}/dist`, `dist/footy-prototypes/${dir}`, { recursive: true });
}
