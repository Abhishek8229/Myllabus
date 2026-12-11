# Getting help

Myllabus is maintained by one person in their spare time. Using the right channel gets you an
answer faster and keeps the issue tracker useful for everyone.

## Where to go

| You want to | Go to |
| --- | --- |
| Ask how to install, configure or self-host Myllabus | [Discussions: Q&A][qa] |
| Suggest a feature or discuss an idea | [Discussions: Ideas][ideas] |
| Report a bug you can reproduce | [Open a bug report][new-issue] |
| Report a broken link, wrong source or mistake in a flagship course | [Open a course content report][new-issue] |
| Report a security vulnerability | Follow [SECURITY.md](SECURITY.md). Do not post it publicly |
| Ask for a source to be removed from courses | Email abhishek.tiwari1339@gmail.com with the subject `Content takedown` |
| Report a code of conduct problem | Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md#reporting-a-problem) |

## Before you ask

1. Read the [README](README.md), especially [Quickstart](README.md#quickstart),
   [Configuration](README.md#configuration) and [Self-hosting](README.md#self-hosting).
2. Check [`.env.example`](.env.example). It documents every environment variable and its default.
3. Run `pnpm check:keys` if a provider seems to fail. It probes each configured key and both data
   stores, and prints what failed.
4. Try `GENERATION_MODE=fixture` to tell configuration problems apart from code problems. Fixture
   mode needs no API keys.
5. Search [existing issues][issues] and [discussions][discussions], including closed ones.

## What to include

- Your operating system, Node.js version (`node --version`) and pnpm version (`pnpm --version`).
- The commit you are running (`git rev-parse --short HEAD`).
- Whether you use `GENERATION_MODE=live` or `fixture`, and which `LLM_PROVIDER`.
- The exact command, what you expected, what happened, and the relevant log lines.

Remove API keys, OAuth secrets, cookies and personal data from anything you paste.

## Response times

Questions and issues are usually answered within a week. Security reports and code of conduct
reports are handled first. There is no paid support.

[qa]: https://github.com/Abhishek8229/Myllabus/discussions/categories/q-a
[ideas]: https://github.com/Abhishek8229/Myllabus/discussions/categories/ideas
[discussions]: https://github.com/Abhishek8229/Myllabus/discussions
[issues]: https://github.com/Abhishek8229/Myllabus/issues?q=is%3Aissue
[new-issue]: https://github.com/Abhishek8229/Myllabus/issues/new/choose
