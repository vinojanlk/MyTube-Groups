# Security Policy

## 🔐 Supported versions

| Version | Supported |
|---------|-----------|
| Current (`fix/mv3-runtime-errors`) | ✅ |
| Earlier MyTube-Groups releases | ❌ |

## 🐞 Reporting a vulnerability

Please disclose security vulnerabilities responsibly. Do not file public issues for security bugs.

Contact the maintainer (VINOJAN) through GitHub or the repository contact method. Include:
- A description of the issue and affected component.
- Steps to reproduce.
- Potential impact and suggested fix.

## 🛡️ Security practices

- **API keys:** Users supply their own Gemini API key. Keys are stored in local extension storage only. Keys are never logged, never sent to content scripts, never included in backups, and never committed to the repository.
- **Consent:** No channel metadata is sent to Gemini without explicit user consent in the AI Intelligence Center.
- **Local fallback:** A rule-based categorization fallback works without any API key or network call.
- **Storage key:** `myTubeGroupsData` is preserved across renames; existing user data is never migrated or lost.
- **No automatic discovery:** Manual sync only; no background tab orchestration that could expose browsing data.

## ✍️ Disclosure

We will acknowledge receipt within 5 business days and provide a timeline for remediation. Public disclosure follows after a fix is released.