#!/usr/bin/env bash
# Rebuild the blog preview and (re)start the localhost server on :4000
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fuser -k 4000/tcp 2>/dev/null
pkill -f "http.server 4000" 2>/dev/null
sleep 0.5
python3 "$SCRIPT_DIR/render_preview.py" || exit 1
nohup python3 - >/tmp/blog_preview_server.log 2>&1 <<'PY' &
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


ThreadingHTTPServer(
    ("127.0.0.1", 4000),
    partial(Handler, directory="/tmp/blog_preview_site"),
).serve_forever()
PY
sleep 1
curl -s -o /dev/null -w "server up: %{http_code}\n" http://127.0.0.1:4000/
