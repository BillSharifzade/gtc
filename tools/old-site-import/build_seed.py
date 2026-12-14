#!/usr/bin/env python3
"""Step 2 of the import: turns the saved old site (see fetch.py) into the starting content in api/seed/.

    python3 tools/old-site-import/build_seed.py           # writes vendors, categories, courses, dates and redirects (blog posts included)
    python3 tools/old-site-import/build_seed.py --check   # only prints what it would write and what looks odd

What comes from the old site: course names in both languages, codes, durations, prices, upcoming dates,
«Этот курс поможет», the programme, «Вы научитесь», prerequisites, the vendor and the category.
What the old site does not have and is derived by rule here: the level (see level_of), the subject area
(DIRECTION) and the exam number (found in the text when it is written there). Review those in the admin panel.
"""
import collections, datetime, difflib, html, json, os, re, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from extract import course as read_page, duration, dates, price  # noqa: E402

CACHE = os.environ.get('OLD_SITE_CACHE', os.path.join(HERE, '..', '..', '.tmp', 'old-site'))
SEED = os.path.join(HERE, '..', '..', 'api', 'seed')
TODAY = datetime.date.fromisoformat(os.environ['IMPORT_TODAY']) if os.environ.get('IMPORT_TODAY') else datetime.date.today()
HORIZON = datetime.timedelta(days=183)
NS = uuid.UUID('6f1c1a0e-5a53-4a43-9a07-0b3f1f6f7c11')   # ids are derived from old post ids, so a re-run keeps them

# ---------- vendors: the second level of the old category tree ----------
VENDOR_OF = {
    'cisco': 'cisco', 'cisco-courses-in-english': 'cisco',
    'vmware': 'vmware', 'vmware-courses-in-english': 'vmware',
    'https-greentraincenter-com-fortinet': 'fortinet', 'fortinet-courses': 'fortinet',
    'kursy-huawei': 'huawei', 'huawei-courses': 'huawei',
    'citrix': 'citrix', 'citrix-courses-in-english': 'citrix',
    'netapp': 'netapp', 'netapp-courses-in-english': 'netapp',
    'kursy-sobstvennoj-razrabotki': 'gtc', 'self-developed-courses': 'gtc',
}
HOME_FLAGS = {'na-glavnoj-stranicze', 'on-the-home-page'}
# id: (position, kind, name, description ru, description en, catalog filters)
F = lambda **k: {'cat': True, 'dir': False, 'lvl': True, 'len': False, 'ex': True, 'dated': True, **k}
VENDORS = {
    'cisco': (0, 'authorized', 'Cisco', 'Сети, безопасность, центры обработки данных, коллаборация и автоматизация. Авторизованные курсы по официальным материалам.', 'Networking, security, data centers, collaboration and automation. Authorized courses on official materials.', F()),
    'vmware': (1, 'authorized', 'VMware', 'vSphere, NSX, vSAN и Horizon — виртуализация от установки до поиска неисправностей.', 'vSphere, NSX, vSAN and Horizon: virtualization from installation to troubleshooting.', F()),
    'fortinet': (2, 'authorized', 'Fortinet', 'FortiGate и Security Fabric: сетевая безопасность с практическими лабораторными работами.', 'FortiGate and the Security Fabric: network security with hands-on labs.', F()),
    'huawei': (3, 'technology', 'Huawei', 'Datacom, Storage, Transmission и WLAN: подготовка к сертификациям HCIA, HCIP и HCIE.', 'Datacom, Storage, Transmission and WLAN: preparation for the HCIA, HCIP and HCIE certifications.', F()),
    'citrix': (4, 'authorized', 'Citrix', 'Виртуальные приложения и рабочие столы, сетевые решения Citrix ADC.', 'Virtual apps and desktops, and Citrix ADC networking.', F(ex=False)),
    'netapp': (5, 'authorized', 'NetApp', 'Системы хранения ONTAP: администрирование кластера и защита данных.', 'ONTAP storage systems: cluster administration and data protection.', F(ex=False)),
    'gtc': (6, 'own', {'ru': 'Курсы GTC', 'en': 'GTC courses'}, 'Собственные программы центра: кибербезопасность, беспроводные сети, ITIL и подготовка к CISSP.', "The center's own programs: cybersecurity, wireless networks, ITIL and CISSP preparation.", F(cat=False, dir=True)),
}
# Subject area by category name (lower case, the first match wins), then by vendor
DIRECTION = [
    ('security', 'security'), ('collaboration', 'collaboration'), ('data center', 'datacenter'), ('storage', 'datacenter'),
    ('data protection', 'datacenter'), ('digital workspace', 'datacenter'), ('networking', 'networks'), ('automation', 'networks'),
    ('datacom', 'networks'), ('transmission', 'networks'), ('wlan', 'networks'),
]
VENDOR_DIRECTION = {'cisco': 'networks', 'vmware': 'datacenter', 'fortinet': 'security', 'huawei': 'networks', 'citrix': 'datacenter', 'netapp': 'datacenter'}
OWN_DIRECTION = [(r'itil', 'itsm'), (r'cissp|cyber|кибер|безопасн|secur|firewall', 'security')]
# The order of categories inside a vendor: these names first (as the vendors list them), Fortinet's levels by number,
# the rest by how many courses they hold
CATEGORY_ORDER = ['networking', 'security', 'data center', 'collaboration', 'automation', 'datacom', 'storage', 'transmission', 'wlan', 'digital workspace', 'storage systems', 'data protection']

CYR = re.compile('[А-Яа-яЁё]')
T = lambda post: re.sub(r'[\s\u00a0\u202f]+', ' ', html.unescape(post['title']['rendered'])).strip()
squeeze = lambda s: re.sub(r'\s+', ' ', s).strip()


def slugify(text, limit=70):
    s = re.sub(r'[^a-z0-9]+', '-', text.lower().replace('&', ' and ').replace('+', ' plus ')).strip('-')
    return s[:limit].rstrip('-')


# ---------- titles ----------
def code_of(title):
    """«… (CCNA)» → CCNA. Brackets with ordinary words, like «(from Zero to Hero)», are not a code."""
    m = re.search(r'\(([^()]{2,24})\)\s*$', title)
    if not m: return ''
    k = m.group(1).strip()
    ok = re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._+/-]{1,18}', k) and (re.search(r'[A-Z]{2}', k) or re.search(r'\d', k))
    return k if ok else ''


def without_code(title, code):
    return squeeze(title.replace(f'({code})', ' ')) if code else squeeze(title)


def dedupe(words):
    out = []
    for w in words:
        if not out or out[-1].lower() != w.lower(): out.append(w)
    return out


def drop_echo(title):
    """«Implementing Cisco Secure Firewall (Cisco Secure Firewall)» → without the brackets that only repeat the name."""
    m = re.search(r'\s*\(([^()]+)\)\s*$', title)
    return title[:m.start()].strip() if m and m.group(1).strip().lower() in title[:m.start()].lower() else title


def names(ru_title, en_title):
    """(title, russian name, code) of a course.

    The old site writes a Russian title in one of two ways:
      A. «Русское название English Name (CODE)» — the English name is cut off and becomes the title;
      B. «Администрирование Citrix Provisioning 7 (CWS-316)» — Russian with product names in it: all of it is the Russian name.
    A title without Cyrillic letters is the course's name in both languages.
    """
    code = code_of(ru_title) or (code_of(en_title) if CYR.search(ru_title) else '')
    ru, en = drop_echo(without_code(ru_title, code)), drop_echo(without_code(en_title, code))
    if not CYR.search(ru):
        return ru, '', code
    words = ru.split()
    last = max(i for i, w in enumerate(words) if CYR.search(w))
    head, tail = words[:last + 1], words[last + 1:]
    # «VMware vSphere 8: Поиск и устранение неполадок Troubleshooting V8»: the product in front belongs to both names
    k = next((i for i, w in enumerate(head) if w.endswith(':')), -1)
    prefix = head[:k + 1] if k >= 0 and not any(CYR.search(w) for w in head[:k + 1]) else []
    said = lambda i: [' '.join(tail[i:])] + ([' '.join(prefix + tail[i:])] if prefix and tail[i:] else [])
    if en:
        sim = lambda i: max(difflib.SequenceMatcher(None, x.lower(), en.lower()).ratio() for x in said(i))
        best = max(range(len(tail) + 1), key=lambda i: (round(sim(i), 4), -i))
        if sim(best) >= 0.85:                                              # way A
            # brand words between the two names («… решений Cisco Cisco Implementing …») stay with the Russian name,
            # but never a word like «Understanding», which starts the English one
            moved = tail[:best]
            cut = next((i for i, w in enumerate(moved) if re.fullmatch(r'[A-Z][a-z]+ing', w)), len(moved))
            return en, ' '.join(dedupe(head + moved[:cut])).rstrip(' :-–—'), code
        return en, ru, code                                                # way B
    if tail and (prefix or len(tail) >= 3):                                # way A without an English page
        return said(0)[-1], ' '.join(dedupe(head)).rstrip(' :-–—'), code
    return ru, '', code                                                    # a Russian title only


# ---------- rules for what the old site does not say ----------
def level_of(vendor, category, title, russian, code):
    t = f'{title} {russian}'.lower()
    if vendor == 'huawei':
        return 'entry' if 'hcia' in t else 'expert' if 'hcie' in t else 'pro'
    if vendor == 'fortinet':
        m = re.search(r'nse\s*(\d)', category.lower())
        n = int(m.group(1)) if m else 0
        return 'entry' if 1 <= n <= 3 else 'basic' if n == 4 else 'expert' if n >= 7 else 'pro'
    if code.upper() == 'CCNA' or re.search(r'bootcamp|from zero|с нуля|молодого бойца', t): return 'entry'
    if re.search(r'fundamentals|foundation|introduction|introducing|essentials|understanding|основы|введение|install, configure, manage|what.s new', t): return 'basic'
    if re.search(r'advanced|углубл|продвинут|expert|architect|cissp', t): return 'expert'
    if vendor == 'vmware' and re.search(r'troubleshoot|устранение|optimi[sz]e|оптимизац|operate, scale|design|проектирован', t): return 'expert'
    return 'pro'


def direction_of(vendor, category, title, russian):
    if vendor == 'gtc':
        t = f'{title} {russian}'.lower()
        return next((d for pat, d in OWN_DIRECTION if re.search(pat, t)), 'networks')
    c = category.lower()
    return next((d for key, d in DIRECTION if key in c), VENDOR_DIRECTION.get(vendor, 'networks'))


EXAM = [r'\b\d{3}-\d{3}(?:\s+[A-Z][A-Z0-9-]{2,9})?\b', r'\b\dV0-\d{2}\.\d{2}\b', r'\b1Y0-\d{3}\b', r'\bNS0-\d{3}\b', r'\bH\d{2}-\d{3}\b']
def exam_of(texts):
    """An exam number written in the course text: «… (200-301 CCNA)»."""
    for t in texts:
        if not re.search(r'экзамен|exam', t, re.I): continue
        for pat in EXAM:
            m = re.search(pat, t)
            if m: return m.group(0)
    return ''


def session_start(fact, days):
    """«07.12 - 11.12» → the date of the first day: the nearest such day from today on.

    The old pages give no year and keep dates long after they pass, so a day more than half a year ahead
    is really a date that has gone by (see HORIZON where it is used)."""
    got = dates(fact or '')
    if not got: return None
    (d, m, y), _ = got
    try:
        if y: return datetime.date(int(y) + (2000 if len(y) == 2 else 0), m, d)
        this = datetime.date(TODAY.year, m, d)
        return this if this >= TODAY else datetime.date(TODAY.year + 1, m, d)
    except ValueError:
        return None


# ---------- the build ----------
def main():
    check = '--check' in sys.argv
    posts = json.load(open(os.path.join(CACHE, 'courses.json')))
    cats = {c['id']: c for c in json.load(open(os.path.join(CACHE, 'categories.json')))}
    by_id = {p['id']: p for p in posts}
    odd = collections.defaultdict(list)

    def chain(term):
        out = []
        while term and term in cats: out.append(cats[term]); term = cats[term]['parent']
        return out[::-1]                                   # language > vendor > category

    # Every Russian post is a course; its English version is the post it names, or one that names it
    claims = {p['translations'].get('ru'): p for p in posts if p['lang'] == 'en' and p['translations'].get('ru')}
    courses, used_en = [], set()
    for ru in (p for p in posts if p['lang'] == 'ru'):
        en = by_id.get(ru['translations'].get('en')) or claims.get(ru['id'])
        if en: used_en.add(en['id'])
        courses.append((ru, en))
    # English courses whose Russian version was taken off the old site (older product versions): kept, but hidden
    hidden = [p for p in posts if p['lang'] == 'en' and p['id'] not in used_en and p['translations'].get('ru') not in by_id]
    courses += [(None, en) for en in hidden]

    def page(post):
        fn = os.path.join(CACHE, 'pages', f"{post['id']}.html")
        if not os.path.exists(fn): odd['page not downloaded'].append(post['link']); return None
        return read_page(open(fn, encoding='utf-8', errors='replace').read())

    # Categories: the Russian and the English term of one category are joined by their name without «Курсы»/«Courses»
    def cat_key(name):
        n = squeeze(re.sub(r'^\s*-\s*|^курсы\s+|\s+courses\s*$', '', html.unescape(name), flags=re.I))
        return {'vmware для конечных пользователей': 'VMware for End Users', 'vmware courses for end users': 'VMware for End Users'}.get(n.lower(), n)
    RU_NAME = {'VMware for End Users': 'VMware для конечных пользователей'}

    out_courses, out_sessions, redirects, cat_rows, slugs = [], [], {}, {}, set()
    for ru, en in courses:
        main = ru or en                                    # the post the course is read from
        terms = [chain(t) for t in set(main['course_category']) | set(en['course_category'] if en else [])]
        vendor = next((VENDOR_OF[c[1]['slug']] for c in terms if len(c) > 1 and c[1]['slug'] in VENDOR_OF), None)
        if not vendor: odd['no vendor'].append(T(main)); continue
        on_home = any(c[-1]['slug'] in HOME_FLAGS for c in terms)
        leafs = sorted({cat_key(c[2]['name']) for c in terms if len(c) > 2 and c[1]['slug'] in VENDOR_OF and VENDOR_OF[c[1]['slug']] == vendor})
        if len(leafs) > 1:
            # «Fortinet Technical Training» also holds courses of an NSE level: the level is the more exact place
            exact = [x for x in leafs if 'technical training' not in x.lower()]
            leafs = exact or leafs
            # «VMware vSAN 8: …» filed under both vSAN 7 and vSAN 8: the one the title names
            named = [x for x in leafs if re.sub(rf'^{vendor}\s+', '', x, flags=re.I).lower() in T(main).lower()]
            if len(named) == 1: leafs = named
            elif len(leafs) > 1: odd['several categories, the first is used'].append(f'{T(main)[:60]} → {leafs}')
        category = leafs[0] if leafs else ''
        cat_id = ''
        if category and vendor != 'gtc':
            cat_id = slugify(category if category.lower().startswith(vendor) else f'{vendor} {category}', 40)
            cat_rows.setdefault(cat_id, {'id': cat_id, 'vendor_id': vendor, 'name': {'ru': RU_NAME.get(category, category), 'en': category}})

        if ru and en and code_of(T(ru)) and code_of(T(en)) and code_of(T(ru)).lower() != code_of(T(en)).lower() and CYR.search(T(ru)):
            odd['the English page is about another course (other code): ignored'].append(f'{T(ru)[:70]} ≠ {T(en)[:60]}')
            used_en.discard(en['id']); en = None
        title, russian, code = names(T(main), T(en) if en else '')
        if vendor == 'huawei' and not code:
            m = re.match(r'HCI[AEP]-[A-Za-z]+(?: Center)?', title)
            code = title if len(title) <= 22 else (m.group(0) if m else '')
        base = slugify(code) if code and not (vendor == 'huawei' and code != title) else slugify(title if not CYR.search(title) else (en or ru)['slug'])
        slug, n = base or f"course-{main['id']}", 2
        while slug in slugs: slug, n = f'{base}-{n}', n + 1
        slugs.add(slug)

        p_ru, p_en = page(main), page(en) if ru and en else None
        if not p_ru: continue
        fact = lambda p, *keys: next((p['facts'][k] for k in keys if p and k in p['facts']), '')
        dur = (duration(fact(p_ru, 'Длительность', 'Duration')) or duration(fact(p_en, 'Duration', 'Длительность'))
               or duration(fact(p_ru, 'Дата', 'Date')) or duration(fact(p_en, 'Date', 'Дата')))    # a few pages have the duration on the date line
        if not dur: odd['no duration, 5 days assumed'].append(f'{slug}: {fact(p_ru, "Длительность")!r}'); dur = (5, 40)
        days, hours = min(60, dur[0]), min(600, dur[1])
        money = price(fact(p_ru, 'Цена', 'Price')) or price(fact(p_en, 'Price', 'Цена'))
        if money and money[1] == '?': odd['price without a currency (not imported)'].append(f'{slug}: {fact(p_ru, "Цена")!r}'); money = None

        # A few English pages of the old site still hold the Russian text: that is not a translation
        def english(items, what):
            if items and sum(1 for x in items if CYR.search(x)) * 2 > len(items):
                odd['the English page has Russian text (left untranslated)'].append(f'{slug}: {what}'); return []
            return items

        def both(key, joined=False):
            a, b = (p_ru.get(key) or []), english((p_en or {}).get(key) or [], key)
            if joined: return {'ru': '\n'.join(a), **({'en': '\n'.join(b)} if b else {})}
            return {'ru': a, **({'en': b} if b else {})}
        # The two languages were written separately and often differ in length: item N carries the Russian item N and
        # the English item N, and the site shows each language its own items (see `program_for` in api/src/i18n.rs)
        listed = lambda p: (p.get('program') or []) + [{'title': n, 'topics': []} for n in p.get('program_notes') or []] if p else []
        prog_ru, prog_en = listed(p_ru), listed(p_en)
        if not english([m['title'] for m in prog_en], 'program'): prog_en = []
        if prog_en and len(prog_en) != len(prog_ru): odd['programme length differs between languages (each language keeps its own)'].append(f'{slug}: {len(prog_ru)} / {len(prog_en)} items')
        blank = {'title': '', 'topics': []}
        program = [
            {'title': {'ru': a['title'], **({'en': b['title']} if prog_en else {})}, 'topics': {'ru': a['topics'], **({'en': b['topics']} if prog_en else {})}}
            for a, b in ((prog_ru[i] if i < len(prog_ru) else blank, prog_en[i] if i < len(prog_en) else blank) for i in range(max(len(prog_ru), len(prog_en))))
        ]
        for key in ('goals', 'program', 'outcomes'):
            if not p_ru.get(key): odd[f'no «{key}» on the old page'].append(slug)
        if p_ru['unknown']: odd['text outside the known sections (not imported)'].append(f"{slug}: {p_ru['unknown'][:2]}")

        cid = str(uuid.uuid5(NS, f"course-{main['id']}"))
        out_courses.append({
            'id': cid, 'slug': slug, 'code': code, 'short_name': '', 'vendor_id': vendor, 'category_id': cat_id or None,
            'direction_id': direction_of(vendor, category, title, russian),
            'title': {'ru': title, **({'en': title} if not CYR.search(title) else {})},
            'subtitle': {'ru': russian},
            'description': {'ru': ''},
            'goals': both('goals'), 'outcomes': both('outcomes'),
            'audience': {'ru': []}, 'prerequisites': both('prerequisites', joined=True),
            'program': program,
            'exam': exam_of((p_ru.get('goals') or []) + (p_ru.get('outcomes') or [])),
            'level': level_of(vendor, category, title, russian, code), 'days': days, 'hours': hours,
            'price': money[0] if money else None, 'currency': money[1] if money else 'USD',
            'cover': '', 'published': ru is not None, 'show_catalog': True, 'show_home': True, 'show_schedule': True, 'seo': {},
            '_home': on_home, '_old': main['id'],
        })
        when = fact(p_ru, 'Дата', 'Date') or fact(p_en, 'Date', 'Дата')
        start = session_start(when, days)
        if start and TODAY <= start <= TODAY + HORIZON and ru:
            out_sessions.append({'id': str(uuid.uuid5(NS, f"session-{ru['id']}-{start}")), 'course_id': cid, 'starts_on': start.isoformat(),
                                 'office_id': None, 'mode': 'online', 'seats': 12, 'booked': 0, 'auto_seats': True, '_slug': slug})
        elif start:
            odd['date already passed (not imported)'].append(f'{slug}: {when}')

        path = lambda link: re.sub(r'^https?://[^/]+', '', link).rstrip('/')
        if ru:
            if path(ru['link']) != f'/courses/{slug}': redirects[path(ru['link'])] = f'/courses/{slug}'
            if en and path(en['link']) != f'/en/courses/{slug}': redirects[path(en['link'])] = f'/en/courses/{slug}'
            ru['_slug'] = slug
        else:                                              # a hidden course has no page: its old address leads to the vendor's courses
            redirects[path(en['link'])] = f'/en/courses?v={vendor}'

    # English posts that are not the chosen translation still have addresses people may have saved
    for p in posts:
        if p['lang'] == 'en' and p['id'] not in used_en and p not in hidden:
            target = by_id.get(p['translations'].get('ru'), {}).get('_slug')
            if target: redirects[re.sub(r'^https?://[^/]+', '', p['link']).rstrip('/')] = f'/en/courses/{target}'
    if hidden: odd['English-only courses (Russian version unpublished on the old site): imported hidden'] = [T(p) for p in hidden]

    # Category and vendor pages of the old site
    for c in cats.values():
        ch = chain(c['id'])
        if len(ch) < 2 or ch[1]['slug'] not in VENDOR_OF: continue
        # Category addresses have no /en/ in them: an English category is one under «Courses in English»
        vendor, lang = VENDOR_OF[ch[1]['slug']], '/en' if ch[0]['slug'] == 'courses-in-english' else ''
        cat_id = slugify(cat_key(c['name']) if cat_key(c['name']).lower().startswith(vendor) else f"{vendor} {cat_key(c['name'])}", 40) if len(ch) > 2 else ''
        to = f'{lang}/courses?v={vendor}' + (f'&c={cat_id}' if cat_id in cat_rows else '')
        redirects[re.sub(r'^https?://[^/]+', '', c['link']).rstrip('/')] = to
    redirects.update({'/course_category/kursy-na-russkom-yazyke': '/courses', '/course_category/courses-in-english': '/en/courses',
                      '/course_category/kursy-sobstvennoj-razrabotki': '/courses?v=gtc', '/course_category/self-developed-courses': '/en/courses?v=gtc'})
    redirects.update({
        '/kursy': '/courses', '/cisco': '/courses?v=cisco', '/vmware': '/courses?v=vmware', '/avtorizovannye-kursy-fortinet': '/courses?v=fortinet',
        '/kursy-huawei': '/courses?v=huawei', '/glcource': '/courses?v=gtc', '/avtorizovannye-kursy-citrix': '/courses?v=citrix',
        '/avtorizovannye-kursy-netapp': '/courses?v=netapp', '/o-nas': '/about', '/about_us': '/about', '/kontakty': '/#contacts', '/kontakty-2': '/#contacts',
        '/contacts': '/#contacts', '/category/blog': '/news',
        '/en/our-courses': '/en/courses', '/en/avtorizirovannye-kursy-cisco-en': '/en/courses?v=cisco', '/en/vmware-authorized-courses': '/en/courses?v=vmware',
        '/en/fortinet-authorized-courses': '/en/courses?v=fortinet', '/en/huawei-courses': '/en/courses?v=huawei', '/en/gtc-courses-en': '/en/courses?v=gtc',
        '/en/citrix-authorized-courses': '/en/courses?v=citrix', '/en/netapp-authorized-courses': '/en/courses?v=netapp',
        '/en/about_us': '/en/about', '/en/contacts': '/en#contacts',
    })
    # Blog posts keep their slug as news items (build_news.py): /2025/02/21/<slug>/ becomes /news/<slug>
    posts_file = os.path.join(CACHE, 'content', 'posts.json')
    if os.path.exists(posts_file):
        for p in json.load(open(posts_file, encoding='utf-8')):
            redirects[re.sub(r'^https?://[^/]+', '', p['link']).rstrip('/')] = f"/news/{p['slug']}"
    # A redirect must not start at an address the new site serves itself, nor point at itself
    shown = {c['slug'] for c in out_courses if c['published']}
    live = {f'/courses/{s}' for s in shown} | {f'/en/courses/{s}' for s in shown} | {'/courses', '/en/courses', '/about', '/en/about', '/schedule', '/news'}
    redirects = {a: b for a, b in redirects.items() if a not in live and a != b.split('?')[0] and len(a) <= 300 and a.startswith('/') and len(a) > 1}

    # Order: featured on the old home page first, then by vendor and name. The home page shows the first ones.
    vendor_pos = {v: VENDORS[v][0] for v in VENDORS}
    out_courses.sort(key=lambda c: (not c['published'], not c['_home'], vendor_pos[c['vendor_id']], c['title']['ru'].lower()))
    in_use = {c['category_id'] for c in out_courses}
    shown_in = collections.Counter(c['category_id'] for c in out_courses if c['published'])
    def cat_order(c):
        bare = re.sub(rf"^{c['vendor_id']}\s+", '', c['name']['en'].lower())
        fixed = CATEGORY_ORDER.index(bare) if bare in CATEGORY_ORDER else 99
        natural = [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', bare)]
        return (vendor_pos[c['vendor_id']], fixed, 0 if c['vendor_id'] == 'fortinet' else -shown_in[c['id']], natural)
    cat_list = sorted((c for c in cat_rows.values() if c['id'] in in_use), key=cat_order)
    per_vendor = collections.Counter()
    for c in cat_list:
        c['position'] = per_vendor[c['vendor_id']]; per_vendor[c['vendor_id']] += 1
    vendors = [{'id': v, 'position': pos, 'name': name if isinstance(name, dict) else {'ru': name, 'en': name}, 'description': {'ru': dr, 'en': de}, 'kind': kind, 'filters': flt}
               for v, (pos, kind, name, dr, de, flt) in VENDORS.items() if any(c['vendor_id'] == v for c in out_courses)]

    # ---------- report ----------
    n = collections.Counter(c['vendor_id'] for c in out_courses)
    print(f"{len(out_courses)} courses ({sum(1 for c in out_courses if not c['published'])} hidden):", ', '.join(f'{v} {n[v]}' for v in VENDORS if n[v]))
    print(f"with English: {sum(1 for c in out_courses if c['goals'].get('en'))} | with price: {sum(1 for c in out_courses if c['price'])} | with exam number: {sum(1 for c in out_courses if c['exam'])} | with code: {sum(1 for c in out_courses if c['code'])}")
    print('levels:', dict(collections.Counter(c['level'] for c in out_courses)), '| directions:', dict(collections.Counter(c['direction_id'] for c in out_courses)))
    print(f'{len(cat_list)} categories | {len(out_sessions)} upcoming dates | {len(redirects)} redirects from old addresses')
    for s in sorted(out_sessions, key=lambda s: s['starts_on']): print('   date:', s['starts_on'], s['_slug'])
    for k, v in odd.items():
        print(f'-- {k}: {len(v)}')
        for x in v[:12]: print('     ', x)
    if check: return out_courses, cat_list, vendors, out_sessions, redirects

    for c in out_courses:
        for k in ('_home', '_old'): c.pop(k)
    for s in out_sessions: s.pop('_slug')
    def save(name, rows):
        json.dump(rows, open(os.path.join(SEED, name), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('wrote', name, len(rows))
    save('vendors.json', vendors)
    save('vendor_categories.json', cat_list)
    save('courses.json', out_courses)
    save('course_sessions.json', out_sessions)
    save('redirects.json', [{'from_path': a, 'to_path': b} for a, b in sorted(redirects.items())])


if __name__ == '__main__':
    main()
