// ============================================================
// 答えの混入検査（例題・問題文に本題の答えが入っていないかを機械的に判定する）
// ------------------------------------------------------------
// プロンプトで「入れないこと」と指示するだけでは守られないため（2026-12 実測で
// 既存カード 57 件に混入）、生成・保存の全経路でこの関数を通す。
// 判定は保守的（疑わしければ混入とみなす）。正規化は NFKC・小文字化・記号と空白の除去。
// ============================================================

// 答えの別表記・通称（正解の別表記は問題の答えとして扱い、例題にも入れない）
const ANSWER_ALIASES: Record<string, string[]> = {
  '大韓民国': ['韓国', '大韓', 'コリア', '南朝鮮'],
  '朝鮮民主主義人民共和国': ['北朝鮮'],
  '中華人民共和国': ['中国'],
  'アメリカ合衆国': ['アメリカ', 'USA', 'アメリカ国'],
}

const STRIP_CHARS = /[\s\u3000・、。，．,.!?？！「」『』（）()\[\]【】〈〉"'＂:：;；\-ー_]/g

function normalizeForLeak(s: string): string {
  return String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(STRIP_CHARS, '')
}

// 末尾の語尾・接尾語（「〜系」「〜語」など）を外した語幹
function stemOf(s: string): string {
  return s.replace(/[系語族型類科目派流業国市県]+$/u, '')
}

export interface AnswerLeakResult {
  leaked: boolean
  matched: string[] // 混入していた答え（または別表記）
}

/**
 * 文章（例題の問題文・解き方など）に、本題の答えそのもの・別表記が含まれているかを判定する。
 * @param text   検査対象の文章
 * @param answers 本題の答え（correct_answer / answer など。空や1文字は無視）
 */
export function findAnswerLeaks(text: string, answers: Array<string | null | undefined>): AnswerLeakResult {
  const target = normalizeForLeak(text)
  const matched: string[] = []
  if (!target) return { leaked: false, matched }

  const candidates = new Set<string>()
  for (const raw of answers) {
    const a = String(raw || '').trim()
    if (!a) continue
    candidates.add(a)
    for (const alias of ANSWER_ALIASES[a] || []) candidates.add(alias)
    // 括弧内の語（例「ピョンヤン（朝鮮民主主義人民共和国）」の中身）も答え候補にする
    for (const m of a.matchAll(/[（(]([^）)]+)[）)]/g)) candidates.add(m[1])
  }

  for (const cand of candidates) {
    const n = normalizeForLeak(cand)
    if (n.length < 2) continue
    const stem = stemOf(n)
    if (target.includes(n) || (stem.length >= 2 && target.includes(stem))) {
      matched.push(cand)
    }
  }
  return { leaked: matched.length > 0, matched }
}

/** 例題（問題文・解き方）のいずれかに本題の答えが混入していれば true */
export function exampleLeaksAnswer(
  example: { problem?: string | null; solution?: string | null },
  answers: Array<string | null | undefined>
): AnswerLeakResult {
  const p = findAnswerLeaks(example.problem || '', answers)
  const s = findAnswerLeaks(example.solution || '', answers)
  return { leaked: p.leaked || s.leaked, matched: [...p.matched, ...s.matched] }
}
