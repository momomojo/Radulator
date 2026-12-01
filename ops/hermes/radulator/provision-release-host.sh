#!/bin/bash
# Install one reviewed controller revision on the Mac mini. Run as a maintainer.
normalize_judge_map() (
  local revision=$1
  shift
  cd "$revision" || return 1
  # Import the pinned module as a library. Passing its filename to node -e as
  # argv[1] would also dispatch the module's release CLI.
  "$@" /usr/bin/env -i PATH=/usr/bin:/bin "$revision/bin/node" --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { publicJudgeMap } from "./ops/hermes/radulator/release-app.mjs";
    process.stdout.write(publicJudgeMap(readFileSync(0)));
  '
)

if [[ ${BASH_SOURCE[0]} != "$0" ]]; then return 0; fi
set -euo pipefail
set -E
trap 'printf "Release host setup stopped at line %s (exit %s).\n" "$LINENO" "$?" >&2' ERR
umask 022
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
if [[ $(uname -s) != Darwin || $EUID != 0 || ( $# -lt 1 || $# -gt 2 ) || ! $1 =~ ^[0-9a-f]{40}$ ]]; then
  echo "Usage on macOS: sudo /bin/bash provision-release-host.sh REVIEWED_COMMIT_SHA [ENCRYPTED_PKCS8_FILE]" >&2
  exit 2
fi
revision=$1
encrypted_key=${2:-}
base=/Library/RadulatorRelease
account=_radrelease
node_version=24.22.3
node_pkg_digest=0924690f44874cd8eff3ea0d436564c006fba207a76b567d6d4f3dbfdba9fd04
source_url=https://github.com/momomojo/Radulator.git
require_empty_find() {
  local matches
  matches=$(find "$@") || return 1
  test -z "$matches"
}
tmp=$(mktemp -d /private/tmp/radulator-release.XXXXXXXX)
trap '/bin/rm -r "$tmp"' EXIT
chmod 700 "$tmp"
cd "$tmp"

# All downloads and extracted files remain in a new root-owned directory until verified.
env -i PATH="$PATH" HOME="$tmp" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
  git init --quiet --bare objects
env -i PATH="$PATH" HOME="$tmp" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
  git -C objects fetch --quiet --no-tags --depth=1 "$source_url" "$revision"
test "$(git -C objects rev-parse 'FETCH_HEAD^{commit}')" = "$revision"
mkdir controller
git -C objects archive "$revision" scripts ops/hermes/radulator | tar -xf - -C controller
require_empty_find controller ! -type f ! -type d -print
test -f controller/ops/hermes/radulator/release-app.mjs
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  "https://nodejs.org/dist/v${node_version}/node-v${node_version}.pkg" --output node.pkg
printf '%s  node.pkg\n' "$node_pkg_digest" | shasum -a 256 -c -
pkgutil --check-signature node.pkg > signature.txt
grep -Fq 'Developer ID Installer: Node.js Foundation (HX7739G8FX)' signature.txt
pkgutil --expand-full node.pkg expanded
mkdir controller/bin
install -m 0555 "expanded/node-v${node_version}.pkg/Payload/usr/local/bin/node" controller/bin/node
test "$(controller/bin/node --version)" = "v${node_version}"

if ! dscl . -read "/Users/$account" >/dev/null 2>&1; then
  uid=
  for n in {400..439}; do
    if [[ -z $(dscl . -search /Users UniqueID "$n") ]]; then uid=$n; break; fi
  done
  [[ -n $uid ]] || { echo "No free service UID in 400–439." >&2; exit 1; }
  dscl . -create "/Users/$account" UniqueID "$uid"
  dscl . -create "/Users/$account" PrimaryGroupID 1
  dscl . -create "/Users/$account" NFSHomeDirectory /var/empty
  dscl . -create "/Users/$account" UserShell /usr/bin/false
  dscl . -create "/Users/$account" IsHidden 1
  dscl . -create "/Users/$account" Password '*'
fi
verify_service_account() {
  local account=$1 uid=$2 record owners groups
  record=$(dscl -plist . -read "/Users/$account" UserShell NFSHomeDirectory IsHidden) || return 1
  test "$(plutil -extract 'dsAttrTypeStandard:UserShell.0' raw -o - - <<< "$record")" = /usr/bin/false || return 1
  test "$(plutil -extract 'dsAttrTypeStandard:NFSHomeDirectory.0' raw -o - - <<< "$record")" = /var/empty || return 1
  test "$(plutil -extract 'dsAttrTypeNative:IsHidden.0' raw -o - - <<< "$record")" = 1 || return 1
  test "$(id -g "$account")" = 1 || return 1
  owners=$(dscl . -list /Users UniqueID | awk -v uid="$uid" '$2 == uid {print $1}') || return 1
  [[ $uid -ge 400 && $uid -le 439 && $owners = "$account" ]] || return 1
  groups=$(id -Gn "$account") || return 1
  case " $groups " in *" admin "*|*" wheel "*) return 1 ;; esac
}
uid=$(id -u "$account")
verify_service_account "$account" "$uid"

# Validate existing components before creating children. An ACL can grant write
# access even if the POSIX mode is 0755. Never follow an existing symbolic link.
trusted_directory() {
  [[ -d $1 && ! -L $1 && $(stat -f '%u:%g:%Lp' "$1") = 0:0:755 ]] || return 1
  require_empty_find "$1" -maxdepth 0 -acl
}
trusted_directory /Library
for dir in "$base" "$base/revisions" "$base/config"; do
  if [[ ! -e $dir && ! -L $dir ]]; then install -d -o root -g wheel -m 0755 "$dir"; fi
  trusted_directory "$dir"
done
lock="$base/revisions/.provision-lock"
mkdir -m 0700 "$lock" || { echo "Another provisioning session holds $lock." >&2; exit 1; }
trap '/bin/rm -r "$tmp"; rmdir "$lock"' EXIT
dest="$base/revisions/$revision"
staging=$(mktemp -d "$base/revisions/.stage.XXXXXXXX")
trap '/bin/rm -rf "$tmp" "$staging"; rmdir "$lock"' EXIT
cp -R controller/. "$staging/"
chown -R root:wheel "$staging"
chmod -R a+rX,go-w "$staging"
chmod 0755 "$staging"
# mtree compares directory entries, modes, owners, link counts and every file
# digest with a fresh reconstruction of the pinned public code and signed Node.
mtree -c -p "$staging" -k 'type,uid,gid,mode,nlink,sha256digest' > "$tmp/expected"
verify_tree() {
  trusted_directory "$1" || return 1
  require_empty_find "$1" -acl -print || return 1
  require_empty_find "$1" ! -type f ! -type d -print || return 1
  mtree -p "$1" -f "$tmp/expected"
}
if [[ -e $dest || -L $dest ]]; then
  verify_tree "$dest"
else
  verify_tree "$staging"
  mv "$staging" "$dest"
fi
cd /
for keys in /Users/agent/.hermes/{profiles/radulator/,}keys/radulator-clinical; do
  test -d "$keys"
  if sudo -u "$account" test -x "$keys"; then echo "Judge keys accessible to release account." >&2; exit 1; fi
done
# Import only the independently pinned public map. The reader has judge-level
# file access, and the normalizer has only the release account's privileges.
sudo -u agent /bin/cat /Users/agent/.hermes/profiles/radulator/keys/radulator-clinical/public-keys.json |
  normalize_judge_map "$dest" sudo -u "$account" > "$tmp/judges.json"
install -m 0444 -o root -g wheel "$tmp/judges.json" "$base/config/judge-public-keys.json"

# The desktop encrypts the GitHub download before transfer. Only the operator
# enters the passphrase, directly in OpenSSL's TTY. Plaintext stays private.
key="$base/config/app.pem"
if [[ -n $encrypted_key ]]; then
  [[ $encrypted_key = /* && ! -e $key && ! -L $key ]] || {
    echo "App key import requires an absolute input path and an empty key slot." >&2; exit 1;
  }
  sudo -u agent /bin/cat "$encrypted_key" > "$tmp/encrypted.pem"
  openssl pkcs8 -in "$tmp/encrypted.pem" -out "$tmp/app.pem"
  chmod 0600 "$tmp/app.pem"
  openssl rsa -in "$tmp/app.pem" -check -noout >/dev/null
  install -m 0400 -o "$account" -g daemon "$tmp/app.pem" "$key"
fi
if [[ -e $key || -L $key ]]; then
  [[ -f $key && ! -L $key && $(stat -f '%u:%Lp:%l' "$key") = "$uid:400:1" ]] || {
    echo "Unexpected App key type, owner, mode or link count." >&2; exit 1;
  }
  require_empty_find "$key" -acl
  if sudo -u agent test -r "$key"; then echo "App key accessible to Hermes." >&2; exit 1; fi
  sudo -u "$account" test -r "$key"
fi
sudo -u "$account" /usr/bin/env -i PATH="$PATH" "$dest/bin/node" --check "$dest/ops/hermes/radulator/release-app.mjs"
printf 'Staged reviewed revision %s for %s in %s\n' "$revision" "$account" "$dest"
