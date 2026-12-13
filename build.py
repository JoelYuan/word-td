#!/usr/bin/env python3
"""构建《单词塔防 · 单机版》：内联 engine + 词库数据 + 表现层 → 单文件 HTML。
用法：python3 wordtd/build.py
"""
import datetime
import json
import os

ROOT = os.path.dirname(os.path.abspath(__file__))


def read(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()


def main():
    data = json.load(open(os.path.join(ROOT, 'data', 'words.json'), encoding='utf-8'))
    # 自检：六档词库、每档 ≥30 词、[en, zh] 成对且无重复释义
    need = ['primary', 'junior', 'senior', 'cet', 'ielts', 'gre']
    assert set(data['tiers']) == set(need), f'需要 {need} 六档'
    for k, t in data['tiers'].items():
        ws = t['words']
        assert len(ws) >= 30, f'{k} 词量不足 30（{len(ws)}）'
        zhs = [w[1] for w in ws]
        assert len(zhs) == len(set(zhs)), f'{k} 有重复释义（干扰项会歧义）'
        for w in ws:
            assert len(w) == 2 and w[0] and w[1], f'{k} 坏词条: {w}'

    blob = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    tpl = read('src/template.html')
    css = read('src/style.css')
    engine = read('src/engine.js')
    game = read('src/game.js').replace('__STRATS__', blob)
    assert '/*__CSS__*/' in tpl and '/*__JS__*/' in tpl
    out = tpl.replace('/*__CSS__*/', css).replace('/*__JS__*/', engine + '\n' + game)

    out_path = os.path.join(ROOT, '单词塔防-单机版.html')
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write(out)
    print(f'构建完成: {out_path}')
    for k in need:
        print(f'{data["tiers"][k]["label"]}: {len(data["tiers"][k]["words"])} 词')
    print(f'文件大小: {os.path.getsize(out_path) / 1024:.0f} KB')
    print(f'构建时间: {datetime.datetime.now().isoformat(timespec="seconds")}')


if __name__ == '__main__':
    main()