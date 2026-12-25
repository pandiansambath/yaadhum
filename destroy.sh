#!/usr/bin/env bash
# Removes everything deploy.sh made, including his saved questions on AWS. The app on the phone keeps working without it.
set -euo pipefail
cd "$(dirname "$0")"
export AWS_REGION="${AWS_REGION:-ap-south-1}" AWS_PAGER=""
export AWS_DEFAULT_REGION="$AWS_REGION" PATH="$HOME/.yaadhum/bin:$PATH"
export TF_DATA_DIR="${TMPDIR:-/tmp}/yaadhum-terraform"
[ -s infra/terraform.tfstate ] || { echo "Run ./deploy.sh once first, so this copy knows what to remove."; exit 1; }
read -rp "This deletes the server and the saved questions for good. Type yaadhum to go ahead: " A
[ "$A" = yaadhum ] || { echo "Nothing was removed."; exit 1; }
mkdir -p infra/build/server && touch infra/build/server/handler.py
terraform -chdir=infra init -input=false >/dev/null
terraform -chdir=infra destroy -input=false -auto-approve
aws ssm delete-parameters --names /yaadhum/youtube_key /yaadhum/cloudflare_account /yaadhum/cloudflare_token /yaadhum/family_code >/dev/null
echo "Everything is gone from AWS."
