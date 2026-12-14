import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Cannot identify the static build revision');
writeFileSync('dist/build-info.json', JSON.stringify({ commit, workbench: './', arena: './arena/' }) + '\n');
writeFileSync('dist/.nojekyll', '');
