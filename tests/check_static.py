"""Check HTML/CSP/local assets, DOM wiring and privacy boundaries."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import re
ROOT = Path(__file__).resolve().parents[1]
html=(ROOT/"index.html").read_text()
app=(ROOT/"app.mjs").read_text()
core=(ROOT/"core.mjs").read_text()
class Check(HTMLParser):
    def __init__(self):
        super().__init__();self.ids=set();self.policy="";self.script=False
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        assert not any(k.startswith("on") or k=="style" for k in a),a
        if "id" in a:
            assert a["id"] not in self.ids,a["id"]
            self.ids.add(a["id"])
        if tag=="meta" and a.get("http-equiv","").lower()=="content-security-policy":self.policy=a["content"]
        if tag=="script":
            assert a.get("type")=="module" and urlsplit(a.get("src","")).path=="./app.mjs"
            self.script=True
        if tag=="link" and a.get("rel") in {"stylesheet","icon"}:
            assert (ROOT/urlsplit(a["href"]).path).is_file(),a
        if tag=="a" and a.get("target")=="_blank":
            assert set(a.get("rel","").split())>={"noopener","noreferrer"},a
            if a.get("href"):assert urlsplit(a["href"]).scheme=="https",a
p=Check();p.feed(html)
assert p.script
for directive in ["default-src 'none'","script-src 'self'","style-src 'self'","connect-src https://accounts.spotify.com https://api.spotify.com https://api.music.apple.com","object-src 'none'","base-uri 'none'","form-action 'none'","frame-src 'none'","worker-src 'none'"]:
    assert directive in p.policy,directive
uses=set(re.findall(r"\$\('([^']+)'\)",app))
assert uses<=p.ids,uses-p.ids
for file in [app,core]:
    assert not re.search(r"\.innerHTML\s*=|\b(?:eval|Function)\s*\(|document\.write\s*\(|\bfetch\s*\(|\bXMLHttpRequest\b|localStorage\.|sessionStorage\.",file)
for file in ["index.html","styles.css","app.mjs","core.mjs","i18n.mjs","provider.mjs","icon.svg","sitemap.xml",".nojekyll"]:
    assert (ROOT/file).is_file(),file
assert "https://l0s33r.github.io/playlist-bridge/" in html and "https://l0s33r.github.io/playlist-bridge/" in (ROOT/"sitemap.xml").read_text()
print("Static security, wiring and local assets passed.")

provider=(ROOT/"provider.mjs").read_text()
assert "credentials:'omit'" in provider and "redirect:'error'" in provider
assert not re.search(r"localStorage\.|\.innerHTML\s*=",provider)
