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

// ------------------------------------------------------------
// 例題と本題の被り検査（2026-12 追加）
// 例題の答えが本題文に書かれている、または例題の問題文が本題文の長い部分を流用している場合を検出する。
// 例: 本題文「…ハングルという独自の文字を使う…」に対し、例題の答えが「ハングル」
// ------------------------------------------------------------

// 例題文と本題文の「同一の連続部分」がこの長さ以上なら流用とみなす（記号を除いた文字数）。
// 14字・20字では「〜の数は」「〜を答えましょう」などの定型句で誤検出が多かった（D1 1,792件での実測: 14字=83件、20字=42件、30字=9件）
const OVERLAP_RUN_LEN = 30

/**
 * 例題が本題と被っていないかを判定する。
 * - 例題の答えが本題文（問題文・問題内容など）に出ている
 * - 例題の問題文が本題文と OVERLAP_RUN_LEN 文字以上の同一部分を持つ（文の流用）
 * @param example   例題の問題文・解き方・答え
 * @param mainTexts 本題の文章（problem_text / problem_content / problem_description など）
 */
export function exampleOverlapsMain(
  example: { problem?: string | null; solution?: string | null; answer?: string | null },
  mainTexts: Array<string | null | undefined>
): AnswerLeakResult {
  const matched: string[] = []
  const mains = mainTexts.map(t => String(t || '')).filter(t => t.trim().length > 0)

  // 1) 例題の答えが本題文に出ている
  const exAnswer = String(example.answer || '').trim()
  if (exAnswer) {
    for (const m of mains) {
      const r = findAnswerLeaks(m, [exAnswer])
      for (const x of r.matched) matched.push(`本題文に例題の答え「${x}」`)
    }
  }

  // 2) 例題の問題文が本題文を流用している（長い同一部分）
  const exN = normalizeForLeak(example.problem || '')
  if (exN.length >= OVERLAP_RUN_LEN) {
    for (const m of mains) {
      const mN = normalizeForLeak(m)
      if (mN.length < OVERLAP_RUN_LEN) continue
      for (let i = 0; i + OVERLAP_RUN_LEN <= exN.length; i++) {
        const seg = exN.slice(i, i + OVERLAP_RUN_LEN)
        if (mN.includes(seg)) {
          matched.push(`例題文が本題文と重複「${seg}」`)
          break
        }
      }
    }
  }

  return { leaked: matched.length > 0, matched }
}
