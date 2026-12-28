// 実行: node --test（このフォルダで）
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeKey = `sk-or-v1-${"0123456789abcdef".repeat(4)}`;

// 本物の git でプッシュし、止まるかを見る
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "idobata-hook-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, "work");
  const hooks = path.join(repo, "deploy", "tahashika", "githooks");
  const secrets = path.join(root, "prod");
  const git = (...a) =>
    execFileSync("git", ["-C", repo, ...a], { stdio: "pipe" }).toString();
  fs.mkdirSync(hooks, { recursive: true });
  fs.mkdirSync(secrets);
  for (const f of ["pre-push", "check-secrets.mjs", ".gitattributes"])
    fs.copyFileSync(path.join(here, f), path.join(hooks, f));
  fs.chmodSync(path.join(hooks, "pre-push"), 0o755);
  fs.writeFileSync(
    path.join(secrets, ".env"),
    "JWT_SECRET=himitsu-no-atai-123\nLLM_MODEL=google/some-model\n"
  );
  fs.writeFileSync(
    path.join(secrets, "admin-credentials.txt"),
    "メール: boss@real.test\nパスワード: naganaga-password\n"
  );
  fs.writeFileSync(
    path.join(secrets, "private-words.txt"),
    "# 説明\nSecretTown\n"
  );
  execFileSync("git", ["init", "-q", "--bare", path.join(root, "remote.git")]);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.com");
  git("config", "core.hooksPath", "deploy/tahashika/githooks");
  git("config", "idobata.secretsDir", secrets);
  git("remote", "add", "origin", path.join(root, "remote.git"));
  const commit = (file, text, message = "変更") => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
    git("add", "-f", "-A");
    git("commit", "-q", "-m", message);
  };
  const push = (...a) =>
    spawnSync(
      "git",
      ["-C", repo, "push", "origin", ...(a.length ? a : ["main"])],
      {
        encoding: "utf8",
      }
    );
  commit("README.md", "はじめ\n");
  assert.equal(push().status, 0);
  return { commit, push, git };
}

const cases = {
  "API キー": ["a.js", `const k = "${fakeKey}";\n`],
  "Google の新しい形の API キー": ["a.js", `k("AQ.${"Ab0_".repeat(10)}")\n`],
  "この PC の .env の値": ["a.js", 'x("himitsu-no-atai-123")\n'],
  管理者のパスワード: ["日本語 メモ.md", "naganaga-password\n"],
  管理者のメール: ["a.md", "BOSS@real.test へ\n"],
  登録した言葉: ["a.md", "secrettown\n"],
  ".env ファイル": ["deploy/tahashika/.env", "A=1\n"],
  コミットの説明: ["a.md", "ok\n", "himitsu-no-atai-123 を設定"],
};
for (const [name, args] of Object.entries(cases))
  test(`止める: ${name}`, (t) => {
    const { commit, push } = setup(t);
    commit(...args);
    const r = push();
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /プッシュを止めました。秘密の情報/);
    assert.doesNotMatch(r.stderr, /himitsu-no-atai|naganaga|0123456789abcdef/);
  });

test("止める: 次のコミットで消しても、履歴に残っている", (t) => {
  const { commit, push } = setup(t);
  commit("a.js", `${fakeKey}\n`);
  commit("a.js", "消した\n");
  assert.notEqual(push().status, 0);
});

test("止める: マージのときに書き足した", (t) => {
  const { commit, push, git } = setup(t);
  git("switch", "-q", "-c", "b");
  commit("b.md", "b\n");
  git("switch", "-q", "main");
  commit("c.md", "c\n");
  git("merge", "-q", "--no-commit", "--no-ff", "b");
  commit("d.md", "himitsu-no-atai-123\n", "マージ");
  assert.notEqual(push().status, 0);
});

test("通す: 普通の変更・雛形・モデル名・ブランチの削除", (t) => {
  const { commit, push, git } = setup(t);
  commit(
    "deploy/tahashika/.env.example",
    "JWT_SECRET=\nLLM_MODEL=google/some-model\n"
  );
  commit("a.js", 'detail: "bad key sk-or-v1-abcdef123456"\n');
  const r = push();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /問題なし（コミット 2 個）/);
  git("branch", "x");
  assert.equal(push("x").status, 0);
  assert.equal(push("--delete", "x").status, 0);
});
