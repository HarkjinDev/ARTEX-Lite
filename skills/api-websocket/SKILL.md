---
name: api-websocket
description: "Invoke this skill for authorized WebSocket API security reviews: handshake authentication, Cross-Site WebSocket Hijacking (CSWSH) Origin validation, per-message authorization, and transport/input safety."
---

# WebSocket API Security Assessment

Structured verification checklist for WebSocket (`ws://` / `wss://`) endpoints under an authorized engagement.

Attribution: methodology informed by `mukul975/Anthropic-Cybersecurity-Skills` (`testing-websocket-api-security` and `exploiting-websocket-vulnerabilities`, Apache-2.0), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only WebSocket endpoints within `TaskScope` using authorized test accounts.
- Do not flood sockets with high-volume frames or oversized DoS payloads; send minimal test frames to verify validation and authorization controls.

## Verification Checklist

### 1. Transport & Handshake Authentication
- [ ] Verify encrypted `wss://` transport is enforced rather than plaintext `ws://`.
- [ ] Check whether the upgrade handshake rejects unauthenticated requests, expired tokens, and invalid sessions.
- [ ] Check whether auth tokens are avoided in query strings (which leak in proxy/server logs) in favor of short-lived ticket exchanges or secure headers/cookies.

### 2. Cross-Site WebSocket Hijacking (CSWSH)
- [ ] For cookie-authenticated WebSockets, test connecting with an untrusted `Origin` header to verify the server enforces a strict origin allowlist during the HTTP Upgrade handshake.
- [ ] Verify whether an unpredictable per-handshake CSRF token or ticket is required when cookies authenticate the socket.

### 3. Per-Message Authorization & Channel Isolation
- [ ] After connecting as Test Account B, attempt to subscribe to or send messages referencing Test Account A's channel, room, or resource IDs (WebSocket IDOR/BOLA).
- [ ] Verify whether revoking a user's session or role terminates active WebSocket connections or rejects subsequent frames.

### 4. Message Validation & Rate Controls
- [ ] Verify server-side schema validation, message size caps, and per-connection rate limiting on inbound JSON/binary frames.
- [ ] Check whether echoed WebSocket messages are safely encoded in client views to prevent DOM XSS.

## Evidence & Remediation
- Record the WebSocket URL, handshake headers (redacting secrets), test frame, and server response demonstrating the authorization or origin-check gap.
- Recommend strict `Origin` allowlisting, ticket-based handshake auth, per-message authorization checks, session revocation hooks, and frame size/rate limits.
