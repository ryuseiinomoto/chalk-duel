# chalk-duel のプロジェクトルール

- 細かい決まりは `.claude/rules/` に置く（Claude Code が自動で読む）。
  - `rules/checks-and-pr.md` — 確認の記録と PR の書き方。PR を出す前に `node tools/check.mjs` を走らせ、PR 本文には自動チェックの表と手で確かめたことの表を必ず入れる。
- PR 本文の形は `.github/pull_request_template.md`。
