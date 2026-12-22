// 単元の資料の種類判定・文字数配分・プロンプト反映の単体テスト
// 実行: npx esbuild tests/unit-materials.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/um.cjs && node /tmp/um.cjs
import { materialKindFromKey, isMaterialKind, fitTextsToLimit, buildMaterialsSection, buildMaterialExtractPrompt } from '../src/unit-materials'
let fail = 0
const check = (n: string, ok: boolean) => { if (!ok) fail++; console.log((ok ? 'ok   ' : 'FAIL ') + n) }

check('種類つきキー', materialKindFromKey('private/textbooks/test/1-a.pdf') === 'test')
check('旧キーは教科書', materialKindFromKey('private/textbooks/1-a.pdf') === 'textbook')
check('不明な種類は教科書', materialKindFromKey('private/textbooks/zzz/1.pdf') === 'textbook')
check('継承プロパティは種類にしない', !isMaterialKind('constructor'))
const f = fitTextsToLimit(['a'.repeat(100), 'b'.repeat(5000), 'c'.repeat(5000)], 4100)
check('短い資料は全文、長い資料は均等', f[0].length === 100 && f[1].length === 2000 && f[2].length === 2000)
check('上限内はそのまま', fitTextsToLimit(['ab', 'c'], 10).join() === 'ab,c')
check('資料なしは空文字', buildMaterialsSection([]) === '')
const rows = [
  { r2_key: 'private/textbooks/test/1.pdf', extracted_text: 'カンテンX' },
  { r2_key: 'private/textbooks/textbook/2.pdf', page_label: 'p.1', extracted_text: 'キョウカショY' },
  { r2_key: 'private/textbooks/reference/3.pdf', extracted_text: 'シリョウZ' }
]
const all = buildMaterialsSection(rows)
check('全種類が入る', ['カンテンX', 'キョウカショY', 'シリョウZ', '（p.1）'].every(t => all.includes(t)))
check('テストの転用禁止の指示が入る', all.includes('出題しないこと'))
check('導入問題ではテストを除く', !buildMaterialsSection(rows, { includeTest: false }).includes('カンテンX'))
check('テストだけなら導入問題では空', buildMaterialsSection([rows[0]], { includeTest: false }) === '')
check('テストの読み取りは問題文を写さない', buildMaterialExtractPrompt('test', { grade: '小学6年', subject: '算数', unit_name: 'x' }).includes('書き写さない'))
console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0)
