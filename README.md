# いどばたビジョン 改変版（非公式）

[digitaldemocracy2030/idobata](https://github.com/digitaldemocracy2030/idobata) の安定版 v1.0 をもとに、[tahashika0712](https://github.com/tahashika0712) が変更を加えた非公式の改変版です。デジタル民主主義2030 が作成・保証しているものではありません。

いどばたの考え方、解決したい課題、基本の機能は、[元のリポジトリの README](https://github.com/digitaldemocracy2030/idobata#readme) を読んでください。ここには、変えたところと動かし方だけを書きます。

## 変更した範囲

| 対象 | 変更 |
|---|---|
| いどばたビジョン（`vision/`） | あり |
| 公開用の構成（`deploy/tahashika/`） | 新しく追加 |
| **いどばた政策（`policy/`）** | **なし。** まったく手を加えておらず、元の v1.0 のままです。使う場合は、元のリポジトリをご覧ください |

## 主な変更点

**テーマと論点の整理**

- 言葉と画面を「テーマ ＞ 論点 ＞ 意見（課題・解決策）」の形にそろえた。元の画面では、テーマも論点も「お題」と呼んでいた
- トップページにテーマの一覧を追加し、テーマから論点へ順にたどれるようにした
- 論点の作り直しを、追加ではなく入れ替えに変更。前の論点は残り、いつでも戻せる
- 関係の弱い意見は論点に結び付けない。結び付けが終わるまでは、レポートを作らない
- レポートの名前を、中身が分かるものに変更（例：「論点まとめ」→「意見の共通点と違い」）

**意見を出す人向け**

- テーマ・論点・意見に、内容に合う絵文字のアイコンを表示（論点と意見の絵文字は AI が選ぶ）
- 声で入力できる（対応しているブラウザのみ）
- ほかの人の意見に「私もそう思う」「自分の場合は少し違う」と反応して、AI との対話を始められる
- 意見がたまったら、参加者が自分でレポートを更新できる
- レポートの保存（PDF・JSON・画像・HTML）と、イラスト要約の拡大表示
- 気になる論点をほかの人に知らせる「注目」ボタン
- はじめての人が使い方を試せるチュートリアルと、仕組みの説明ページ

**運営する人向け**

- 利用状況、AI の利用と費用、エラー確認の画面
- 用途ごとの AI モデルの選択と、チャットの回数制限の切り替え
- AI への指示文（プロンプト）を、保存する前に試せるテストチャット
- 管理画面のスマートフォン対応
- AI の呼び出しの自動の再試行と、Gemini を Google に直接つなぐ設定
- 1 台の PC で公開するための構成と、反映・差し戻し・バックアップの道具（Windows 用）

すべての変更は [CHANGES-tahashika.md](./CHANGES-tahashika.md) にあります。

## セットアップ

必要なもの：[Docker Desktop](https://www.docker.com/get-started) と、[OpenRouter](https://openrouter.ai/) の API キー（AI の利用には費用がかかります）

1. リポジトリを取得し、設定ファイルを用意します。

   ```bash
   git clone https://github.com/tahashika0712/idobata.git
   cd idobata/deploy/tahashika
   cp .env.example .env
   ```

2. `.env` に `OPENROUTER_API_KEY`・`JWT_SECRET`・`ADMIN_BOOTSTRAP_TOKEN` を書きます。後の 2 つは、長いランダムな文字列にします（例：`openssl rand -hex 32` の出力）。公開しないうちは、`PUBLIC_URL` と `ADMIN_URL` を空にします。

3. 起動します。

   ```bash
   docker compose up -d --build
   ```

4. 最初の管理者を作ります。

   ```bash
   curl -X POST http://localhost:8081/api/auth/initialize \
     -H "Content-Type: application/json" \
     -H "x-admin-bootstrap-token: .env の ADMIN_BOOTSTRAP_TOKEN の値" \
     -d '{"email":"admin@example.com","password":"十分に長いパスワード","name":"admin"}'
   ```

   作り終えたら、`.env` の `ADMIN_BOOTSTRAP_TOKEN` を空に戻し、もう一度 `docker compose up -d` を実行します。

5. 開きます。

   | URL | 中身 |
   |---|---|
   | http://localhost:8080 | 利用者画面 |
   | http://localhost:8081 | 管理画面 |

もっと詳しい手順：

- インターネットに公開する、Gemini を直接使う、更新する → [deploy/tahashika/README.md](./deploy/tahashika/README.md)
- コードを変えながら開発する → [docs/development-setup.md](./docs/development-setup.md)（元と同じ手順）

## ライセンス

元と同じ [GNU General Public License v3.0](./LICENSE) です。元のソフトウェアの著作権は、それぞれの作者にあります。
