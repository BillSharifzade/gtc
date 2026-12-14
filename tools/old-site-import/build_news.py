#!/usr/bin/env python3
"""Step 3 of the import: turns the old site's blog posts (saved by `fetch.py --posts`) into news items «Статья».

    python3 tools/old-site-import/build_news.py           # writes api/seed/news.json
    python3 tools/old-site-import/build_news.py --check   # prints the Russian blocks and writes nothing

A post becomes text blocks: every heading (h2–h6) starts a block, paragraphs stay paragraphs, and a list item
becomes a paragraph of its own («— …», or «1. …» in a numbered list), because a text block holds a heading
and paragraphs only. A post keeps its slug and date; build_seed.py redirects its old address here.

The old blog is in Russian only. The English text is in news_en.json next to this script, written by hand
block for block (title, excerpt, then a heading and text per block). A post without an entry there gets no
English, and the English site shows it in Russian.
"""
import html.parser, json, os, re, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get('OLD_SITE_CACHE', os.path.join(HERE, '..', '..', '.tmp', 'old-site'))
SEED = os.path.join(HERE, '..', '..', 'api', 'seed')
NS = uuid.UUID('0d6c3f5e-8a1b-4f4e-9c51-3b6f0e2a9d17')   # ids are derived from old post ids, so a re-run keeps them


def clean(s):
    return re.sub(r'\s+', ' ', s).strip()


def low(s):
    """Lower-cases the first letter after a dash or colon, unless the word is an abbreviation (WPA3, SSID)."""
    return s[0].lower() + s[1:] if len(s) > 1 and s[0].isupper() and s[1].islower() else s


def join(lead, rest, sep=' — '):
    """«Название» + «Описание» from a bold lead and the text after it."""
    if not lead or not rest:
        return clean(f'{lead} {rest}')
    if re.match(r'^[—–:.,;)-]', rest) or re.search(r'[—–:(-]$', lead):
        return clean(f'{lead} {rest}')
    return f'{lead}{sep}{low(rest)}'


class Post(html.parser.HTMLParser):
    """Reads a post's HTML into [heading, [paragraph, ...]] blocks.

    Headings are h2–h6, and also a short paragraph that is bold from start to end (the old editor's way of
    writing a subheading). A list item becomes a paragraph of its own; a one-item list whose item is only a bold
    label is the title of the paragraph that follows it (the old blog wrote "tips" that way)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = [['', []]]
        self.lists = []      # [ordered, [items]] per open list
        self.tag = None      # the element being read: h2..h6, p or li
        self.segs = []       # [text, bold] pieces of that element
        self.bold = 0
        self.label = None    # a bold-only one-item list waiting for its paragraph

    def handle_starttag(self, tag, attrs):
        if tag in ('ul', 'ol'):
            self.lists.append([tag == 'ol', []])
        elif tag in ('h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li'):
            self.tag, self.segs, self.bold = tag, [], 0
        elif tag in ('strong', 'b'):
            self.bold += 1
        elif tag == 'br' and self.tag:
            self.segs.append([' ', False])

    def handle_data(self, data):
        if self.tag:
            self.segs.append([data, self.bold > 0])

    def para(self, text):
        if self.label:
            text, self.label = join(self.label, text, ': '), None
        self.blocks[-1][1].append(text)

    def handle_endtag(self, tag):
        if tag in ('strong', 'b'):
            self.bold = max(0, self.bold - 1)
        elif tag in ('ul', 'ol') and self.lists:
            ordered, items = self.lists.pop()
            if len(items) == 1 and items[0][1] and not items[0][2]:
                self.label = '— ' + items[0][1]           # «— Скрытие SSID» + the next paragraph
                return
            for i, (text, _, _) in enumerate(items):
                self.para(f'{i + 1}. {text}' if ordered and len(items) > 1 else f'— {text}')
        elif tag == self.tag:
            lead_n = 0
            while lead_n < len(self.segs) and (self.segs[lead_n][1] or not self.segs[lead_n][0].strip()):
                lead_n += 1
            lead = clean(''.join(s for s, _ in self.segs[:lead_n]))
            rest = clean(''.join(s for s, _ in self.segs[lead_n:]))
            whole = clean(''.join(s for s, _ in self.segs))
            self.tag, self.segs = None, []
            if not whole:
                return
            if tag.startswith('h') or (tag == 'p' and not rest and len(whole) <= 100 and not re.search(r'[.:;!]$', whole)):
                self.label = None
                self.blocks.append([whole, []])
            elif tag == 'li' and self.lists:
                item = re.sub(r'^[—–-]\s*', '', join(lead, rest))
                self.lists[-1][1].append((item, lead, rest))
            else:
                self.para(whole)

    def result(self):
        """Blocks with a heading and no text take in the short blocks after them (Этап 1 … Этап 5)."""
        out = []
        for h, ps in self.blocks:
            if out and out[-1][2] and len(ps) == 1:
                out[-1][1].append(join(h, ps[0], ': ') if h else ps[0])
                continue
            out.append([h, list(ps), bool(h) and not ps])
        return [(h, ps) for h, ps, _ in out if h or ps]


def excerpt(first, limit=220):
    """The first paragraph, cut at the last full sentence that fits."""
    if len(first) <= limit:
        return first
    cut = first[:limit]
    end = max(cut.rfind('. '), cut.rfind('? '), cut.rfind('! '))
    return cut[:end + 1] if end > 60 else cut.rsplit(' ', 1)[0] + '…'


def main():
    check = '--check' in sys.argv[1:]
    posts = json.load(open(os.path.join(CACHE, 'content', 'posts.json'), encoding='utf-8'))
    en_file = os.path.join(HERE, 'news_en.json')
    en = json.load(open(en_file, encoding='utf-8')) if os.path.exists(en_file) else {}
    out = []
    for p in sorted(posts, key=lambda p: p['date'], reverse=True):
        parser = Post()
        parser.feed(p['content']['rendered'])
        blocks = parser.result()
        title = clean(html.unescape(re.sub(r'<[^>]+>', '', p['title']['rendered'])))
        first = next(x for _, ps in blocks for x in ps)
        item = {'title': {'ru': title}, 'excerpt': {'ru': excerpt(first)},
                'blocks': [{'type': 'text', 'heading': {'ru': h}, 'text': {'ru': '\n\n'.join(ps)}} for h, ps in blocks]}
        tr = en.get(p['slug'])
        if tr:
            if len(tr['blocks']) != len(item['blocks']):
                sys.exit(f"news_en.json: {p['slug']} has {len(tr['blocks'])} blocks, the post has {len(item['blocks'])}")
            item['title']['en'], item['excerpt']['en'] = tr['title'], tr['excerpt']
            for b, t in zip(item['blocks'], tr['blocks']):
                b['heading']['en'], b['text']['en'] = t['heading'], t['text']
        if check:
            print(f"===== {p['slug']} ({p['date'][:10]}) {'with English' if tr else 'NO ENGLISH'}\n# {title}\n> {item['excerpt']['ru']}")
            for i, b in enumerate(item['blocks']):
                print(f"[{i}] ## {b['heading']['ru']}\n{b['text']['ru']}\n")
        out.append({'id': str(uuid.uuid5(NS, str(p['id']))), 'slug': p['slug'], 'kind': 'article', 'date': p['date'][:10],
                    **item, 'cover': '', 'pinned': False, 'registration': False, 'status': 'published'})
    print(f'{len(out)} articles, {sum(1 for p in posts if p["slug"] in en)} with English')
    if not check:
        json.dump(out, open(os.path.join(SEED, 'news.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('wrote news.json', len(out))


if __name__ == '__main__':
    main()
