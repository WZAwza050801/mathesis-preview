"""Import the approved public JSONL export without copying private metadata."""

from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urlsplit


CATALOG = Path(__file__).resolve().parents[1] / 'data' / 'catalog.json'


def web_url(value):
    if not value:
        return ''
    parsed = urlsplit(value)
    if parsed.scheme not in {'https', 'http'} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('Expected a public web link.')
    return value


def import_release(catalog, rows, release_url):
    custom_links = {item['uid']: item.get('discussion_url') for item in catalog['problems']}
    demos = [item for item in catalog['problems'] if item.get('demo')]
    news_sources = {item.get('source_id') for item in catalog['news']}
    sources = {
        item['id']: item for item in catalog['sources']
        if not item.get('dataset_release') or item['id'] in news_sources
    }
    used_ids = {item['uid'] for item in demos}
    problems = []
    for row in rows:
        uid = row['uid']
        if not re.fullmatch(r'[a-zA-Z0-9_-]+', uid) or uid in used_ids:
            raise ValueError(f'Invalid or duplicated problem ID: {uid}')
        if not isinstance(row['statement'], str) or not row['statement'].strip():
            raise ValueError(f'Missing public statement: {uid}')
        used_ids.add(uid)
        url = web_url(row.get('source_url'))
        paper = row.get('paper_label') or '原论文'
        item = {
            'uid': uid,
            'title': row.get('title') or f'开放问题 {uid}',
            'statement': row['statement'],
            'status_display': row.get('status_display'),
            'journal': row.get('journal'),
            'pub_year': row.get('pub_year'),
            'msc_primary': str(row.get('msc_primary') or ''),
            'msc_secondary': row.get('msc_secondary') or [],
            'source_url': url,
        }
        if not isinstance(item['msc_secondary'], list):
            raise ValueError(f'Expected msc_secondary to be a list: {uid}')
        item['msc_secondary'] = [str(code) for code in item['msc_secondary'] if code]
        if url:
            source_id = 'paper-' + sha256(url.encode()).hexdigest()[:20]
            sources.setdefault(source_id, {'id': source_id, 'title': paper, 'url': url, 'dataset_release': release_url})
            item['source_id'] = source_id
        if custom_links.get(uid):
            item['discussion_url'] = custom_links[uid]
        problems.append(item)
    if not problems:
        raise ValueError('The approved export has no records.')
    return {**catalog, 'dataset_release': release_url, 'problems': problems + demos, 'sources': list(sources.values())}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('jsonl', type=Path, help='The published public-layer export')
    parser.add_argument('--release', required=True, help='Dataset publication URL or DOI link')
    parser.add_argument('--sha256', required=True, help='SHA-256 of the approved export')
    args = parser.parse_args()
    raw = args.jsonl.read_bytes()
    if sha256(raw).hexdigest() != args.sha256.lower():
        parser.error('The input does not match the approved export digest.')
    release_url = web_url(args.release)
    rows = [json.loads(line) for line in raw.decode('utf-8-sig').splitlines() if line.strip()]
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    updated = import_release(catalog, rows, release_url)
    draft = CATALOG.with_suffix('.tmp')
    draft.write_text(json.dumps(updated, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    draft.replace(CATALOG)
    print(f'Imported {len(rows)} public problems.')


if __name__ == '__main__':
    main()
