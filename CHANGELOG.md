# Changelog

## 1.2.3

Security fixes for `sendpigeon dev`:

- Sandbox the HTML preview so email content can't run scripts or read other caught emails (reported by [kta1kri](https://github.com/kta1kri))
- Listen on loopback only by default. Docker/LAN use now needs `--host 0.0.0.0`
- Require `Content-Type: application/json` on `POST /v1/emails`
- Reject non-localhost `Host` headers unless `--host` is set

## 1.2.0

- Add `--track-opens` and `--track-clicks` flags to send command
- Display warnings in send output (e.g., if tracking disabled at org level)

## 1.1.2

- Make --from required in send command (matches API)

## 1.1.1

- Fix status command to handle unlimited email plans

## 1.1.0

- Add send, status, templates, logs, webhooks, domains commands

## 1.0.1

- Added test suite (22 tests) for storage and email parsing
- Added vitest configuration

## 1.0.0

- Initial release
- Local dev server for email testing
- Web UI for viewing caught emails
- HTTP API compatible with SendPigeon API
