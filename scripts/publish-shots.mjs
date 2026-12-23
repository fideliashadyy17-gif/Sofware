// Range les captures d'un essai dans les « checks » du commit, pour pouvoir les relire.
import { readdirSync, readFileSync } from 'node:fs';
const [dir, tag] = process.argv.slice(2), { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GH_TOKEN: tok } = process.env;
const log = [];
for (const f of readdirSync(dir).filter(f => f.endsWith('.jpg'))) { const all = readFileSync(`${dir}/${f}`).toString('base64'), parts = all.match(/[^]{1,60000}/g) ?? []; for (let i = 0; i < parts.length; i++) { const r = await fetch(`https://api.github.com/repos/${repo}/check-runs`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, accept: 'application/vnd.github+json' }, body: JSON.stringify({ name: `capture ${tag} ${f} #${i}`, head_sha: sha, status: 'completed', conclusion: 'neutral', output: { title: f, summary: 'Capture d’essai (base64).', text: parts[i] } }) }); log.push(`${f}#${i}:${r.status}${r.ok ? '' : ' ' + (await r.text()).slice(0, 200)}`); } }
console.log(`::notice title=captures::${log.join(' ; ')}`);
