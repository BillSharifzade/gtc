#!/usr/bin/env python3
"""Structured data of one old-site course page: facts (duration, dates, price) and the four content sections."""
import html, math, re
from parse import sections, clean, one_line

def items(body):
    """Top-level <li> blocks of a piece of HTML (nested lists stay inside their item)."""
    out, depth, start = [], 0, None
    for m in re.finditer(r'<(/?)(ul|ol|li)\b[^>]*>', body):
        closing, tag = m.group(1), m.group(2)
        if tag == 'li':
            if not closing:
                if depth == 1 and start is None: start = m.end()
            elif depth == 1 and start is not None:
                out.append(body[start:m.start()]); start = None
        elif not closing: depth += 1
        else: depth -= 1
    return out

def lines_of(fragment):
    """Text lines of a fragment: <br>, paragraphs and nested list items all break lines."""
    f = re.sub(r'</(p|li|div)>|<(ul|ol)\b[^>]*>', '\n', fragment)
    return [re.sub(r'\s+', ' ', x).strip(' •·-–—') for x in clean(f).split('\n') if re.sub(r'\s+', '', x)]

def plain_list(body):
    got = [one_line(x) for x in items(body)]
    return [x for x in got if x]

def program(body):
    """[{'title', 'topics'}]: an item that starts with a bold line and continues is a module with topics; otherwise a single topic."""
    out = []
    for li in items(body):
        m = re.match(r'\s*(?:<p[^>]*>)?\s*<(strong|b)\b[^>]*>(.*?)</\1>\s*(.*)$', li, re.S)
        rest = lines_of(m.group(3)) if m else []
        if m and rest and one_line(m.group(2)):
            out.append({'title': one_line(m.group(2)).rstrip(':'), 'topics': rest})
        else:
            ls = lines_of(li)
            if not ls: continue
            # an item with a nested list: its first line is the module, the rest are its topics
            # a footnote written inside the last item («… Device hardening<br>* Данные темы рассчитаны на …») is not a topic
            notes = []
            while len(ls) > 1 and ls[-1].startswith('*'): notes.insert(0, ls.pop())
            if re.search(r'<(ul|ol)\b', li) and len(ls) > 1: out.append({'title': ls[0].rstrip(':'), 'topics': ls[1:]})
            else: out.append({'title': ' '.join(ls), 'topics': []})   # a line break inside an item is only a wrapped sentence
            out += [{'title': n, 'topics': []} for n in notes]
    return out

def notes_after_list(body):
    """Text that follows the list in the same block, like «* Данные темы рассчитаны на самостоятельное изучение»."""
    tail = re.sub(r'^.*</(ul|ol)>', '', body, flags=re.S)
    return [x for x in lines_of(tail) if x]

def duration(text):
    d = re.search(r'(\d+(?:[.,]\d+)?)\s*(?:дн|день|дня|day)', text, re.I)
    h = re.search(r'(\d+)\s*(?:академических\s+|ак\.?\s*)?(?:час|hour)', text, re.I)
    days = float(d.group(1).replace(',', '.')) if d else None
    hours = int(h.group(1)) if h else None
    if days is None and hours is None: return None
    if days is None: days = hours / 8
    if hours is None: hours = round(days * 8)
    return max(1, math.ceil(days)), max(1, hours)

DATE = re.compile(r'(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s*(?:[-–—]|по)\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?')
def dates(text):
    m = DATE.search(text)
    if not m: return None
    return (int(m.group(1)), int(m.group(2)), m.group(3)), (int(m.group(4)), int(m.group(5)), m.group(6))

def price(text):
    t = text.replace(' ', ' ')
    m = re.search(r'(\d[\d ., ]*\d|\d)', t)
    if not m: return None
    raw = re.sub(r'[ ,.](?=\d{3}\b)', '', m.group(1)).replace(',', '.')
    try: amount = float(raw)
    except ValueError: return None
    cur = 'USD' if re.search(r'\$|usd|долл', t, re.I) else 'KZT' if re.search(r'тенге|₸|kzt', t, re.I) else 'KGS' if re.search(r'сом|kgs', t, re.I) else 'UZS' if re.search(r'сум|uzs', t, re.I) else 'TJS' if re.search(r'сомон|tjs', t, re.I) else '?'
    return amount, cur

RU = {'Этот курс поможет': 'goals', 'Программа курса': 'program', 'Вы научитесь': 'outcomes', 'Предварительные требования': 'prerequisites'}
EN = {'This course will help': 'goals', 'Course syllabus': 'program', 'You will learn': 'outcomes', 'Pre-requisites': 'prerequisites', 'Prerequisites': 'prerequisites'}

def course(page):
    out = {'facts': {}, 'unknown': [], 'h2': ''}
    for label, body in sections(page):
        if label == 'facts':
            for li in re.findall(r'<li[^>]*>(.*?)</li>', body, re.S):
                t = one_line(li)
                k, _, v = t.partition(':')
                out['facts'][k.strip()] = v.strip()
        elif label == 'h2':
            out['h2'] = out['h2'] or one_line(body)
        else:
            key = RU.get(label) or EN.get(label)
            if not key:
                if one_line(body) or label: out['unknown'].append((label, one_line(body)[:120]))
                continue
            if key == 'program':
                out['program'] = program(body)
                out['program_notes'] = [n for n in notes_after_list(body) if re.search(r'\w', n)] if out['program'] else []
                if not out['program']:                              # a programme typed as plain lines, without a list
                    out['program'] = [{'title': x, 'topics': []} for x in lines_of(body) if re.search(r'\w', x)]
            elif key == 'prerequisites':
                out[key] = plain_list(body) or lines_of(body)
            else:
                out[key] = plain_list(body) or lines_of(body)
    return out
