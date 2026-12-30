"""Local Web-export verification only, not a production server."""
import argparse, http.server, os, pathlib
class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?', 1)[0] == '/index.wasm':
            compressed = pathlib.Path(self.directory)/'index.wasm.gz'
            if compressed.is_file():
                self.send_response(200)
                self.send_header('Content-Type','application/wasm')
                self.send_header('Content-Encoding','gzip')
                self.send_header('Content-Length',str(compressed.stat().st_size))
                self.end_headers()
                with compressed.open('rb') as f:
                    self.copyfile(f,self.wfile)
                return
        super().do_GET()
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('directory')
    a.add_argument('--port',type=int,default=4192)
    args=a.parse_args()
    from functools import partial
    http.server.ThreadingHTTPServer(('127.0.0.1',args.port),partial(Handler,directory=args.directory)).serve_forever()
