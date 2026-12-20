"""Assemble the Tarnley Freight data set and lint the generated parts.

Reads world.yaml, scenarios.yaml and, when present, the generated content in
generated/scenarios, generated/tickets and generated/pages. Locked text comes
only from scenarios.yaml. Writes build/corpus.json, which the engine test and
the loader read. Exits with status 1 and lists every problem when the lint fails.

Usage: python3 data/tarnley/assemble.py
"""
import json
import re
import sys
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
GENERATED = ROOT / 'generated'
BUILD = ROOT / 'build'

ALLOWED_TAGS = {'p', 'h2', 'h3', 'ul', 'ol', 'li', 'table', 'tbody', 'tr', 'th', 'td', 'strong', 'em', 'code'}
LOCKED_HEADINGS = {'normal operations', 'normal recovery', 'downstream consumers', 'reversal drill',
                   'manual recovery', 'production', 'staging'}
LOCKED_NAMES = ['Kite', 'Heron', 'Cobalt', 'Amber', 'Ash ledger', 'Birch', 'Slate', 'Flint', 'Stock Count Closed',
                'split_checkout', 'compact profile', 'standard profile']
HEADER_LINE = re.compile(r'(?:^|>)\s*(?:Service|Environment|Deployment status|Old endpoint|New endpoint)\s*:', re.I)
API_PATH = re.compile(r'(?<![\w.:/])/(?:v\d+/|[a-z]+/v\d+/)[\w/-]+')
CLOCK = re.compile(r'\b(?:[01]?\d|2[0-3])\s*[:h]\s*[0-5]\d\b')
IP = re.compile(r'\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b')
DOC_RANGES = [(192, 0, 2), (198, 51, 100), (203, 0, 113)]
HOST = re.compile(r'\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:internal|example|com|net|org|io)\b', re.I)
START, END = date(2026, 1, 1), date(2026, 12, 18)
CONTENT_START = date(2026, 11, 2)


class Tags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.bad, self.headings, self._in_heading, self.attrs = set(), [], False, False

    def handle_starttag(self, tag, attrs):
        if tag not in ALLOWED_TAGS:
            self.bad.add(tag)
        if attrs:
            self.attrs = True
        self._in_heading = tag in {'h2', 'h3'}
        if self._in_heading:
            self.headings.append('')

    def handle_endtag(self, tag):
        if tag in {'h2', 'h3'}:
            self._in_heading = False

    def handle_data(self, data):
        if self._in_heading:
            self.headings[-1] += data


def load_json_dir(name):
    folder = GENERATED / name
    if not folder.is_dir():
        return {}
    items = {}
    for path in sorted(folder.glob('*.json')):
        try:
            items[path.stem] = json.loads(path.read_text(encoding='utf-8'))
        except json.JSONDecodeError as error:
            items[path.stem] = {'_error': str(error)}
    return items


def parse_day(value):
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


class Lint:
    def __init__(self, world):
        self.problems = []
        self.people = {person['name'] for person in world['people']}

    def add(self, where, message):
        self.problems.append(f'{where}: {message}')

    def person(self, where, name):
        if name is not None and name not in self.people:
            self.add(where, f'unknown person "{name}"')

    def day(self, where, value, earliest=START, latest=END):
        day = parse_day(value)
        if not day:
            self.add(where, f'invalid date "{value}"')
        elif not earliest <= day <= latest:
            self.add(where, f'date {day} outside {earliest} to {latest}')

    def text(self, where, text, forbidden=(), clocks_allowed=False):
        if not isinstance(text, str):
            self.add(where, 'text is missing')
            return
        for word in forbidden:
            if word.lower() in text.lower():
                self.add(where, f'contains the forbidden "{word}"')
        for name in LOCKED_NAMES:
            if re.search(r'\b' + re.escape(name) + r'\b', text):
                self.add(where, f'contains the scenario name "{name}"')
        if HEADER_LINE.search(text):
            self.add(where, 'contains a Jira header line')
        if API_PATH.search(text):
            self.add(where, f'contains an API path "{API_PATH.search(text).group(0)}"')
        if not clocks_allowed and CLOCK.search(text):
            self.add(where, f'contains a clock time "{CLOCK.search(text).group(0)}"')
        for match in IP.finditer(text):
            if tuple(int(part) for part in match.groups()[:3]) not in DOC_RANGES:
                self.add(where, f'IP address {match.group(0)} outside the documentation ranges')
        for match in HOST.finditer(text):
            host = match.group(0).lower()
            if not (host.endswith('.tarnley.internal') or host.endswith('tarnley.example')):
                self.add(where, f'host {host} outside tarnley.internal and tarnley.example')
        if re.search(r'[àâçéèêëîïôùûü]', text) and re.search(r'\b(?:le|la|les|des|une|pour)\b', text):
            self.add(where, 'looks like French')

    def html(self, where, html, forbidden=(), clocks_allowed=False):
        self.text(where, html, forbidden, clocks_allowed)
        if not isinstance(html, str):
            return
        tags = Tags()
        tags.feed(html)
        if tags.bad:
            self.add(where, 'uses tags ' + ', '.join(sorted(tags.bad)))
        if tags.attrs:
            self.add(where, 'uses attributes')
        for heading in tags.headings:
            if heading.strip().lower() in LOCKED_HEADINGS:
                self.add(where, f'uses the reserved heading "{heading.strip()}"')


def assemble():
    world = yaml.safe_load((ROOT / 'world.yaml').read_text(encoding='utf-8'))
    spec = yaml.safe_load((ROOT / 'scenarios.yaml').read_text(encoding='utf-8'))
    lint = Lint(world)
    wraps = load_json_dir('scenarios')
    extra_tickets = load_json_dir('tickets')
    extra_pages = load_json_dir('pages')

    tickets, pages, scenarios = [], [], []
    page_ids = set()

    def add_page(page, where):
        if page['id'] in page_ids:
            lint.add(where, f'duplicate page id {page["id"]}')
        page_ids.add(page['id'])
        pages.append(page)

    for scenario in spec['scenarios']:
        sid = scenario['id']
        ticket = scenario['ticket']
        wrap = wraps.get(sid, {})
        if '_error' in wrap:
            lint.add(f'generated/scenarios/{sid}.json', 'invalid JSON: ' + wrap['_error'])
            wrap = {}
        tw = wrap.get('ticket', {})
        for field in ('summary', 'description'):
            if field in tw:
                lint.add(f'{sid} ticket', f'generated content must not set the locked {field}')
        created = parse_day(ticket['created'])
        resolved = parse_day(ticket.get('resolved')) or END
        for index, comment in enumerate(tw.get('comments', [])):
            where = f'{sid} ticket comment {index + 1}'
            lint.person(where, comment.get('author'))
            lint.day(where, comment.get('created'), created, resolved)
            lint.text(where, comment.get('body'), clocks_allowed=True)
        lint.person(f'{sid} ticket reporter', tw.get('reporter'))
        lint.person(f'{sid} ticket assignee', tw.get('assignee'))
        tickets.append({
            'key': ticket['key'], 'project': ticket['key'].split('-')[0], 'type': 'Change',
            'status': ticket.get('status', 'Done' if ticket.get('resolved') else 'In progress'),
            'summary': ticket['summary'], 'description': ticket['description'],
            'components': ticket.get('components', []), 'labels': tw.get('labels', []),
            'reporter': tw.get('reporter'), 'assignee': tw.get('assignee'),
            'created': str(ticket['created']), 'resolved': str(ticket['resolved']) if ticket.get('resolved') else None,
            'comments': tw.get('comments', []), 'links': tw.get('links', []), 'scenario': sid,
        })

        page_wraps = wrap.get('pages', {})
        locked_pages = list(scenario.get('pages', [])) + list(scenario.get('decoys_of_S01', []))
        for page in locked_pages:
            where = f'{sid} page {page["id"]}'
            pw = page_wraps.get(page['id'], {})
            if 'body' in pw:
                lint.add(where, 'generated content must not set the locked body')
            sections = {'before': pw.get('before', []), 'after': pw.get('after', [])}
            if page.get('extras', 'forbidden') != 'allowed' and (sections['before'] or sections['after']):
                lint.add(where, 'extra sections on a page marked extras: forbidden')
            html = {}
            for side, items in sections.items():
                parts = []
                for index, section in enumerate(items):
                    swhere = f'{where} {side} section {index + 1}'
                    lint.text(swhere, section.get('heading'), page.get('forbidden', []))
                    if (section.get('heading') or '').strip().lower() in LOCKED_HEADINGS:
                        lint.add(swhere, f'uses the reserved heading "{section.get("heading")}"')
                    lint.html(swhere, section.get('html'), page.get('forbidden', []))
                    parts.append('<h2>' + (section.get('heading') or '') + '</h2>' + (section.get('html') or ''))
                html[side] = ''.join(parts)
            for index, version in enumerate(pw.get('versions', [])):
                lint.person(f'{where} version {index + 1}', version.get('author'))
                lint.day(f'{where} version {index + 1}', version.get('date'))
            body = page['body']
            if page.get('links_to'):
                target = next(p for p in locked_pages if p['id'] == page['links_to'])
                body = body.replace(target['title'], '<a href="{{page:' + target['id'] + '}}">' + target['title'] + '</a>', 1)
            add_page({
                'id': page['id'], 'space': page['space'], 'title': page['title'], 'scenario': sid,
                'role': page.get('role', 'decoy'), 'restricted': page.get('restricted', page['space'] == 'FIN'),
                'author': pw.get('author'), 'created': pw.get('created'),
                'versions': pw.get('versions', []),
                'body': html.get('before', '') + body + html.get('after', ''),
                'locked': page['body'],
            }, where)

        proposals = scenario.get('proposals') or {}
        if scenario.get('proposal'):
            target = next(p['id'] for p in scenario['pages'] if p.get('role') == 'target')
            proposals = {target: scenario['proposal']}
        scenarios.append({'id': sid, 'name': scenario['name'], 'family': scenario['family'],
                          'demo': bool(scenario.get('demo')), 'ticket': ticket['key'],
                          'proposals': proposals, 'expected': scenario['expected'],
                          'protected': scenario.get('protected', [])})

    scenario_keys = {ticket['key'] for ticket in tickets}
    for key, item in extra_tickets.items():
        where = f'generated/tickets/{key}.json'
        if '_error' in item:
            lint.add(where, 'invalid JSON: ' + item['_error'])
            continue
        if key in scenario_keys:
            lint.add(where, 'a scenario ticket must be written in generated/scenarios')
            continue
        lint.person(where + ' reporter', item.get('reporter'))
        lint.person(where + ' assignee', item.get('assignee'))
        lint.day(where, item.get('created'), CONTENT_START)
        lint.text(where + ' summary', item.get('summary'))
        lint.html(where + ' description', item.get('description', ''))
        for index, comment in enumerate(item.get('comments', [])):
            lint.person(f'{where} comment {index + 1}', comment.get('author'))
            lint.day(f'{where} comment {index + 1}', comment.get('created'), CONTENT_START)
            lint.text(f'{where} comment {index + 1}', comment.get('body'), clocks_allowed=True)
        tickets.append({**item, 'description_html': item.get('description', ''), 'description': None})

    for page_id, item in extra_pages.items():
        where = f'generated/pages/{page_id}.json'
        if '_error' in item:
            lint.add(where, 'invalid JSON: ' + item['_error'])
            continue
        if item.get('space') not in world['confluence']['spaces']:
            lint.add(where, f'unknown space {item.get("space")}')
        lint.person(where + ' author', item.get('author'))
        lint.text(where + ' title', item.get('title'))
        clocks = item.get('space') in {'INC', 'TEAM'}
        lint.html(where, item.get('body'), clocks_allowed=clocks)
        for index, version in enumerate(item.get('versions', [])):
            lint.person(f'{where} version {index + 1}', version.get('author'))
            lint.day(f'{where} version {index + 1}', version.get('date'))
        add_page({**item, 'role': 'context', 'restricted': item.get('space') == 'FIN', 'scenario': None}, where)

    # Scenario pages sit under their space's home page when the generated content has one.
    for page in pages:
        home = page['space'].lower() + '-home'
        if page.get('scenario') and not page.get('parent') and home in page_ids:
            page['parent'] = home

    BUILD.mkdir(exist_ok=True)
    corpus = {'revision': 'tarnley-1', 'company': world['company']['name'],
              'accounts': world['accounts'], 'tickets': tickets, 'pages': pages, 'scenarios': scenarios}
    (BUILD / 'corpus.json').write_text(json.dumps(corpus, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{len(tickets)} tickets, {len(pages)} pages, {len(scenarios)} scenarios -> build/corpus.json')
    if lint.problems:
        print(f'{len(lint.problems)} problems:')
        for problem in lint.problems:
            print('  - ' + problem)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(assemble())
