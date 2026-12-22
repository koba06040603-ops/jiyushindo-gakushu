// 答え混入・例題と本題の被り検査の単体テスト
// 実行: npx esbuild tests/answer-leak-guard.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/leak_test.cjs && node /tmp/leak_test.cjs
import { findAnswerLeaks, exampleLeaksAnswer, exampleOverlapsMain } from '../src/answer-leak-guard'

let pass = 0, fail = 0
function check(name: string, actual: boolean, expected: boolean) {
  if (actual === expected) { pass++; console.log('ok   ' + name) }
  else { fail++; console.log('FAIL ' + name + ' (expected ' + expected + ', got ' + actual + ')') }
}

// --- 既存: 答え混入 ---
check('別表記「韓国」を例題に含む → 混入', findAnswerLeaks('韓国の首都は？', ['大韓民国']).leaked, true)
check('無関係な文は混入なし', findAnswerLeaks('山の高さを比べよう', ['大韓民国']).leaked, false)
check('例題の解き方に答えの語', exampleLeaksAnswer({ problem: 'Xは何ですか', solution: '答えはハングルです' }, ['ハングル']).leaked, true)

// --- 新規: 例題の答えが本題文に出る（2918 の不具合） ---
const main2918 = '日本のおとなりの国の名前は何ですか。首都はソウルで、ハングルという独自の文字を使うことで有名な国です。'
const ex2918 = { problem: '首都がソウルである日本のおとなりの国で使われている、母音と子音を組み合わせて表記する独自の文字を何といいますか。', answer: 'ハングル' }
check('2918: 例題の答えが本題文に出る → 被り', exampleOverlapsMain(ex2918, [main2918]).leaked, true)

// --- 新規: 例題文が本題文を流用（答えは別） ---
const mainA = 'ヨーロッパでは風が強い地域で風力発電が盛んに行われています。その理由を説明しましょう。'
const exA = { problem: '風が強い地域で風力発電が盛んに行われている理由を、次の資料から読み取りましょう。', answer: '偏西風' }
check('例題文が本題文の長い部分を流用 → 被り', exampleOverlapsMain(exA, [mainA]).leaked, true)

// --- 新規: 被りなし（正常系） ---
const mainB = '三角形の内角の和は何度ですか。'
const exB = { problem: '四角形の内角の和を求めましょう。', answer: '360度' }
check('被りなし（別の問題）→ 被りなし', exampleOverlapsMain(exB, [mainB]).leaked, false)
check('例題の答えが空 → 答え照合はしない', exampleOverlapsMain({ problem: '別の問いです', answer: '' }, [mainB]).leaked, false)
check('本題文が空 → 被りなし', exampleOverlapsMain(exB, [null, '']).leaked, false)

console.log(`\n${pass} passed, ${fail} failed`)
if (fail > 0) process.exit(1)
