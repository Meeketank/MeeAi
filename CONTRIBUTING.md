# Contributing to MeeAi

Thanks for helping.

## Report a problem
Open an issue with what you said or typed, what MeeAi did, what you expected, and your Windows version. Remove anything private from screenshots and logs.

## Change the code
1. Fork the repository and make a branch.
2. `npm ci`, then `npm run dev` for the interface with a pretend PC, or `npx tauri dev` on Windows.
3. Keep the change small and add a test.
4. Run `npm run typecheck`, `npm test` and, on Windows, `cargo test --manifest-path src-tauri/Cargo.toml`.
5. Open a pull request.

## Rules
- Safety checks may get stricter, never optional.
- Models stay on the user's PC. No analytics.
- No secrets in code, tests or history.
