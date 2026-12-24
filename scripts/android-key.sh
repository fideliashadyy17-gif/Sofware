#!/usr/bin/env bash
# Clé de signature Android (EC P-256), calculée à partir des 40 premiers caractères du secret ANDROID_SIGNATURE (160 bits au hasard).
# Seul ce code est secret et à sauvegarder : la suite du fichier donné à l'utilisateur n'est plus utilisée, car trop longue à copier sans erreur.
# android/certificat.pem est public : s'il ne correspond pas à la clé calculée, le secret n'est pas le bon et rien n'est signé.
# Usage : SIGNATURE=… android-key.sh <clé.p12> ; le mot de passe du fichier, tiré au hasard, est écrit dans <clé.p12>.mot.
set -u; umask 077; C=$(dirname "$0")/../android/certificat.pem; S=$(printf %s "${SIGNATURE:-}" | tr -d '[:space:]')
M=$(printf %s "$S" | grep -oE '(^|[^0-9a-f])[0-9a-f]{40}(:|$)' | head -1 | grep -oE '[0-9a-f]{40}'); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
if [ -n "$M" ]; then
  echo "::add-mask::$M"
  GRAINE=$M python3 -c "
import os, hashlib, sys
n = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
d = int.from_bytes(hashlib.sha512(b'agent-mkdd signature android v1:' + os.environ['GRAINE'].encode()).digest(), 'big') % (n - 1) + 1
b = bytes.fromhex('020101' + '0420') + d.to_bytes(32, 'big') + bytes.fromhex('a00a06082a8648ce3d030107')
sys.stdout.buffer.write(bytes([0x30, len(b)]) + b)" > "$T/k.der" && openssl ec -inform DER -in "$T/k.der" -out "$T/k.pem" 2> /dev/null
  if [ "${2:-}" = certificat ]; then openssl req -x509 -new -key "$T/k.pem" -sha256 -days 18250 -subj '/CN=Agent MKDD' -out "$C"; fi
  openssl rand -hex 16 > "$1.mot"; echo "::add-mask::$(cat "$1.mot")"
  if openssl pkcs12 -export -name agent-mkdd -inkey "$T/k.pem" -in "$C" -out "$1" -passout "file:$1.mot" 2> /dev/null; then echo "::notice title=cle-android::clé correcte, empreinte $(openssl x509 -in "$C" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d :)"; exit 0; fi
fi
rm -f "$1" "$1.mot"; echo "::error title=cle-android::Le secret ANDROID_SIGNATURE n’est pas le bon (${#S} caractères). Attendu : le contenu de cle-signature-agent-mkdd.txt, ou ses 40 premiers caractères."; exit 1
