# VRChat 用ビジュアルレポート HTML → PNG 変換サービス
# puppeteer 公式イメージに、絵文字と日本語のフォントを追加する（レポートは見出しアイコンに絵文字を使う）
FROM ghcr.io/puppeteer/puppeteer:24

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-noto-color-emoji fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*
USER pptruser

WORKDIR /home/pptruser/vrc-renderer
COPY server.mjs ./
CMD ["node", "server.mjs"]
