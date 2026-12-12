# Third-party notices

Myllabus is released under the [MIT License](LICENSE). The repository also contains material that
other people wrote, which keeps its original license. This file lists that material and
reproduces the license notices that the upstream projects require.

## npm dependencies

Runtime and development dependencies are installed from the npm registry and are not committed to
this repository. Each package carries its own license file. To list them for the installed tree,
run:

```bash
pnpm licenses list
```

## Course sources

Lessons link to third-party videos, articles, READMEs, answers, abstracts and encyclopedia
entries. Myllabus stores each source's URL, title, author and license where the provider reports
one, and shows an "Open Original Source" link on every lesson. The flagship catalog in
`prisma/flagships/` contains source metadata and study notes written for Myllabus; it does not
redistribute the sources themselves. Rights to each source remain with its author.

To ask for a source to be removed, email abhishek.tiwari1339@gmail.com with the subject
`Content takedown`.

## Vendored agent skills (`.agents/skills/`)

The repository vendors a few [Agent Skills](https://agentskills.io/) that maintainers use with AI
coding assistants for design and copy work. They are development aids only: no application code
imports them, and they are not part of the web app or the worker. `.gitattributes` marks the
folder as vendored, so GitHub leaves it out of the language statistics.

| Skill | Upstream | License |
| --- | --- | --- |
| `brand`, `design`, `design-system`, `ui-styling`, `ui-ux-pro-max` | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | MIT, copyright (c) 2024 Next Level Builder ([notice below](#nextlevelbuilderui-ux-pro-max-skill)) |
| `copywriting` | [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) | MIT, copyright (c) 2025 Corey Haines ([notice below](#coreyhaines31marketingskills)) |
| `stageshow` | [benjitaylor/skills](https://github.com/benjitaylor/skills) | MIT, copyright (c) 2026 Benji Taylor; see `.agents/skills/stageshow/LICENSE` and `NOTICE.md` |

Additional terms inside these folders:

- `ui-styling/LICENSE.txt` contains the Apache License 2.0, and each font family in
  `ui-styling/canvas-fonts/` ships with its SIL Open Font License (`*-OFL.txt`). Myllabus changed
  one line in each of `ui-styling/scripts/requirements.txt` and
  `ui-styling/scripts/tests/requirements.txt`, raising the pytest minimum to 9.0.3 for
  PYSEC-2026-1845; a comment in each file marks the change.
- `stageshow/kit/brands/` includes artwork under MIT, Apache 2.0 and CC0 1.0 terms, with one
  license file per source and per-file details in `kit/brands/SOURCES.md`. Product names and
  marks shown in Stageshow examples belong to their owners.

### nextlevelbuilder/ui-ux-pro-max-skill

```text
MIT License

Copyright (c) 2024 Next Level Builder

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### coreyhaines31/marketingskills

```text
MIT License

Copyright (c) 2025 Corey Haines

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Updating this file

When you add, update or remove vendored material, update the table above in the same pull
request. Keep the upstream license file inside the vendored folder when the upstream ships one,
and add its notice here when it does not.
