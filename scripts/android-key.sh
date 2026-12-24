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
rm -f "$1" "$1.mot"; echo "::notice title=forme::$D"; echo "::error title=cle-android::Le secret ANDROID_SIGNATURE n’est pas la clé entière : ${#S} caractères, $W. Attendu : tout le contenu de cle-signature-agent-mkdd.txt."; exit 1
