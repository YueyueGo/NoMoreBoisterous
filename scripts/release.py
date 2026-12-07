#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""用 git 凭据里的令牌创建 GitHub Release 并上传绿色版 zip。

用法：python scripts/release.py <tag> <zip 路径> <发布说明 md 路径>
仅在本地跑，令牌从 `git credential fill` 取，不落盘、不打印。
"""
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request

REPO = 'YueyueGo/NoMoreBoisterous'


def token():
    out = subprocess.run(
        ['git', 'credential', 'fill'],
        input='protocol=https\nhost=github.com\n\n',
        capture_output=True,
        text=True,
        cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    ).stdout
    for line in out.splitlines():
        if line.startswith('password='):
            return line[len('password='):]
    raise SystemExit('拿不到 GitHub 令牌（git credential fill 没有返回 password）')


def api(url, data=None, method='GET', raw=None, ctype='application/json'):
    body = raw if raw is not None else (json.dumps(data).encode('utf-8') if data is not None else None)
    req = urllib.request.Request(url, data=body, method=method)
    req.add_header('Authorization', 'token ' + TOKEN)
    req.add_header('Accept', 'application/vnd.github+json')
    req.add_header('Content-Type', ctype)
    if body is not None:
        req.add_header('Content-Length', str(len(body)))
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(r.read().decode('utf-8') or '{}')


def main():
    tag, zip_path, notes_path = sys.argv[1], sys.argv[2], sys.argv[3]
    name = '今天能不能不下雨 ' + tag
    notes = open(notes_path, encoding='utf-8').read()

    try:
        rel = api(f'https://api.github.com/repos/{REPO}/releases/tags/{tag}')
        print('release 已存在:', rel['id'])
    except Exception:
        rel = api(f'https://api.github.com/repos/{REPO}/releases', data={
            'tag_name': tag,
            'target_commitish': 'main',
            'name': name,
            'body': notes,
            'draft': False,
            'prerelease': False,
        }, method='POST')
        print('release 已创建:', rel['id'])

    asset_name = os.path.basename(zip_path).replace(' ', '.')
    for a in rel.get('assets', []):
        if a['name'] == asset_name:
            print('附件已存在，跳过:', a['name'], a['size'])
            print('URL', a['browser_download_url'])
            return

    with open(zip_path, 'rb') as f:
        blob = f.read()
    up = api(
        f'https://uploads.github.com/repos/{REPO}/releases/{rel["id"]}/assets?name={urllib.parse.quote(asset_name)}',
        raw=blob,
        method='POST',
        ctype='application/zip',
    )
    print('附件已上传:', up['name'], up['size'])
    print('URL', up['browser_download_url'])


if __name__ == '__main__':
    TOKEN = token()
    main()
