# アップロード画像の配信。画像の拡張子だけを配信し、スクリプト実行や型推測を禁止するヘッダを付ける。
location ~* ^/uploads/profile-images/[^/]+\.(jpe?g|png|gif)$ {
    limit_except GET { deny all; }
    proxy_pass http://backend;
    include /etc/nginx/conf.d/proxy_common.inc;
    include /etc/nginx/conf.d/security_headers.inc;
    add_header Content-Security-Policy "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" always;
    add_header Content-Disposition "inline" always;
}
location /uploads/ { return 404; }
