#!/usr/bin/env python3
"""导入「邪修英语」词库为单词塔防第六档 GRE · 高阶词汇。

源：邪修英语/miniprogram/data/words.json（由 build-words.mjs 从 单词.txt 清洗而来）
清洗规则：
  1. 去括号内容（如 "成为阻碍 adj. （Hinder)人名" 中的括注）
  2. 词性标记（adj./vt./n. 等）之后截断，只留中文首义
  3. 取首个标点分隔片段，限长 12 字
  4. 英文去重（忽略大小写）、短义去重（干扰项不能歧义）
幂等：重复运行会整体替换 gre 档。
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = '/home/yuan/Data/Projects/common-project/邪修英语/miniprogram/data/words.json'
DST = os.path.join(ROOT, 'data', 'words.json')

CJK = re.compile(r'[\u4e00-\u9fff]')


def clean_gloss(g):
    g = re.sub(r'（[^）]*）|\([^)]*\)', '', g)          # 去括注
    g = re.split(r'\s+(?:adj|adv|vt|vi|v|n|prep|conj|int|num)\.', g)[0]  # 词性后截断
    g = re.split(r'[；;，,、：:]', g)[0]                  # 首义片段
    g = g.strip().strip('。.')
    return g[:12]


def main():
    src = json.load(open(SRC, encoding='utf-8'))
    data = json.load(open(DST, encoding='utf-8'))
    words, seen_en, seen_zh = [], set(), set()
    stats = dict(total=len(src), dup_en=0, dup_zh=0, bad=0)
    for x in src:
        en, g = x['w'].strip(), clean_gloss(x.get('g', ''))
        if not CJK.search(g) or len(g) < 2:
            stats['bad'] += 1
            continue
        if en.lower() in seen_en:
            stats['dup_en'] += 1
            continue
        if g in seen_zh:
            stats['dup_zh'] += 1
            continue
        seen_en.add(en.lower())
        seen_zh.add(g)
        words.append([en, g])
    data['tiers']['gre'] = {'label': 'GRE · 高阶词汇', 'words': words}
    json.dump(data, open(DST, 'w', encoding='utf-8'), ensure_ascii=False)
    print(f"导入完成: 源 {stats['total']} → 收录 {len(words)}"
          f"（英文重复 {stats['dup_en']}，短义重复 {stats['dup_zh']}，无中文义 {stats['bad']}）")


if __name__ == '__main__':
    main()
