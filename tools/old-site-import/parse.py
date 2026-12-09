#!/usr/bin/env python3
"""Splits a saved course page of the old site (WordPress + Elementor) into its labelled blocks."""
import html, re

def clean(x):
    x = re.sub(r'<br\s*/?>', '\n', x)
    x = html.unescape(re.sub(r'<[^>]+>', ' ', x)).replace('\xa0', ' ')
    return re.sub(r'[ \t]+', ' ', x).strip()

def one_line(x): return re.sub(r'\s+', ' ', clean(x)).strip()

def widgets(page):
    t = re.sub(r'<(script|style|noscript|svg)\b.*?</\1>', '', page, flags=re.S)
    m = re.search(r'<main\b.*?</main>', t, re.S)
    main = m.group(0) if m else t
    parts = re.split(r'<div[^>]*data-widget_type="([^"]+)"[^>]*>', main)
    return [(parts[i].split('.')[0], parts[i + 1]) for i in range(1, len(parts), 2)]

LABEL = re.compile(r'^\s*(?:<p[^>]*>\s*)?<(strong|b)\b[^>]*>(.*?)</\1>\s*(?:</p>)?', re.S)

def sections(page):
    """[(label, html)] in page order: the facts list first (label 'facts'), then every labelled block of text."""
    out, label, body = [], None, ''
    for kind, w in widgets(page):
        if kind == 'icon-list':
            out.append(('facts', w)); continue
        if kind == 'heading' and re.search(r'<h2', w):
            out.append(('h2', w)); continue
        if kind != 'text-editor':
            if kind in ('button', 'pafe-form-builder-field') and label is not None:
                out.append((label, body)); label, body = None, ''
            continue
        inner = re.sub(r'^\s*(<div[^>]*>\s*)+', '', w)
        inner = re.sub(r'(\s*</div>)+\s*$', '', inner).strip()
        m = LABEL.match(inner)
        text = one_line(m.group(2)) if m else ''
        if m and text.endswith(':') and len(text) < 80:
            if label is not None: out.append((label, body))
            label, body = text.rstrip(':').strip(), inner[m.end():]
        else:
            if label is None: label = ''
            body += inner
    if label is not None: out.append((label, body))
    return out
