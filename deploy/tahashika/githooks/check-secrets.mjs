// プッシュするコミットに、秘密の情報が混ざっていないかを調べる。見つけたら終了コード 1 で止める。
//   調べるもの: 秘密のファイル名 / API キーらしい文字列 / この PC の .env などに入っている実際の値 /
//               private-words.txt に書いた言葉（1 行に 1 つ。メールアドレスなど）
//   見つけた値そのものは表示しない。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE_NAMES =
  /(^|\/)(\.env(\.(?!example$|template$)[^/]*)?|admin-credentials\.txt|credentials\.json|private-words\.txt|[^/]+\.pem)$/i;

const PATTERNS = [
  ["OpenRouter の API キー", /sk-or-v1-[0-9a-f]{40,}/],
  ["Anthropic の API キー", /sk-ant-[\w-]{30,}/],
  ["OpenAI の API キー", /sk-(proj-)?[A-Za-z0-9_-]{40,}/],
  ["Google の API キー", /AIza[\w-]{35}|\bAQ\.[\w-]{30,}/],
  ["GitHub のトークン", /(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{50,})/],
  ["AWS のキー", /AKIA[0-9A-Z]{16}/],
  ["秘密鍵", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

const lines = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];

// この PC にある秘密の値を集める
export function readSecrets(dirs) {
  const found = [];
  const add = (label, value) => {
    if (value && value.length >= 8 && !/@example\.(com|org)$/.test(value))
      found.push({ label, value });
  };
  for (const dir of dirs) {
    for (const name of [".env", ".env.trial"]) {
      for (const line of lines(path.join(dir, name))) {
        const m = line.match(/^\s*(\w*(?:KEY|SECRET|TOKEN|PASSWORD)\w*)=(.*)$/);
        if (m)
          add(`${name} の ${m[1]}`, m[2].trim().replace(/^["']|["']$/g, ""));
      }
    }
    for (const line of lines(path.join(dir, "admin-credentials.txt"))) {
      const m = line.trim().match(/^(メール|パスワード)\s*[:：]\s*(.+)$/);
      if (m) add(`管理者の${m[1]}`, m[2].trim());
    }
    const cred = path.join(dir, "cloudflared", "credentials.json");
    if (fs.existsSync(cred)) {
      for (const [key, value] of Object.entries(
        JSON.parse(fs.readFileSync(cred, "utf8"))
      ))
        if (typeof value === "string") add(`トンネルの ${key}`, value);
    }
    for (const line of lines(path.join(dir, "private-words.txt"))) {
      const word = line.trim();
      if (word && !word.startsWith("#"))
        found.push({ label: "private-words.txt の言葉", value: word });
    }
  }
  return found;
}

// git log -p の出力から、追加された行とファイル名、コミットの説明と作者を調べる
export function scan(log, secrets) {
  const hits = new Set();
  let commit = "";
  let file = "";
  let inHeader = false;
  const lowered = secrets.map((s) => ({ ...s, value: s.value.toLowerCase() }));
  const check = (text, where) => {
    for (const [label, re] of PATTERNS)
      if (re.test(text)) hits.add(`${commit} ${where}: ${label}`);
    const low = text.toLowerCase();
    for (const s of lowered)
      if (low.includes(s.value)) hits.add(`${commit} ${where}: ${s.label}`);
  };
  for (const line of log.split("\n")) {
    if (line.startsWith("\0")) {
      commit = line.slice(1, 9);
      file = "";
      inHeader = true;
    } else if (line.startsWith("diff --git ")) {
      inHeader = false;
      file = "";
    } else if (inHeader) {
      check(line, "コミットの説明か作者");
    } else if (line.startsWith("+++ ") && !file) {
      file = line
        .slice(4)
        .replace(/^"?b\//, "")
        .replace(/"$/, "");
      if (file !== "/dev/null") {
        if (FILE_NAMES.test(file))
          hits.add(`${commit} ${file}: 公開してはいけないファイル`);
        check(file, "ファイル名");
      }
    } else if (line.startsWith("+")) {
      check(line.slice(1), file);
    }
  }
  return [...hits];
}

function main() {
  const git = (...args) =>
    execFileSync("git", args, { maxBuffer: 1024 ** 3 }).toString("utf8");
  const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  let extra = "";
  try {
    extra = git("config", "--get", "idobata.secretsDir").trim();
  } catch {}
  if (extra && !fs.existsSync(path.join(extra, ".env")))
    throw new Error(`idobata.secretsDir に .env がありません: ${extra}`);
  const secrets = readSecrets(extra ? [here, extra] : [here]);
  if (!secrets.length)
    console.error(
      "注意: 照合する .env が無いので、一般的な形のキーだけを調べます。"
    );

  const remote = process.argv[2] || "origin";
  const hits = [];
  let count = 0;
  for (const row of fs.readFileSync(0, "utf8").split("\n")) {
    const [, sha] = row.trim().split(" ");
    if (!sha || /^0+$/.test(sha)) continue; // ブランチの削除
    const range = [sha, "--not", `--remotes=${remote}`];
    count += Number(git("rev-list", "--count", ...range));
    const format = "--format=%x00%H%n%an %ae%n%cn %ce%n%B";
    hits.push(
      ...scan(
        git(
          "-c",
          "core.quotePath=false",
          "log",
          "-p",
          "-U0",
          "--no-color",
          "--no-ext-diff",
          "--text",
          "--diff-merges=first-parent",
          format,
          ...range
        ),
        secrets
      )
    );
  }
  if (hits.length) {
    console.error("\nプッシュを止めました。秘密の情報が混ざっています:");
    for (const hit of new Set(hits)) console.error(`  - ${hit}`);
    console.error(
      "\n次のコミットで消しても履歴に残ります。コミット自体を直してください。\n"
    );
    process.exit(1);
  }
  console.error(`秘密の情報のチェック: 問題なし（コミット ${count} 個）`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (e) {
    console.error(
      `プッシュを止めました。チェックを実行できません: ${e.message}`
    );
    process.exit(1);
  }
}
