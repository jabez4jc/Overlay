#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root (example: curl ... | sudo bash)"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "This bootstrapper is intended for Ubuntu/Debian systems with apt-get."
  exit 1
fi

# Checked here too, so nothing is upgraded before the installer stops.
if ! { : </dev/tty; } 2>/dev/null; then
  echo "This installer asks for your domain and email, so it needs a terminal."
  echo "Log in to the server (with ssh, use ssh -t) and run the command there."
  exit 1
fi

REPO_URL="https://github.com/jabez4jc/Overlay"
BRANCH="main"
APP_DIR="/opt/overlay"

echo "=== Overlay Bootstrap Installer ==="
echo "This will update the server, install git/curl, clone/update the repo,"
echo "and launch scripts/install_ubuntu_server.sh"
echo
# Must stay in this script: with "curl ... | sudo bash" on Ubuntu 26.04, sudo keeps us in the background
# until this shell itself reads the terminal, and the installer's prompts would hang.
read -r -p "Press Enter to start, or Ctrl+C to cancel: " </dev/tty

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y git curl ca-certificates

if [[ -d "${APP_DIR}/.git" ]]; then
  # The installer gives the folder to the service user, and git refuses to run in another user's repo.
  APP_OWNER="$(stat -c %U "${APP_DIR}")"
  sudo -u "${APP_OWNER}" git -C "${APP_DIR}" fetch --all --tags
  sudo -u "${APP_OWNER}" git -C "${APP_DIR}" checkout "${BRANCH}"
  sudo -u "${APP_OWNER}" git -C "${APP_DIR}" pull --ff-only origin "${BRANCH}"
else
  rm -rf "${APP_DIR}"
  git clone --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
fi

cd "${APP_DIR}"
bash scripts/install_ubuntu_server.sh
