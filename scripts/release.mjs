// Numéro de version, version précédente et publication des installateurs.
//   node scripts/release.mjs plan                  numéro de la prochaine version
//   node scripts/release.mjs previous <dossier> [version à ignorer]   installateur que les utilisateurs ont déjà
//   node scripts/release.mjs publish <dossier> <version>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const parse = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number), cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
export const bump = v => { const [a, b, c] = parse(v); return `${a}.${b}.${c + 1}`; };
/** Plus haute version publiée + 1, sauf si package.json demande déjà un numéro plus élevé (1.1.0, 2.0.0…). */
export function nextVersion(wanted, published) {
  const top = published.map(parse).filter(Boolean).sort(cmp).at(-1); if (!parse(wanted)) throw new Error(`Version invalide dans package.json : ${wanted}`);
  return !top || cmp(parse(wanted), top) > 0 ? wanted : bump(top.join('.'));
}
/** Contrôle que latest.yml décrit bien l'installateur qui a été essayé. */
export function checkFiles(dir, version) {
  const exe = `Agent-MKDD-Installation-${version}.exe`, files = [exe, exe + '.blockmap', 'latest.yml']; for (const f of files) if (!existsSync(path.join(dir, f))) throw new Error(`Fichier manquant : ${f}`);
  const yml = readFileSync(path.join(dir, 'latest.yml'), 'utf8'), sha = createHash('sha512').update(readFileSync(path.join(dir, exe))).digest('base64');
  if (!yml.includes(`version: ${version}\n`) || !yml.includes(exe) || !yml.includes(sha)) throw new Error('latest.yml ne correspond pas à l’installateur.'); return { files: files.map(f => path.join(dir, f)), sha };
}
/** Installateur 1.0.0 remis à l'utilisateur avant la première publication. */
const FIRST = { run: '51290202534', repo: 'fideliashadyy17-gif/Sofware' };

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd, dir, arg] = process.argv.slice(2), yml = readFileSync('electron-builder.yml', 'utf8'), repo = `${/owner: ([\w.-]+)/.exec(yml)[1]}/${/repo: ([\w.-]+)/.exec(yml)[1]}`;
  const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1e8 }).trim(), say = t => console.log(`::notice title=publication::${t}`);
  // Les brouillons ne comptent pas ; une version retirée garde son numéro, qui n'est jamais réutilisé.
  const list = () => JSON.parse(gh('api', `repos/${repo}/releases?per_page=100`)).filter(r => !r.draft && parse(r.tag_name)).map(r => ({ tagName: r.tag_name, isPrerelease: r.prerelease }));
  if (cmd === 'plan') { const v = nextVersion(JSON.parse(readFileSync('package.json', 'utf8')).version, list().map(r => r.tagName)); say(`prochaine version : ${v} (dépôt des installateurs : ${repo})`); appendFileSync(process.env.GITHUB_OUTPUT ?? '/dev/stdout', `numero=${v}\nsuivant=${bump(v)}\ndepot=${repo}\n`); }
  else if (cmd === 'previous') {
    mkdirSync(dir, { recursive: true }); const last = list().filter(r => !r.isPrerelease && r.tagName !== `v${arg}`).map(r => r.tagName).sort((a, b) => cmp(parse(a), parse(b))).at(-1);
    if (last) gh('release', 'download', last, '--repo', repo, '--pattern', '*.exe', '--dir', dir); else gh('run', 'download', FIRST.run, '--repo', FIRST.repo, '--name', 'Agent-Studio-Installation', '--dir', dir);
    say(`version précédente : ${readdirSync(dir).find(f => f.endsWith('.exe'))} (${last ? 'publiée' : 'première remise, avant publication'})`);
  } else if (cmd === 'publish') {
    const { files, sha } = checkFiles(dir, arg), tag = `v${arg}`; if (list().some(r => r.tagName === tag)) throw new Error(`La version ${arg} est déjà publiée.`);
    // Brouillon d'abord : personne ne voit la version tant que tous les fichiers ne sont pas envoyés.
    try { gh('release', 'delete', tag, '--repo', repo, '--yes'); } catch { /* aucun brouillon laissé par un essai précédent */ }
    const apk = path.join(dir, `Agent-MKDD-Android-${arg}.apk`), phone = existsSync(apk); if (phone) files.push(apk); else say('version Android absente : la clé de signature n’est pas dans les secrets.');
    const same = repo === process.env.GITHUB_REPOSITORY; gh('release', 'create', tag, ...files, '--repo', repo, '--draft', '--title', `Agent MKDD ${arg}`, ...(same ? ['--target', process.env.GITHUB_SHA] : []), '--notes', `Installez le fichier .exe, ou acceptez la mise à jour proposée dans l’application. Vos données et vos clés sont conservées.${phone ? '\n\nAndroid 8 ou plus récent : installez le fichier .apk.' : ''}`); gh('release', 'edit', tag, '--repo', repo, '--draft=false', '--latest');
    for (let i = 0; ; i++) { const t = await fetch(`https://github.com/${repo}/releases/latest/download/latest.yml`).then(r => r.text()).catch(() => ''); if (t.includes(sha)) break; if (i > 11) throw new Error('La version publiée n’est pas lisible publiquement.'); await new Promise(r => setTimeout(r, 5000)); }
    say(`version ${arg} publiée : https://github.com/${repo}/releases/tag/${tag}`);
  } else throw new Error('Commande inconnue.');
}
