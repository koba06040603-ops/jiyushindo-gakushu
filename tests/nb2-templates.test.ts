// NB2 テンプレート検証の単体テスト（esbuild でバンドルして node で実行）
import { validateNb2Spec, parseAndValidateNb2 } from '../src/nb2-templates'

let passed = 0
let failed = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) passed++
  else { failed++; console.log('FAIL:', name, detail) }
}

const hints = ['まず数えてみよう', '表の中の数をよく見てみよう']
const classifyOk = {
  title: '形の仲間分け',
  prompt: 'それぞれの形を仲間ごとに分けよう',
  predict: 'どの形が同じ仲間になりそう？',
  hints,
  insight: '形の特徴に注目すると仲間分けしやすくなるね',
  zones: ['角がある', '角がない'],
  items: [
    { label: '三角形', zone: 0 },
    { label: '円', zone: 1 },
    { label: '四角形', zone: 0 },
    { label: '半円', zone: 1 },
  ],
}
const orderOk = {
  title: '数の大きさ', prompt: '小さい順に並べよう', predict: '一番小さいのはどれ？',
  hints, insight: '位の数に注目すると比べやすいね',
  axis: '小さい順',
  items: ['三百', '二百五十', '四百', '百'],
}
const matchOk = {
  title: '対応づけ', prompt: '式と答えを結ぼう', predict: '式の意味を予想しよう',
  hints, insight: '式の意味を考えると結びやすいね',
  pairs: [
    { left: '三つ分', right: '三倍' },
    { left: '二つ分', right: '二倍' },
    { left: '四つ分', right: '四倍' },
  ],
}

// --- 正常系 ---
const c1 = validateNb2Spec('classify', classifyOk, '')
check('classify 正常', c1.ok === true, JSON.stringify(c1.errors))
const o1 = validateNb2Spec('order', orderOk, '')
check('order 正常', o1.ok === true, JSON.stringify(o1.errors))
const m1 = validateNb2Spec('match', matchOk, '')
check('match 正常', m1.ok === true, JSON.stringify(m1.errors))

// --- 英字・単位 ---
const eng = JSON.parse(JSON.stringify(classifyOk))
eng.items[0].label = 'Triangle'
check('英字の語を拒否', validateNb2Spec('classify', eng, '').ok === false)
const unit = JSON.parse(JSON.stringify(orderOk))
unit.items = ['3cm', '5cm', '10cm', '1m']
const unitRes = validateNb2Spec('order', unit, '')
check('単位（cm・m）は許可', unitRes.ok === true, JSON.stringify(unitRes.errors))

// --- 答え混入 ---
const leakRes = validateNb2Spec('classify', classifyOk, '三角形')
check('答えの語が表示文にあれば拒否', leakRes.ok === false, JSON.stringify(leakRes))
const noLeak = validateNb2Spec('classify', classifyOk, '')
check('答え未指定なら leak_checked=false', noLeak.leak_checked === false)

// --- 分類の未配置・重複・個数 ---
const empty = JSON.parse(JSON.stringify(classifyOk))
empty.zones = ['角がある', '角がない', '曲がる']
check('分類先に項目が無いと拒否', validateNb2Spec('classify', empty, '').ok === false)
const dup = JSON.parse(JSON.stringify(classifyOk))
dup.items[1].label = '三角形'
check('項目の重複を拒否', validateNb2Spec('classify', dup, '').ok === false)
const few = JSON.parse(JSON.stringify(classifyOk))
few.items = few.items.slice(0, 2)
check('項目 4 未満を拒否', validateNb2Spec('classify', few, '').ok === false)

// --- 並べ替え・対応 ---
const orderDup = JSON.parse(JSON.stringify(orderOk))
orderDup.items = ['百', '百', '四百']
check('並べ替えの重複を拒否', validateNb2Spec('order', orderDup, '').ok === false)
const matchDup = JSON.parse(JSON.stringify(matchOk))
matchDup.pairs[1].left = '三つ分'
check('対応の左辺重複を拒否', validateNb2Spec('match', matchDup, '').ok === false)

// --- 文字数 ---
const long = JSON.parse(JSON.stringify(classifyOk))
long.title = 'あ'.repeat(21)
check('title 20 字超を拒否', validateNb2Spec('classify', long, '').ok === false)

// --- ヒント必須 ---
const noHint = JSON.parse(JSON.stringify(classifyOk))
noHint.hints = ['ヒント1']
check('ヒント 2 つ未満を拒否', validateNb2Spec('classify', noHint, '').ok === false)

// --- JSON 解析 ---
const parsed = parseAndValidateNb2('```json\n' + JSON.stringify({ template_type: 'order', ...orderOk }) + '\n```', undefined, '')
check('コードフェンス付き JSON を解析', parsed.ok === true && parsed.template_type === 'order', JSON.stringify(parsed.errors))
const broken = parseAndValidateNb2('これは JSON ではありません', undefined, '')
check('JSON でない応答を拒否', broken.ok === false)

console.log(`nb2-templates: ${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
