"""Public catalogues and readable chapter images. No login, cookies or browser state."""
import json
import re
import time
from html.parser import HTMLParser
from urllib.parse import quote, urlencode, urljoin, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from uuid import UUID
from zipfile import ZipFile

API = "https://api.mangadex.org"
DOMAINS = {"mangadex": "mangadex.org", "asura-scans": "asurascans.com", "comix": "comix.li"}


def allowed(url, domain):
    u = urlsplit(url)
    host = u.hostname or ""
    return (u.scheme == "https" and u.port in (None, 443) and not u.username
            and (host == domain or host.endswith("." + domain)))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read(url, domain, limit=4 << 20):
    if not allowed(url, domain):
        raise ValueError("This link is outside the selected provider.")
    req = Request(url, headers={"User-Agent": "monoCut/0.7 (github.com/7sinsMonocut/monoCut)"})
    with build_opener(NoRedirect).open(req, timeout=20) as response:
        data = response.read(limit + 1)
        if len(data) > limit:
            raise ValueError("Provider returned a file over the size limit.")
        return data


def dex(path, **query):
    return json.loads(read(API + path + "?" + urlencode(query), "mangadex.org"))


class Catalogue(HTMLParser):
    def __init__(self, url, domain):
        super().__init__()
        self.url, self.domain = url, domain
        self.links, self.images = [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a":
            link = urljoin(self.url, a.get("href") or "")
            if allowed(link, self.domain) and re.search(r"/chapters?[-/]", link, re.I):
                self.links.append(link)
        if tag == "img":
            link = urljoin(self.url, a.get("data-src") or a.get("src") or "")
            label = str(a.get("alt")) + " " + urlsplit(link).path
            if allowed(link, self.domain) and re.search(r"(?:chapter|page|/uploads/)", label, re.I):
                self.images.append(link)


def archive(urls, domain):
    if not urls:
        raise ValueError("No public page files were listed. Use Import pages or a local CBZ.")
    if len(urls) > 500:
        raise ValueError("Use a local archive for chapters over 500 pages.")
    total = 0
    with ZipFile("result.zip", "w") as out:
        for index, url in enumerate(urls):
            time.sleep(0.35)
            data = read(url, domain, 24 << 20)
            total += len(data)
            if total > 512 << 20:
                raise ValueError("Chapter exceeds the 512 MiB download limit.")
            if data.startswith(b"\x89PNG"):
                ext = "png"
            elif data.startswith(b"\xff\xd8\xff"):
                ext = "jpg"
            elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
                ext = "webp"
            else:
                raise ValueError("Provider returned an unsupported page.")
            out.writestr(f"{index + 1:04d}.{ext}", data)


def fetch(task, opts):
    provider = opts.get("provider", "mangadex")
    domain = DOMAINS[provider]
    if task == "search":
        rows = dex("/manga", title=opts["query"][:150], limit=20)["data"]
        return [{"title": next(iter(r["attributes"]["title"].values())),
                 "url": "https://mangadex.org/title/" + r["id"]} for r in rows]
    url = opts["url"]
    if not allowed(url, domain):
        raise ValueError("Use an HTTPS link on the provider's own site.")
    if provider != "mangadex":
        page = Catalogue(url, domain)
        page.feed(read(url, domain).decode(errors="replace"))
        if task == "chapters":
            return [{"title": urlsplit(link).path.strip("/").split("/")[-1], "url": link}
                    for link in dict.fromkeys(page.links)]
        return archive(list(dict.fromkeys(page.images)), domain)
    parts = urlsplit(url).path.strip("/").split("/")
    if len(parts) < 2:
        raise ValueError("Paste a MangaDex title or chapter link.")
    uid = str(UUID(parts[1]))
    if task == "chapters":
        if parts[0] == "chapter":
            return [{"title": "Chapter " + uid[:8], "url": url}]
        result = []
        offset = 0
        while offset < 10000:
            query = {"translatedLanguage[]": opts.get("language") or "en", "order[chapter]": "asc",
                     "limit": 100, "offset": offset}
            batch = dex("/manga/" + uid + "/feed", **query)
            for row in batch["data"]:
                a = row["attributes"]
                result.append({"title": ("Ch. " + str(a["chapter"] or "Extra") + " " + (a["title"] or ""))[:200],
                               "url": "https://mangadex.org/chapter/" + row["id"]})
            offset += len(batch["data"])
            if not batch["data"] or offset >= batch["total"]:
                break
            time.sleep(0.4)
        return result
    if parts[0] != "chapter":
        raise ValueError("Choose a chapter first.")
    result = dex("/at-home/server/" + uid, forcePort443="true")
    ch = result["chapter"]
    base = result["baseUrl"] + "/data-saver/" + quote(ch["hash"], safe="") + "/"
    return archive([base + quote(name, safe="") for name in ch["dataSaver"]], domain)
