#!/usr/bin/env bash
set -euo pipefail

# Links Google Sign-In to the Cognito User Pool using free SSM Parameter Store SecureStrings.
# Prerequisites:
#   aws ssm put-parameter --profile dev --region us-east-1 \
#     --name /gcastill-apps/google-oauth/client-id --type String --value "<GOOGLE_CLIENT_ID>" --overwrite
#   aws ssm put-parameter --profile dev --region us-east-1 \
#     --name /gcastill-apps/google-oauth/client-secret --type SecureString --value "<GOOGLE_CLIENT_SECRET>" --overwrite

PROFILE="${AWS_PROFILE:-dev}"
REGION="${AWS_REGION:-us-east-1}"
STACK_NAME="AppsAuthStack"

get_output() {
  aws cloudformation describe-stacks \
    --profile "$PROFILE" --region "$REGION" \
    --stack-name "$STACK_NAME" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" \
    --output text
}

USER_POOL_ID="$(get_output UserPoolId)"
MOBILE_CLIENT_ID="$(get_output MobileClientId)"
WEB_CLIENT_ID="$(get_output WebClientId)"

GOOGLE_CLIENT_ID="$(aws ssm get-parameter \
  --profile "$PROFILE" --region "$REGION" \
  --name /gcastill-apps/google-oauth/client-id \
  --query 'Parameter.Value' --output text)"

GOOGLE_CLIENT_SECRET="$(aws ssm get-parameter \
  --profile "$PROFILE" --region "$REGION" \
  --name /gcastill-apps/google-oauth/client-secret \
  --with-decryption \
  --query 'Parameter.Value' --output text)"

echo "Linking Google IdP to User Pool ${USER_POOL_ID}..."

if aws cognito-idp describe-identity-provider \
  --profile "$PROFILE" --region "$REGION" \
  --user-pool-id "$USER_POOL_ID" \
  --provider-name Google >/dev/null 2>&1; then
  aws cognito-idp update-identity-provider \
    --profile "$PROFILE" --region "$REGION" \
    --user-pool-id "$USER_POOL_ID" \
    --provider-name Google \
    --provider-details "client_id=${GOOGLE_CLIENT_ID},client_secret=${GOOGLE_CLIENT_SECRET},authorize_scopes=openid email profile" \
    --attribute-mapping "email=email,name=name,username=sub" >/dev/null
  echo "Updated existing Google IdP."
else
  aws cognito-idp create-identity-provider \
    --profile "$PROFILE" --region "$REGION" \
    --user-pool-id "$USER_POOL_ID" \
    --provider-name Google \
    --provider-type Google \
    --provider-details "client_id=${GOOGLE_CLIENT_ID},client_secret=${GOOGLE_CLIENT_SECRET},authorize_scopes=openid email profile" \
    --attribute-mapping "email=email,name=name,username=sub" >/dev/null
  echo "Created Google IdP."
fi

# Safely read-modify-write each app client so no existing OAuth/token settings are wiped
enable_google_on_client() {
  local client_id="$1"
  local tmp_file
  tmp_file="$(mktemp)"
  aws cognito-idp describe-user-pool-client \
    --profile "$PROFILE" --region "$REGION" \
    --user-pool-id "$USER_POOL_ID" \
    --client-id "$client_id" \
    --query 'UserPoolClient' --output json \
    | node -e '
        const fs = require("fs");
        const cfg = JSON.parse(fs.readFileSync(0, "utf8"));
        delete cfg.ClientSecret;
        delete cfg.ClientType;
        delete cfg.CreationDate;
        delete cfg.LastModifiedDate;
        const providers = new Set(cfg.SupportedIdentityProviders || ["COGNITO"]);
        providers.add("Google");
        cfg.SupportedIdentityProviders = Array.from(providers);
        process.stdout.write(JSON.stringify(cfg));
      ' > "$tmp_file"

  aws cognito-idp update-user-pool-client \
    --profile "$PROFILE" --region "$REGION" \
    --cli-input-json "file://${tmp_file}" >/dev/null
  rm -f "$tmp_file"
  echo "Enabled Google sign-in on client ${client_id}."
}

enable_google_on_client "$MOBILE_CLIENT_ID"
enable_google_on_client "$WEB_CLIENT_ID"

echo "Done! Google Sign-In is now active on Cognito."
