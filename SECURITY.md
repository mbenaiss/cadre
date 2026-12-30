# Security

## Report a problem

Please do not open a public issue. Use the **Security** tab of the repository, **Report a vulnerability**. Say what an
attacker can do and from where, how to reproduce it, and which version you tested. Only the latest version gets fixes.

## What is protected, and how

- **Home Assistant token.** Kept on the server, in `.env`. It is never sent to a screen nor written to the log.
- **Screens.** A 6-digit code, valid 15 minutes and refused after five errors, gives a screen its own token. That token
  only opens what the dashboard uses: `server/src/ha-allow.ts` lists the requests that reach Home Assistant.
- **iCloud.** The password is encrypted by the page, used once and never stored. The session is encrypted on disk with a
  key kept by the screen. Photos are copied without their metadata, location included.
- **Container.** Read-only, without any privilege, with one folder to write in.

## Known limits

- The server speaks plain HTTP on your home network: someone who can listen to that network can read the token of a
  screen. Never open the port to the internet. For access from outside, use a VPN or a proxy with HTTPS.
- Someone who holds a paired screen can use the lights, the music and everything the dashboard shows.
- The optional assistant can act on what Home Assistant exposes to it: expose only what you accept.
- Every screen shares the same token. To revoke it, delete `data/state/frame-token` and restart, then pair again.
