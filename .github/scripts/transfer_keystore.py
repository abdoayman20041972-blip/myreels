#!/usr/bin/env python3
"""Transfer the Android signing keystore from the old Expo account to the new one.

Runs inside GitHub Actions. Tokens arrive via env vars:
  EXPO_OLD_TOKEN  - access token for the old account (glm5abdo)
  EXPO_NEW_TOKEN  - access token for the new account (abdo-ayman)

Prints ONLY non-secret facts (ids, fingerprints, lengths). Never prints
keystore bytes or passwords. Exits 0 when the original keystore is the
default build credential on the new project.
"""
import json
import os
import sys
import urllib.request

API = "https://api.expo.dev/graphql"
OLD_FULL = "@glm5abdo/my-reels-"
NEW_FULL = "@abdo-ayman/my-reels-"
PACKAGE = "com.abdo.myreels"

OLD_TOKEN = os.environ.get("EXPO_OLD_TOKEN")
NEW_TOKEN = os.environ.get("EXPO_NEW_TOKEN")
if not OLD_TOKEN or not NEW_TOKEN:
    sys.exit("missing EXPO_OLD_TOKEN / EXPO_NEW_TOKEN env vars")

EXPORT_Q = """
query($fullName: String!) {
  app {
    byFullName(fullName: $fullName) {
      androidAppCredentials {
        isLegacy
        androidAppBuildCredentialsList {
          isDefault
          androidKeystore {
            keystore
            keystorePassword
            keyAlias
            keyPassword
            sha256CertificateFingerprint
          }
        }
      }
    }
  }
}
"""

RESOLVE_NEW_Q = """
query($fullName: String!) {
  app {
    byFullName(fullName: $fullName) {
      id
      ownerAccount { id name }
      androidAppCredentials {
        id
        androidAppBuildCredentialsList { id name isDefault androidKeystore { id sha256CertificateFingerprint } }
      }
    }
  }
}
"""


def gql(token: str, query: str, variables: dict) -> dict:
    req = urllib.request.Request(
        API,
        method="POST",
        data=json.dumps({"query": query, "variables": variables}).encode(),
        headers={
            "Content-Type": "application/json",
            "User-Agent": "eas-cli/16.4.0",
            "Authorization": f"Bearer {token}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            body = json.loads(r.read())
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code}: {e.read().decode()[:400]}")
    if body.get("errors"):
        sys.exit("GraphQL errors: " + json.dumps(body["errors"])[:600])
    return body["data"]


# ---------- 1) export from the old account ----------
old_app = gql(OLD_TOKEN, EXPORT_Q, {"fullName": OLD_FULL})["app"]["byFullName"]
picked = None
for c in old_app.get("androidAppCredentials") or []:
    for bc in c.get("androidAppBuildCredentialsList") or []:
        ks = bc.get("androidKeystore")
        if ks and ks.get("keystore") and (picked is None or bc.get("isDefault")):
            picked = ks
if not picked:
    sys.exit("no keystore found on the old account credentials")
print("EXPORT_OK sha256:", picked.get("sha256CertificateFingerprint"),
      "alias:", picked["keyAlias"], "b64_len:", len(picked["keystore"]))

# ---------- 2) resolve the new app ----------
new_app = gql(NEW_TOKEN, RESOLVE_NEW_Q, {"fullName": NEW_FULL})["app"]["byFullName"]
if not new_app:
    sys.exit("new app not found")
app_id = new_app["id"]
account_id = new_app["ownerAccount"]["id"]
creds_list = new_app.get("androidAppCredentials") or []

# already transferred? (the DEFAULT keystore must match the original's sha256)
for c in creds_list:
    for bc in c.get("androidAppBuildCredentialsList") or []:
        ks = bc.get("androidKeystore") or {}
        if bc.get("isDefault") and ks.get("sha256CertificateFingerprint") == picked.get("sha256CertificateFingerprint"):
            print("ALREADY_DEFAULT build_credentials:", bc["name"],
                  "sha256:", ks.get("sha256CertificateFingerprint"))
            sys.exit(0)
print("default keystore differs from the original - importing original...")

# ---------- 3) create the keystore on the new account ----------
mk = """
mutation($input: AndroidKeystoreInput!, $accountId: ID!) {
  androidKeystore {
    createAndroidKeystore(androidKeystoreInput: $input, accountId: $accountId) {
      id
      sha256CertificateFingerprint
    }
  }
}
"""
ks_input = {
    "base64EncodedKeystore": picked["keystore"],
    "keystorePassword": picked["keystorePassword"],
    "keyAlias": picked["keyAlias"],
}
if picked.get("keyPassword"):
    ks_input["keyPassword"] = picked["keyPassword"]
ks = gql(NEW_TOKEN, mk, {"input": ks_input, "accountId": account_id})["androidKeystore"]["createAndroidKeystore"]
print("KEYSTORE_CREATED id:", ks["id"], "sha256:", ks["sha256CertificateFingerprint"])

# ---------- 4) app credentials: reuse or create ----------
cred_id = creds_list[0]["id"] if creds_list else None
if cred_id:
    print("APP_CREDENTIALS_REUSED id:", cred_id)
else:
    mc = """
    mutation($input: AndroidAppCredentialsInput!, $appId: ID!, $identifier: String!) {
      androidAppCredentials {
        createAndroidAppCredentials(
          androidAppCredentialsInput: $input
          appId: $appId
          applicationIdentifier: $identifier
        ) { id }
      }
    }
    """
    cred_id = gql(NEW_TOKEN, mc, {"input": {}, "appId": app_id, "identifier": PACKAGE})[
        "androidAppCredentials"]["createAndroidAppCredentials"]["id"]
    print("APP_CREDENTIALS_CREATED id:", cred_id)

# ---------- 5) default build credentials bound to the keystore ----------
mb = """
mutation($input: AndroidAppBuildCredentialsInput!, $androidAppCredentialsId: ID!) {
  androidAppBuildCredentials {
    createAndroidAppBuildCredentials(
      androidAppBuildCredentialsInput: $input
      androidAppCredentialsId: $androidAppCredentialsId
    ) { id name isDefault }
  }
}
"""
bc = gql(NEW_TOKEN, mb, {
    "input": {"name": "Build Credentials (transferred from glm5abdo)", "isDefault": True, "keystoreId": ks["id"]},
    "androidAppCredentialsId": cred_id,
})["androidAppBuildCredentials"]["createAndroidAppBuildCredentials"]
print("BUILD_CREDENTIALS_CREATED:", bc["name"], "isDefault:", bc["isDefault"])

sd = """
mutation($id: ID!, $isDefault: Boolean!) {
  androidAppBuildCredentials {
    setDefault(id: $id, isDefault: $isDefault) { id isDefault }
  }
}
"""
gql(NEW_TOKEN, sd, {"id": bc["id"], "isDefault": True})
print("SET_DEFAULT done")
print("TRANSFER_COMPLETE")
