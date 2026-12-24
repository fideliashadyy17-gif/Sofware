#!/usr/bin/env bash
# Lit la clé de signature Android dans la variable SIGNATURE (« motdepasse:base64 ») et vérifie qu'elle s'ouvre.
# Écrit la clé dans $1 et son mot de passe dans $1.mot. N'affiche jamais ni l'un ni l'autre, seulement une longueur.
set -u; umask 077; S=$(printf %s "${SIGNATURE:-}" | tr -d '[:space:]'); echo "::add-mask::$S"
# Le bloc utile, même collé avec autre chose autour.
G=$(printf %s "$S" | grep -oE '[0-9a-f]{40}:MII[A-Za-z0-9+/]+=*' | head -1); [ -n "$G" ] && S=$G
M=${S%%:*}; echo "::add-mask::$M"; printf %s "${S#*:}" | base64 -d > "$1" 2> /dev/null; printf %s "$M" > "$1.mot"
if [ "$S" != "$M" ] && openssl pkcs12 -in "$1" -passin "file:$1.mot" -nodes -out /dev/null 2> /dev/null; then
  echo "::notice title=cle-android::clé lisible, empreinte $(openssl pkcs12 -in "$1" -passin "file:$1.mot" -nokeys 2> /dev/null | openssl x509 -noout -fingerprint -sha256 | cut -d= -f2 | tr -d :)"; exit 0
fi
case "$S" in *:*) W='avec son mot de passe, mais incomplète ou modifiée';; MII*) W='sans la première partie (le mot de passe et les deux-points)';; *) W='sans les deux-points : ce n’est pas le contenu du fichier entier';; esac
# Forme du texte collé, sans le contenu : longueur des lignes, place des deux-points et du début de la clé, signes étrangers.
D="lignes $(printf '%s\n' "$SIGNATURE" | awk '{printf "%d ", length($0)}' | head -c 120); deux-points en $(printf %s "$S" | grep -ob : | cut -d: -f1 | head -5 | tr '\n' ' '); MII en $(printf %s "$S" | grep -ob MII | cut -d: -f1 | head -3 | tr '\n' ' '); hexadécimal au début $(printf %s "$S" | grep -oE '^[0-9a-f]+' | tr -d '\n' | wc -c); signes étrangers $(printf %s "$S" | tr -d 'A-Za-z0-9+/=:' | wc -m)"
E=$(K="$S" P=a99ca85d,aa00108b,5ba30d8b,f38122e9,68312483,7e5d2a27,16a6b906,534e3ab4,efc316d6,583baa79,c54033ab,76f859cd,24718bde,fa8014e4,9a2bb791,dd4e9b43,cbd0596b,c1e7b3de,cb5414c1,0a1c97c5,6e33ace5,a9d1db96,b9ea2745,f05f5c18,852c0e87,65266ca1,b8e2035d,3215577b,7373b413,97d876fb,3559ad78,fe13fa0f,a8b90780,d7e94136,46e844ab,ab5f10f5,c48f4ec9,c8e4bdac,da98ac8d,ddb1b5da,d66bccb2,ca4339ef,467d7d67,7bb61444,adfc7d8a,650d5e12,1a00d60d,cb3083f7,dde39394,a0297561,894a8809,c005ffee,0efbabc8,c32d9d60,13d93118,2e94c2dd,5c7d321d,2bed08e8,bea9b96b,3afe0798,0c85ea08,6772ee85,135f0ca6,5088ffb7,69694b69,ffd66e81,3eadc8c8,92b63f03,5655da6a,6c88a3d9,d811813c,8584cddc F=95570de6,5fc924f0,26cf85df,839ac0c2,ad70c5d2,28afc967,1b37ed73,8348ba5a,b43ebadd,ac2000d1,5c818592,38e0f5e4,4d799c94,9b04b2ab,65db8873,ca0ffa38,f85591f3,f801f2fd,fa122286,88156ac7,eb0936e0,00eda688,b2f3e8d1,240955e8,34f12474,8a35af19,57584e6a,ff061ca4,19c9b5c5,a7d792ff,8d125b76,9c7f99e2,9a59fa5b,47ef8754,30637498,3dde1eee,848a7ce4,6e7c2463,6e0122ca,19ac10db,90ac7eb6,91123558,f1e8fe27,ae0a66ae,f2805768,95bf4d2b,3dbbf374,ee13350d,6712dfd6,8fb89590,c333b2e0,1b03027f,781fd020,c2dbdc52,d0908436,d4a6c19b,5b31253e,f19713c8,c2b1f296,07d20722,b4937c29,25d008b9,80e4a95d,3560a07f,94aae456,08f9510b,2f4a3432,159a64fc,616abec6,13cf9126,e36fdae4,7dd0fcf8 python3 -c "
import os,hashlib
k=os.environ['K'];h=lambda s:hashlib.sha256(s.encode()).hexdigest()[:8]
p=sum(1 for n,x in enumerate(os.environ['P'].split(',')) if h(k[:64*(n+1)])==x);f=sum(1 for n,x in enumerate(os.environ['F'].split(',')) if h(k[-64*(n+1):])==x)
print('début identique',p*64,'fin identique',f*64)"); D="$D; $E"
rm -f "$1" "$1.mot"; echo "::notice title=forme::$D"; echo "::error title=cle-android::Le secret ANDROID_SIGNATURE n’est pas la clé entière : ${#S} caractères, $W. Attendu : tout le contenu de cle-signature-agent-mkdd.txt."; exit 1
