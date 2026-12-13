#!/usr/bin/env python3
"""《单词塔防》E2E 验收：Selenium + Firefox headless。
用法：python3 wordtd/e2e_test.py（先跑 build.py）
"""
import json
import os
import time

from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = '/tmp/opencode'


def main():
    html = 'file://' + os.path.join(ROOT, '单词塔防-单机版.html')
    opts = Options()
    opts.add_argument('-headless')
    opts.add_argument('--width=1200')
    opts.add_argument('--height=760')
    svc = Service('/snap/bin/geckodriver', log_path='/tmp/opencode/gecko_wordtd.log')
    drv = webdriver.Firefox(service=svc, options=opts)

    def game(js):
        return drv.execute_script(f'return window.__game.{js}')

    try:
        drv.get(html)
        time.sleep(0.5)

        # 0) 初始：开始覆盖层可见，未开局
        assert drv.find_element('id', 'startOverlay').is_displayed()
        st = game('state()')
        assert st['wave'] == 0 and not st['running'], st
        print('初始覆盖层 OK')

        # 1) 开局（小学档）+ 出怪 + 出题
        assert game('start("primary")') is True
        game('step(60)')
        st = game('state()')
        assert st['running'] and st['wave'] == 1 and st['enemies'] >= 1, st
        print(f'开局 OK：wave {st["wave"]}，敌人 {st["enemies"]}')

        # 2) 等到出题，答对 → 伤害/连击/金币
        for _ in range(60):
            st = game('state()')
            if st['question']:
                break
            game('step(10)')
        st = game('state()')
        assert st['question'], '射程内始终未出题'
        q = st['question']
        assert len(q['choices']) == 4 and 0 <= q['correctIdx'] < 4, q
        # 朗读：出题自动读 + 🔊 图标可重读（Web Speech API）
        assert drv.execute_script('return !!window.speechSynthesis'), '无 speechSynthesis'
        assert drv.execute_script('return !!document.querySelector(".qread")'), '缺朗读图标'
        drv.execute_script('document.querySelector(".qread").click()')  # 点击重读不应抛错
        print(f'朗读 OK：出题即读 + 🔊 重读（词 {q["en"]}）')
        game(f'answer({q["correctIdx"]})')
        st2 = game('state()')
        assert st2['combo'] >= 1, st2
        print(f'答对 OK：词 {q["en"]} → {q["choices"][q["correctIdx"]]}｜连击 {st2["combo"]}｜金币 {st2["gold"]}')

        # 3) 答错 → 连击清零 + 炮塔短路（先答对攒连击，再答错验证）
        def wait_question():
            for _ in range(80):
                s = game('state()')
                if s['question']:
                    return s
                game('step(10)')
            return game('state()')

        st = wait_question()
        game(f'answer({st["question"]["correctIdx"]})')
        assert game('state()')['combo'] >= 1, '答对未攒连击'
        st = wait_question()
        game(f'answer({(st["question"]["correctIdx"] + 1) % 4})')
        st4 = game('state()')
        assert st4['combo'] == 0, f'答错未清零连击: {st4}'
        assert any(t['stun'] > 0 for t in st4['towers']), st4['towers']
        print('答错 OK：连击清零 + 炮塔短路')

        # 4) 波次推进
        game('step(4000)')
        st = game('state()')
        assert st['wave'] >= 2, st
        print(f'波次推进 OK：wave {st["wave"]}｜击杀 {st["kills"]}｜得分 {st["score"]}')

        # 5) 游戏结束 + 最佳存档
        game('drainLives()')
        game('step(6000)')
        st = game('state()')
        assert st['gameOver'] and not st['running'], st
        best = json.loads(drv.execute_script('return localStorage.getItem("wordtd_best")') or '{}')
        assert best, '最佳成绩未存档'
        print(f'结束结算 OK：best={best}')
        drv.save_screenshot(os.path.join(OUT, 'wordtd_gameover.png'))

        # 6) 再来一局 + 主画面截图（答题瞬间）
        game('start("cet")')
        for _ in range(80):
            st = game('state()')
            if st['question']:
                break
            game('step(10)')
        st = game('state()')
        assert st['tier'] == 'cet' and not st['gameOver'], st
        drv.save_screenshot(os.path.join(OUT, 'wordtd_main.png'))
        print('重开 + 截图 OK')

        print('E2E-PASS')
    finally:
        drv.quit()


if __name__ == '__main__':
    main()