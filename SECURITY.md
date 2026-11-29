# Security Policy

## Supported versions

Auvyra is pre-release. Security fixes go to the latest commit on `main`.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting on the repository's **Security** tab. Include what you found, how to reproduce it and its potential impact. Maintainers will acknowledge reports as soon as they can and keep you informed.

## Security model

- Passwords are hashed with Argon2id.
- Sessions are opaque tokens stored only as SHA-256 digests, with idle and absolute limits.
- Authorization is enforced on the server for every protected action.
- Integration credentials are encrypted at rest with AES-256-GCM and never sent to the browser.
- Requests to administrator-configured AzuraCast URLs are protected against SSRF, including DNS rebinding and redirects.
- Rich text is sanitized when saved and again when rendered.
- Logs and errors must not contain API keys, passwords or database credentials.

## Known limitations

- Rate limiting is per process, so multi-replica deployments get a proportionally higher limit.
- Contact form rate limits are per visitor only with `TRUST_PROXY` enabled. Otherwise all visitors share one looser limit.
- A visitor's address is read from the end of `X-Forwarded-For`, where your proxy wrote it. With more than one proxy in front of Auvyra, set `TRUSTED_PROXY_HOPS`, or every visitor is counted as the proxy nearest Auvyra.
- The contact form relies on a honeypot and rate limits, not a CAPTCHA.
- Security headers include a Content Security Policy that restricts framing, base URLs, plugins and form targets, but not scripts.
