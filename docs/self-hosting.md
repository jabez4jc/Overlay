# Self-hosting

To install Overlay, see [Host It Yourself](../README.md#host-it-yourself) in the README.

## Security

- A session ID is not a password. Anyone who can open your server and knows an ID can control that session, unless it is locked with a PIN.
- For a private server, use a trusted network or put Overlay behind a reverse proxy that asks for a sign-in.
- On an internet-facing server, set `LYRICS_INTEGRATION=0`. Otherwise people using the Lyrics tab can make your server connect to an address they enter. The Lyrics Bridge app still works.

## Stored sessions

Settings, presets, PINs and bridge keys are files in `data/sessions`, or in `SESSION_DATA_DIR` if you set it. Keep that folder on persistent storage and back it up. In Docker and Coolify, mount `/app/data/sessions`.

**The server deletes sessions nobody uses:** after 14 days, or after 60 days if the session has a PIN. An open control page, output or bridge counts as use.

A graphic that is on air is not put back on air after a restart.

**Forgotten PIN:** stop Overlay, delete that session's entry from `session-locks.store` in the data folder, and start Overlay again.

## Settings

Set these as environment variables.

| Name | Default | Use |
|---|---|---|
| `PORT` | `3333` | Port the server listens on |
| `SESSION_DATA_DIR` | `data/sessions` | Where sessions are stored |
| `LYRICS_INTEGRATION` | on | `0` stops the server connecting to lyrics apps itself |
| `GITHUB_FEEDBACK_TOKEN` | none | Turns on the feedback form (see below) |
| `GITHUB_FEEDBACK_REPO` | `jabez4jc/Overlay` | Repository that receives the reports |
| `GITHUB_FEEDBACK_BRANCH` | `feedback-uploads` | Branch that stores report screenshots |
| `ATEM_PNG_SESSIONS` | none | Session IDs, separated by commas, whose lower third is also available as an image at `/atem-live/<session>.png` without a bridge |

## ATEM stills

The server draws ATEM stills with Chromium. The Docker image and the Ubuntu installer set it up for you.

With the Node.js install, `npm ci` downloads Chromium for the user who runs it, so start Overlay as the same user. On Ubuntu or Debian, also install the system libraries Chromium needs:

```bash
npx playwright install-deps chromium
```

## Updating

- **Docker:** pull the new code, build the image again and replace the container. The `overlay-data` volume keeps your sessions.
- **Ubuntu:**

  ```bash
  cd /opt/overlay
  sudo -u overlay -H git pull --ff-only
  sudo -u overlay -H npm ci
  sudo systemctl restart overlay
  ```

If you used the Ubuntu installer before 24 December 2026, run it again once. It moves the server to Node.js 24 and adds what ATEM stills need. Your sessions are kept.

On Ubuntu, `journalctl -u overlay -f` shows the server log.

## Feedback form

The home page has a form that files bug reports and ideas as GitHub issues. Without a token, it sends people to GitHub instead.

To turn it on, set `GITHUB_FEEDBACK_TOKEN` to a fine-grained personal access token for your repository, with **Issues** and **Contents** both set to read and write. Set `GITHUB_FEEDBACK_REPO` to that repository. Keep the token in your server's secrets, never in the code.

Screenshots are saved to the `feedback-uploads` branch, because GitHub's API can't attach files to issues. Each address can send 5 reports an hour, and the whole server 30.
