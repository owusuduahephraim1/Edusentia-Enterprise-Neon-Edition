#!/usr/bin/env bash
# Manually authorized, QA-only wrapper for the certified template installer.
set -euo pipefail

: "${BOOTSTRAP_DATABASE_URL:?Enter the direct QA Neon edusentia_owner URL privately}"
: "${EDUSENTIA_QA_PROJECT:?QA project must be explicit}"
: "${EDUSENTIA_QA_BRANCH:?QA branch must be explicit}"

if [[ "${QA_TENANT_TEMPLATE_INSTALL_APPROVED:-}" != "QA_ONLY_INSTALL_EDUSENTIA_TENANT_TEMPLATE" ]]; then
  echo "QA installer blocked: explicit QA_TENANT_TEMPLATE_INSTALL_APPROVED authorization missing." >&2
  exit 3
fi
if [[ "${TENANT_TEMPLATE_DATABASE:-edusentia_tenant_template}" != "edusentia_tenant_template" ]]; then
  echo "QA installer blocked: template name must be edusentia_tenant_template." >&2
  exit 3
fi
for program in node psql bash; do
  if ! command -v "$program" >/dev/null; then
    echo "QA installer blocked: $program is unavailable." >&2
    exit 3
  fi
done
if [[ ! -f "database/tenant-template/install.sh" || ! -f "scripts/qa-tenant-template-preflight.mjs" ]]; then
  echo "QA installer blocked: run from the checked-out repository root." >&2
  exit 3
fi

node scripts/qa-tenant-template-preflight.mjs --pre
echo "Starting explicitly approved synthetic QA-only template installation."
if ! bash database/tenant-template/install.sh; then
  echo "QA tenant-template installation failed. Do not retry automatically; inspect and relock the QA-only template." >&2
  exit 1
fi
node scripts/qa-tenant-template-preflight.mjs --post
echo "QA tenant template installed and catalogue lock checked. Provisioner secret remains separately gated."
