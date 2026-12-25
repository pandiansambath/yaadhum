#!/usr/bin/env bash
# Puts Yaadhum on your AWS account, or updates it. Run it again any time: it only changes what is different.
#   ./deploy.sh          first time, or after any change
#   ./deploy.sh keys     type the YouTube and Cloudflare keys again
set -euo pipefail
cd "$(dirname "$0")"
REGION="${AWS_REGION:-ap-south-1}"; export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION" AWS_PAGER=""
TF_VERSION="1.14.9"; BIN="$HOME/.yaadhum/bin"; export PATH="$BIN:$PATH"
# The AWS plugin is about 800 MB and CloudShell keeps only 1 GB, so it lives in the temporary folder instead.
export TF_DATA_DIR="${TMPDIR:-/tmp}/yaadhum-terraform"
say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

say "1 of 4  Checking your AWS sign-in"
command -v aws >/dev/null || stop "the aws command is missing. Use AWS CloudShell, where it is already installed."
ACCOUNT=$(aws sts get-caller-identity --query Account --output text 2>/dev/null) || stop "AWS doesn't know who you are. Open CloudShell from the AWS console and run this there."
echo "Account ending ${ACCOUNT: -4}, region $REGION"

if ! command -v terraform >/dev/null; then
  say "Installing Terraform $TF_VERSION in your home folder"
  case "$(uname -s)-$(uname -m)" in Linux-x86_64) P=linux_amd64;; Linux-aarch64) P=linux_arm64;; Darwin-arm64) P=darwin_arm64;; Darwin-x86_64) P=darwin_amd64;; *) stop "unknown computer type: $(uname -sm)";; esac
  T=$(mktemp -d); U="https://releases.hashicorp.com/terraform/$TF_VERSION"; Z="terraform_${TF_VERSION}_$P.zip"
  curl -fsSL "$U/$Z" -o "$T/$Z"; curl -fsSL "$U/terraform_${TF_VERSION}_SHA256SUMS" -o "$T/sums"
  (cd "$T" && grep " $Z\$" sums | { sha256sum -c - 2>/dev/null || shasum -a 256 -c -; }) || stop "the Terraform download was damaged. Run this again."
  mkdir -p "$BIN"; unzip -qo "$T/$Z" terraform -d "$BIN"; rm -rf "$T"
fi

say "2 of 4  Keys"
have() { aws ssm get-parameter --name "/yaadhum/$1" --query Parameter.Name --output text >/dev/null 2>&1; }
# Values go through a private temporary file, so they never appear in the command list or the shell history.
keep() { local f; f=$(mktemp); chmod 600 "$f"; printf '%s' "$2" > "$f"; aws ssm put-parameter --name "/yaadhum/$1" --type SecureString --overwrite --value "file://$f" >/dev/null; rm -f "$f"; }
ask() { local v=""; while [ -z "$v" ]; do read -rsp "$1 (it stays hidden as you paste): " v; echo; v=$(printf '%s' "$v" | tr -d '[:space:]'); done; REPLY="$v"; }
if [ "${1:-}" = "keys" ] || ! have youtube_key; then
  ask "YouTube API key"; K="$REPLY"
  C=$(printf 'url = "https://www.googleapis.com/youtube/v3/videos?part=id&id=e-P5IFTqB98&key=%s"\n' "$K" | curl -s -o /dev/null -w '%{http_code}' -K -)
  [ "$C" = 200 ] || stop "YouTube refused that key (answer $C). Check that YouTube Data API v3 is enabled, then run this again."
  keep youtube_key "$K"; echo "YouTube key works and is saved."
fi
if [ "${1:-}" = "keys" ] || ! have cloudflare_token; then
  ask "Cloudflare Account ID"; A="$REPLY"; ask "Cloudflare API token"; K="$REPLY"
  C=$(printf 'url = "https://api.cloudflare.com/client/v4/accounts/%s/ai/v1/chat/completions"\nheader = "Authorization: Bearer %s"\nheader = "Content-Type: application/json"\ndata = "{\\"model\\":\\"@cf/google/gemma-4-26b-a4b-it\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Say OK\\"}],\\"max_completion_tokens\\":5}"\n' "$A" "$K" | curl -s -o /dev/null -w '%{http_code}' -K -)
  [ "$C" = 200 ] || stop "Cloudflare refused those (answer $C). Copy the Account ID and token again from Workers AI, Use REST API, then run this again."
  keep cloudflare_account "$A"; keep cloudflare_token "$K"; echo "Cloudflare works and is saved."
fi
have family_code || keep family_code "$(LC_ALL=C tr -dc 'a-hjkmnp-z2-9' </dev/urandom | head -c 20 || true)"
echo "All keys are in place."

say "3 of 4  Building (about a minute)"
[ -f release/Yaadhum.apk ] || stop "release/Yaadhum.apk is missing. Unzip the project again."
if [ ! -f infra/terraform.tfvars ]; then
  read -rp "Email for a warning if AWS ever charges anything (press Enter to skip): " MAIL
  { echo "region      = \"$REGION\""; echo "alert_email = \"$MAIL\""; } > infra/terraform.tfvars
fi
rm -rf infra/build && mkdir -p infra/build/server
cp server/handler.py server/download.html server/family.html app/src/main/assets/data.js infra/build/server/
base64 < release/Yaadhum.apk | tr -d '\n' > infra/build/server/apk.txt
# Terraform's memory of what it built is also kept in our own table, so CloudShell clearing its storage does no harm.
if [ ! -s infra/terraform.tfstate ]; then
  OLD=$(aws dynamodb get-item --table-name yaadhum --key '{"pk":{"S":"terraform"}}' --query Item.memory.S --output text 2>/dev/null || true)
  if [ -n "$OLD" ] && [ "$OLD" != None ]; then printf '%s' "$OLD" | base64 -d | gunzip > infra/terraform.tfstate; echo "Found your earlier setup. Updating it."; fi
fi
terraform -chdir=infra init -input=false -upgrade=false >/dev/null || stop "Terraform could not start. Check the internet connection and run this again."
terraform -chdir=infra apply -input=false -auto-approve
W=$(mktemp -d); printf '{"pk":{"S":"terraform"},"memory":{"S":"%s"}}' "$(gzip -c infra/terraform.tfstate | base64 | tr -d '\n')" > "$W/item"
aws dynamodb put-item --table-name yaadhum --item "file://$W/item" >/dev/null; rm -rf "$W"
URL=$(terraform -chdir=infra output -raw address); FN=$(terraform -chdir=infra output -raw function)

say "4 of 4  Collecting videos from your channels"
W=$(mktemp -d); printf '{"job":"refresh"}' > "$W/in"
if aws lambda invoke --function-name "$FN" --cli-read-timeout 90 --payload "fileb://$W/in" "$W/out" >/dev/null; then cat "$W/out"; echo; else echo "Skipped for now. It runs by itself every night."; fi
rm -rf "$W"
CODE=$(aws ssm get-parameter --name /yaadhum/family_code --with-decryption --query Parameter.Value --output text)
SETUP="yaadhum:$(printf '{"u":"%s","c":"%s"}' "$URL" "$CODE" | base64 | tr -d '\n=' | tr '+/' '-_')"

cat <<END

Done.

Download page (open on his phone):
  $URL

Setup code (paste in the app, under Settings). Treat it like a password:
  $SETUP

Family page:  $URL/family
Family code:  $CODE
END
