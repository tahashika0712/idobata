# 管理画面サイトの /stats/ → stats コンテナ（gateway.conf から include）
limit_except GET { deny all; }
resolver 127.0.0.11 valid=10s;
set $stats_upstream http://stats:8082;
rewrite ^/stats/(.*)$ /$1 break;
proxy_pass $stats_upstream;
proxy_http_version 1.1;
proxy_set_header Host localhost; # stats は localhost 宛て以外を断る
proxy_set_header Authorization "";
proxy_set_header Cookie "";
proxy_connect_timeout 3s;
proxy_hide_header X-Frame-Options; # 全体の指定（SAMEORIGIN）を使い、管理画面にだけ埋め込めるようにする
proxy_hide_header X-Content-Type-Options;
