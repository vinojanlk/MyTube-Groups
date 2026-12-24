# Contributing to TubeNexus AI

Thank you for considering a contribution to TubeNexus AI! This guide covers how to get started.

## 🛠️ Setup

1. Fork the repository and create a branch from `fix/mv3-runtime-errors`.
2. Clone your fork:

   ```bash
   git clone https://github.com/<your-username>/MyTube-Groups.git
   cd MyTube-Groups
   ```

3. Install Node.js (v18+ recommended) and Python 3.

## 🧪 Running tests

Run the full regression suite before submitting changes:

```bash
node --test tests/*.test.js tests/*.test.mjs
```

All 136 tests must pass with 0 failures. Do not submit PRs that reduce test coverage.

## 📦 Building packages

Build Chrome and Firefox ZIPs:

```bash
python scripts/pack.py
```

Output: `mytube-groups-chrome.zip` and `mytube-groups-firefox.zip`.

## 📝 Code style

- All source `.js` files use **CRLF** line endings. Use Python read/replace/write for edits (do not use tools that normalize to LF).
- No inline scripts or inline event handlers in `dashboard.html`.
- Keep AI keys out of logs, content scripts, and backups.
- Do not commit API keys or secrets.

## 🔀 Pull request process

1. Open a PR against `fix/mv3-runtime-errors` (not `main`).
2. Include a clear description of the change and why.
3. Ensure all tests pass and packages build.
4. A maintainer will review and merge.

## 🚫 What not to contribute

- Automatic subscription page discovery (rejected; manual sync is final).
- Selenium-based tests.
- Proprietary code or protected assets.
- Hardcoded Gemini model names (models are fetched dynamically).
- API keys or secrets of any kind.

## 📄 Code of conduct

Be respectful and constructive. Harassment of any kind is not tolerated.