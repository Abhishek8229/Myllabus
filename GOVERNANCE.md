# Governance

This page explains who makes decisions in Myllabus and how. It will change as the project gains
contributors and maintainers.

## Roles

**Contributors** are anyone who opens an issue, answers a question, reviews a pull request,
improves documentation or course content, or submits code. No permission is needed to
contribute; [CONTRIBUTING.md](CONTRIBUTING.md) explains how.

**Maintainers** have write access to the repository. They triage issues, review and merge pull
requests, cut releases, handle security reports and enforce the
[code of conduct](CODE_OF_CONDUCT.md).

**The lead maintainer** has the final say when maintainers disagree and owns the project's
accounts, domains, secrets and hosting.

## Current maintainers

| Name | GitHub | Role |
| --- | --- | --- |
| Abhishek Kumar Tiwari | [@Abhishek8229](https://github.com/Abhishek8229) | Lead maintainer |

Code review requests are routed through [`.github/CODEOWNERS`](.github/CODEOWNERS).

## How decisions are made

- **Day-to-day changes** (bug fixes, features within the existing design, documentation) are
  decided in the pull request. A maintainer approves and merges once CI passes and review comments
  are resolved.
- **Larger changes** (a new feature, a new dependency, a change to a data flow) start as an issue
  or a discussion in the Ideas category, so the approach is agreed before the work begins.
- **Changes to the project's conventions** follow
  [AGENTS.md section 16](AGENTS.md#16-changing-these-conventions): a pull request edits
  `AGENTS.md` and the matching `ARCHITECTURE.md` section together and records the problem, the
  options, the decision and its cost. Changes to the product invariants, the pinned stack or the
  database rules (sections 1, 2 and 8) need the lead maintainer's approval.
- Maintainers seek consensus first. When it cannot be reached, the lead maintainer decides and
  writes down the reasoning in the issue or pull request.

## Becoming a maintainer

Contributors who make sustained, high-quality contributions, review other people's work
constructively and follow the code of conduct may be invited to become maintainers. The lead
maintainer extends the invitation after discussing it with the existing maintainers. New
maintainers start with triage access and receive write access once they are familiar with the
review process.

Maintainers who are inactive for six months may be moved to emeritus status and have their access
reduced. They can return by asking.

## Security and access

- Maintainers use two-factor authentication on their GitHub accounts.
- Repository access follows least privilege: triage before write, write before admin.
- Security reports follow [SECURITY.md](SECURITY.md) and are handled privately.

## Licensing

Myllabus is released under the [MIT License](LICENSE). Contributions are accepted under the same
license, as described in [CONTRIBUTING.md](CONTRIBUTING.md#license). Third-party material
bundled in the repository keeps its own license; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
