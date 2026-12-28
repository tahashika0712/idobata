# いどばたビジョンを 1 台の PC で動かして公開する構成

この改変版を、Windows の PC 1 台の Docker Desktop で動かし、Cloudflare Tunnel でインターネットに公開するための一式です。ルーターのポートを開ける必要はありません。

公式の本番構成は [`deploy/vision`](../vision) と [docs/production-setup.md](../../docs/production-setup.md) にあります。クラウドのサーバーなどに置くときは、そちらも読んでください。ただし、改変版の「利用状況」の画面は、このフォルダの構成でだけ動きます。

## 仕組み

```
インターネット ─ Cloudflare ─(Tunnel)─ cloudflared ─ gateway(nginx) ─┬─ web     (利用者画面)
                                                                       ├─ admin   (管理画面)
                                                                       ├─ stats   (利用状況の集計)
                                                                       └─ backend (API / Socket.io) ─┬─ mongo
                                                                                                      └─ python-service (分析用)
```

- 公開 = `cloudflared` コンテナを動かすこと。止めれば、アプリは PC の中で動いたまま、外からは見えなくなります。
- PC か Docker が止まっている間は、サイトも止まります。

| URL | 中身 |
|---|---|
| http://localhost:8080 | 利用者画面 |
| http://localhost:8081 | 管理画面 |
| http://localhost:8082 | 利用状況（ログイン不要。インターネットには出さないこと） |

## 手元で動かす

1. `.env.example` を `.env` にコピーし、`OPENROUTER_API_KEY`・`JWT_SECRET`・`ADMIN_BOOTSTRAP_TOKEN` を設定します。公開しないうちは、`PUBLIC_URL` と `ADMIN_URL` を空にします。
2. このフォルダで起動します。

   ```bash
   docker compose up -d --build
   ```

3. 最初の管理者を作ります。インターネット経由ではできないので、この PC で実行します。

   ```bash
   curl -X POST http://localhost:8081/api/auth/initialize \
     -H "Content-Type: application/json" \
     -H "x-admin-bootstrap-token: .env の ADMIN_BOOTSTRAP_TOKEN の値" \
     -d '{"email":"admin@example.com","password":"十分に長いパスワード","name":"admin"}'
   ```

4. `.env` の `ADMIN_BOOTSTRAP_TOKEN` を空に戻し、`docker compose up -d` を実行します。

## インターネットに公開する

Cloudflare で管理しているドメインが必要です。

```bash
cloudflared tunnel login
cloudflared tunnel create idobata
cloudflared tunnel route dns idobata idobata.example.com
cloudflared tunnel route dns idobata idobata-admin.example.com
```

1. できた `<トンネルの ID>.json` を `cloudflared/credentials.json` にコピーします。
2. `cloudflared/config.example.yml` を `cloudflared/config.yml` にコピーし、トンネルの ID とドメインを書き換えます。
3. `.env` の `PUBLIC_URL` と `ADMIN_URL` に、公開する URL を設定します。
4. `scripts/publish.ps1` を実行します。ビルドと起動、トンネルの接続、外から開けるかの確認までを行います。

停止は `scripts/unpublish.ps1` です。`.env`・`credentials.json`・`config.yml` は Git に入りません。

公開する前に、OpenRouter の管理画面で利用上限を設定してください。チャットは誰でも送れるので、回数制限だけでは費用の上限になりません。

## Gemini を Google に直接つなぐ（任意）

`.env` に `GEMINI_API_KEY` を書くと、Gemini のモデルだけ OpenRouter を通さずに Google を呼びます。Google Cloud のクレジットは、直接つないだ分にだけ使えます。

- Google が使えないとき（残高切れ、混雑、障害など）は、自動で OpenRouter に切り替わります。`OPENROUTER_API_KEY` は残しておいてください。切り替わったことは、管理画面「エラー確認」に A7 と出ます。
- キーは、支払いを設定したプロジェクトのものを使います。無料枠では、会話が Google の製品改善に使われます。
- キーを書かなければ、今までどおりすべて OpenRouter を使います。
- Google の規約により、18 歳未満が使いそうなサイトでは使えません。キーを書くと、トップページとチャット欄に「18 歳以上」と表示します。
- Google は金額を返さないので、費用は `vision/idea-discussion/backend/services/googleDirect.js` の料金表から計算します。料金が変わったり、モデルを増やしたりしたときは、ここを直します。

## 変更して、サイトに反映する

作業用と本番用で、フォルダ（`git clone` したもの）を分けます。本番用のフォルダでは編集しません。

1. 作業用のフォルダでブランチを切って、変更する
2. `scripts/trial.ps1` で、本番とは別のデータを使って試す（ http://localhost:18080 / 管理画面 http://localhost:18081 ）
3. 公開用のブランチに取り込んで、GitHub にプッシュする
4. 本番用のフォルダで `scripts/deploy.ps1` を実行する。自動テストの確認、バックアップ、ビルド、入れ替え、動作確認までを行い、問題があれば前の版に戻す

作業用のフォルダでは、プッシュ前のチェックを有効にしておきます。`.env` などに入っている値や、API キーらしい文字列が混ざっていると、プッシュを止めます。

```bash
git config core.hooksPath deploy/tahashika/githooks
git config idobata.secretsDir "本番用のフォルダ/deploy/tahashika"   # 照合する .env がある場所
```

メールアドレスなど、ほかにも公開したくない言葉は、`private-words.txt` に 1 行ずつ書きます（Git 管理外）。

`.env` の `COMPOSE_PROJECT_NAME` が変わると、データの保管場所も別になり、空のサイトが立ち上がります。動かし始めた後は変えないでください。

## スクリプト（Windows PowerShell）

| ファイル | すること |
|---|---|
| `scripts/start-local.ps1` | 公開せずに起動する |
| `scripts/publish.ps1` / `unpublish.ps1` | 公開する / 公開を止める。別の PC が同じドメインで公開中なら中止する |
| `scripts/trial.ps1` | 試す環境を起動する。`-FromBackup` で最新のバックアップの内容を写す、`-Stop` で止める、`-Reset` で試したデータも消す |
| `scripts/deploy.ps1` | GitHub の最新の版をサイトに反映する。`-Rollback` で 1 つ前の版に戻す |
| `scripts/backup.ps1` | 全データを `%USERPROFILE%\idobata-backups` に保存する。`-Install` で毎日 4:00 に自動実行、`-CopyTo <フォルダ>` で zip を別の場所にもコピーする |
| `scripts/restore.ps1` | バックアップから戻す。ボリュームが全部消えた後でも使える。`-From` で zip を指定、`-Only stats` などで一部だけ戻す |
| `scripts/apply-passwords.ps1` | `admin-credentials.txt`（`メール:` と `パスワード:` の 2 行。Git 管理外）のパスワードを管理者アカウントに反映する |
| `scripts/build-dashboard.ps1` | 利用状況をデスクトップから開く小さなアプリを作る |

バックアップには会話の全文が入ります。保存先やコピー先を共有しないでください。`.env` と `cloudflared` の認証情報は、バックアップに入りません。

## 入口（nginx）での制限

アプリ側の認証に加えて、`nginx/gateway.conf` でも絞っています。

- **利用者画面**：書き込みは、利用者画面が使う API だけを通します。管理用の API は出しません。
- **管理画面**：API は、ログイン済みかどうかを毎回確認してから通します。ログインには回数制限があります。
- **画像**：アップロードされたものは、画像の拡張子だけを、スクリプトが動かないヘッダを付けて配信します。
- **共通**：`http://` で来たアクセスは `https://` に転送し、セキュリティ用のヘッダを付けます。

チャットの回数制限は、管理画面の「公開・アクセス設定」で変えます。アプリ標準の回数制限は、二重にならないよう `compose.yml` で切っています。

## 利用状況の集計

- gateway が専用のアクセスログを書き、`stats` コンテナが集計して SQLite に保存します。
- 端末の ID と IP アドレスは、元に戻せない形（ハッシュ）にして保存します。集計が済んだ生のログは、5MB を超えると空にします。
- 管理画面・ボット・この PC からの直接アクセスは、人数に数えません。自分の確認を数えたくないときは `/preview` から開くと、そのブラウザは 24 時間数えません。
- 「初めての人」は、記録に残っている一番古いアクセスが、その期間に入る人です。計測を始める前に来た人は見分けられません。
- チュートリアルは、始めた人・AI と話した人・送ったチャットを、本物のチャットと分けて数えます。
- ボットのアクセスとエラーは別に残します（最大 50 万件）。
- テストは `stats` フォルダで `node --test` です（プッシュすると GitHub でも実行されます）。
