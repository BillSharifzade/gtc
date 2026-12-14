#!/usr/bin/env python3
"""Step 1 of the import: saves what the old site (greentraincenter.com, WordPress) knows about its courses and its blog.

    python3 tools/old-site-import/fetch.py            # into .tmp/old-site/ (resumable; about an hour, the old server is slow)
    python3 tools/old-site-import/fetch.py --posts    # only the blog posts (a few seconds), for build_news.py

It reads the course and category lists from the WordPress content API and then every course page,
one request at a time, plus the blog posts. Nothing is written to the old site.

The old site's HTTPS certificate expired on 2026-12-08 and was renewed by 2026-12-14. If it lapses again,
OLD_SITE_INSECURE=1 reads the site without checking the certificate.
"""
import json, os, subprocess, sys, time

SITE = os.environ.get('OLD_SITE', 'https://greentraincenter.com')
OUT = os.environ.get('OLD_SITE_CACHE', os.path.join(os.path.dirname(__file__), '..', '..', '.tmp', 'old-site'))
UA = 'Mozilla/5.0 (X11; Linux x86_64) site-migration'
CURL = ['curl', '-sS', '-m', '90', '-A', UA] + (['-k'] if os.environ.get('OLD_SITE_INSECURE') == '1' else [])

def get_json(url):
    r = subprocess.run(CURL + [url], capture_output=True)
    if r.returncode != 0: sys.exit(f'cannot read {url}: {r.stderr.decode()[:200]}')
    return json.loads(r.stdout.decode('utf-8'))

def all_of(base, lang, fields):
    out = []
    for page in range(1, 50):
        d = get_json(f'{SITE}/wp-json/wp/v2/{base}?per_page=100&page={page}&lang={lang}&_fields={fields}')
        if not isinstance(d, list) or not d: break
        out += d
        if len(d) < 100: break
        time.sleep(0.4)
    return out

def fetch_posts():
    """The blog (Russian only): build_news.py turns its posts into news items of the kind «Статья»."""
    posts = get_json(f'{SITE}/wp-json/wp/v2/posts?per_page=100&_fields=id,slug,link,date,title,excerpt,content')
    os.makedirs(os.path.join(OUT, 'content'), exist_ok=True)
    json.dump(posts, open(os.path.join(OUT, 'content', 'posts.json'), 'w'), ensure_ascii=False, indent=1)
    print(f'blog: {len(posts)} posts', flush=True)

def main():
    os.makedirs(os.path.join(OUT, 'pages'), exist_ok=True)
    fields = 'id,slug,link,title,lang,translations,course_category,featured_media,date,modified,status,menu_order'
    courses = all_of('courses', 'ru', fields) + all_of('courses', 'en', fields)
    json.dump(courses, open(os.path.join(OUT, 'courses.json'), 'w'), ensure_ascii=False, indent=1)
    cats = {c['id']: c for lang in ('ru', 'en') for c in all_of('course_category', lang, 'id,slug,name,parent,count,link')}
    json.dump(list(cats.values()), open(os.path.join(OUT, 'categories.json'), 'w'), ensure_ascii=False, indent=1)
    print(f'lists: {len(courses)} courses, {len(cats)} categories', flush=True)
    fetch_posts()
    ok = had = bad = 0
    for c in courses:
        fn = os.path.join(OUT, 'pages', f"{c['id']}.html")
        if os.path.exists(fn) and os.path.getsize(fn) > 20000: had += 1; continue
        for attempt in range(4):
            r = subprocess.run(CURL + ['-o', fn + '.part', '-w', '%{http_code}', c['link']], capture_output=True, text=True)
            if r.stdout == '200' and os.path.exists(fn + '.part') and os.path.getsize(fn + '.part') > 20000:
                os.replace(fn + '.part', fn); ok += 1; break
            time.sleep(3 * (attempt + 1))
        else:
            bad += 1; print('failed:', c['id'], c['link'], r.stdout, r.stderr[:120], flush=True)
        time.sleep(0.4)
    print(f'pages: fetched={ok} already={had} failed={bad}', flush=True)
    if bad: sys.exit(1)

if __name__ == '__main__':
    fetch_posts() if '--posts' in sys.argv[1:] else main()
