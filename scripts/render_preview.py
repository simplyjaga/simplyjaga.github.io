#!/usr/bin/env python3
"""Minimal Jekyll emulator for previewing simplyjaga.github.io locally."""
import html
import os
import re
import shutil
import sys
import time

import markdown
import yaml

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = "/tmp/blog_preview_site"

cfg = yaml.safe_load(open(os.path.join(SITE, "_config.yml")))
SITE_TITLE = cfg["title"]
SITE_DESC = cfg["description"]

MD_EXTS = ["fenced_code", "tables", "attr_list", "sane_lists"]


def esc(s):
    return html.escape(str(s), quote=True)


def fmt_date(d):
    return d.strftime("%b %-d, %Y")


MATH_BLOCK_RE = re.compile(r"\$\$(.*?)\$\$", re.S)


def render_math(body):
    """Emulate kramdown's mathjax math engine: protect $$...$$ spans before
    markdown runs, then restore them as \\(...\\) and \\[...\\] after."""
    store = []

    def stash(m):
        store.append(html.escape(m.group(1).strip(), quote=False))
        return f"zzmath{len(store) - 1}zz"

    body = MATH_BLOCK_RE.sub(stash, body)
    out = markdown.markdown(body, extensions=MD_EXTS)

    def tex(m):
        return store[int(m.group(1))]

    # A token that is the sole content of a paragraph (or of a list item with
    # no <p>, possible when $$ is indented under a bullet) is display math.
    out = re.sub(r"<p>\s*zzmath(\d+)zz\s*</p>",
                 lambda m: "\\[" + tex(m) + "\\]", out)
    out = re.sub(r"<li>\s*zzmath(\d+)zz\s*(?=<ul|<ol|</li)",
                 lambda m: "<li>\\[" + tex(m) + "\\]", out)
    out = re.sub(r"zzmath(\d+)zz",
                 lambda m: "\\(" + tex(m) + "\\)", out)
    return out


def read_post(path):
    text = open(path).read()
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    fm = yaml.safe_load(m.group(1))
    fm["content_html"] = render_math(m.group(2))
    slug = re.sub(r"^\d{4}-\d{2}-\d{2}-", "", os.path.basename(path))[:-3]
    fm["slug"] = slug
    d = fm["date"]
    fm["url"] = f"/blog/{d.year}/{d.month:02d}/{d.day:02d}/{slug}/"
    return fm


TYPED_SCRIPT = """<script>
  (() => {
    const t = document.getElementById("site-typed-text");
    if (!t) return;
    const words = ["why?", "how?", "what if?", "when?", "where?"];
    let wi = 0, ci = 0, del = false;
    const tick = () => {
      const word = words[wi];
      ci += del ? -1 : 1;
      t.textContent = word.slice(0, ci);
      let wait = del ? 55 : 120;
      if (!del && ci === word.length) { del = true; wait = 1400; }
      if (del && ci === 0) { del = false; wi = (wi + 1) % words.length; wait = 350; }
      setTimeout(tick, wait);
    };
    tick();
  })();
</script>"""


def render_default(title, description, content, math=False):
    css_v = int(time.time())
    page_title = f"{esc(title)} · {esc(SITE_TITLE)}" if title else esc(SITE_TITLE)
    mathjax = ""
    if math:
        mathjax = """
    <script>window.MathJax = { tex: { inlineMath: [['\\\\(', '\\\\)']], displayMath: [['\\\\[', '\\\\]']] }, options: { enableMenu: false } };</script>
    <script defer src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml.js"></script>"""
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="{esc(description or SITE_DESC)}">
    <title>{page_title}</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <link rel="stylesheet" href="/assets/style.css?v={css_v}">{mathjax}
  </head>
  <body>
    <div class="site-shell">
      <header class="site-header">
        <a class="site-name" href="/">{esc(SITE_TITLE)}</a>
        <span class="site-typed" aria-hidden="true"><span id="site-typed-text"></span><span class="caret">|</span></span>
        <p class="site-tagline">{esc(SITE_DESC)}</p>
      </header>
      <main>
        {content}
      </main>
    </div>
    {TYPED_SCRIPT}
  </body>
</html>"""


def render_post(page):
    toc_items = ""
    for item in page.get("toc") or []:
        children = ""
        if item.get("children"):
            lis = "".join(
                f'<li><a href="{esc(c["url"])}">{esc(c["title"])}</a></li>'
                for c in item["children"]
            )
            children = f'<ul class="toc-subsections">{lis}</ul>'
        toc_items += (
            f'<li class="toc-section"><a class="toc-section-link" '
            f'href="{esc(item["url"])}">{esc(item["title"])}</a>{children}</li>'
        )

    cats = page.get("categories") or []
    eyebrow = " · ".join(esc(c) for c in cats)
    if eyebrow:
        eyebrow += " · "
    eyebrow += fmt_date(page["date"])

    desc = (
        f'<p class="article-description">{esc(page["description"])}</p>'
        if page.get("description") else ""
    )

    content = f"""<div class="article-layout">
  <aside class="article-toc" id="article-toc">
    <button class="toc-toggle" type="button" aria-expanded="false" aria-controls="toc-navigation">
      <span class="toc-menu-icon" aria-hidden="true">&#9776;</span>
      <span>In this section</span>
    </button>
    <nav class="toc-navigation" id="toc-navigation" aria-label="Table of contents">
      <p class="toc-heading">IN THIS SECTION</p>
      <ul>{toc_items}</ul>
    </nav>
  </aside>
  <article class="article">
    <header class="article-header">
      <p class="eyebrow">{eyebrow}</p>
      <h1 id="article-start">{esc(page["title"])}</h1>
      {desc}
    </header>
    <div class="prose">
      {page["content_html"]}
    </div>
  </article>
</div>
<script>
  (() => {{
    const sidebar = document.getElementById("article-toc");
    const toggle = sidebar?.querySelector(".toc-toggle");
    const navigation = sidebar?.querySelector(".toc-navigation");
    if (!sidebar || !toggle || !navigation) return;
    toggle.addEventListener("click", () => {{
      const isOpen = sidebar.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(isOpen));
    }});
    navigation.addEventListener("click", (event) => {{
      if (event.target.closest("a")) {{
        sidebar.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      }}
    }});
    document.addEventListener("keydown", (event) => {{
      if (event.key === "Escape") {{
        sidebar.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      }}
    }});
  }})();
</script>"""
    return render_default(page["title"], page.get("description"), content,
                          math=page.get("math"))


def render_index(posts):
    items = ""
    for p in posts:
        cats = p.get("categories") or []
        meta = fmt_date(p["date"])
        if cats:
            meta += " · " + ", ".join(esc(c) for c in cats)
        desc = (
            f'<p class="post-description">{esc(p["description"])}</p>'
            if p.get("description") else ""
        )
        items += f"""<article class="post-item">
          <h2><a href="{p["url"]}">{esc(p["title"])}</a></h2>
          <p class="post-meta">{meta}</p>
          {desc}
        </article>"""
    body = f"""<section class="home">
  <div class="post-list">{items}</div>
</section>"""
    return render_default(SITE_TITLE, SITE_DESC, body)


def write(dest, content):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w") as f:
        f.write(content)


def main():
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    posts = []
    for name in sorted(os.listdir(os.path.join(SITE, "_posts")), reverse=True):
        if name.endswith(".md"):
            posts.append(read_post(os.path.join(SITE, "_posts", name)))

    for p in posts:
        write(os.path.join(OUT, p["url"].lstrip("/"), "index.html"), render_post(p))
    write(os.path.join(OUT, "index.html"), render_index(posts))

    shutil.copytree(os.path.join(SITE, "assets"),
                    os.path.join(OUT, "assets"))
    shutil.copy(os.path.join(SITE, "favicon.svg"),
                os.path.join(OUT, "favicon.svg"))
    print(f"Built {len(posts)} post(s) -> {OUT}")


if __name__ == "__main__":
    sys.exit(main())
