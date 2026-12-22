// ============================================================
// NB2 テンプレート方式（教材の型を固定し、AI はデータだけを返す）
//
// 方針:
//  - AI に HTML / JavaScript を書かせない。表示と操作はクライアント側の
//    固定テンプレート（public/static/nb2-template.js）が描画する。
//  - AI は「項目名・分類先・正しい順序・対応関係・ヒント・気づき」だけを JSON で返す。
//  - 返ってきた JSON はサーバーで型・長さ・日本語・答え混入を検査してから使う。
//
// 理論との対応（教材の構造に組み込む）:
//  - F1 視覚（VARK）: 図的な配置（ゾーン・並び・線）で情報を提示する
//  - F3 経験学習（Kolb）: ①やってみよう（操作）→ ②気づこう（結果の確認）→ ③まとめ（概念）の順に出す
//  - F7 足場かけ（ZPD）: ヒントは 2 段階。答えは出さず、段階的に支援を減らす
//  - F9 メタ認知: 操作の前に「予想」を書かせ、後で予想と結果を比べさせる
// ============================================================

import { findAnswerLeaks } from './answer-leak-guard'

export type Nb2TemplateType = 'classify' | 'order' | 'match'

export const NB2_TEMPLATE_TYPES: Nb2TemplateType[] = ['classify', 'order', 'match']

interface Nb2BaseSpec {
  type: Nb2TemplateType
  title: string        // 教材の見出し（20字以内）
  prompt: string       // 児童への指示（60字以内、答えを含まない）
  predict: string      // F9: 操作の前に予想させる問い（60字以内、選択肢形式にしない）
  hints: [string, string] // F7: 段階的ヒント（各60字以内、答えを言わない）
  insight: string      // 正しく操作できたときに出す気づき（100字以内、答えの語を含まない）
  theory_map: string[] // どの理論に対応する設計か（サーバーが固定で付与する）
}

export interface ClassifySpec extends Nb2BaseSpec {
  type: 'classify'
  zones: string[]                       // 分類先（2〜3個）
  items: Array<{ label: string; zone: number }> // zone は zones の添字
}

export interface OrderSpec extends Nb2BaseSpec {
  type: 'order'
  axis: string                          // 並べる基準（例: 小さい順）
  items: string[]                       // 正しい順序（先頭が1番目）。表示時はサーバーではなくクライアントが並べ替える
}

export interface MatchSpec extends Nb2BaseSpec {
  type: 'match'
  pairs: Array<{ left: string; right: string }> // 正しい対応
}

export type Nb2Spec = ClassifySpec | OrderSpec | MatchSpec

const THEORY_MAP: Record<Nb2TemplateType, string[]> = {
  classify: ['F1 視覚（図的な配置）', 'F3 経験学習（操作→気づき→まとめ）', 'F7 足場かけ（ヒント2段階）', 'F9 メタ認知（予想してから操作）'],
  order: ['F1 視覚（並びで比べる）', 'F3 経験学習（操作→気づき→まとめ）', 'F7 足場かけ（ヒント2段階）', 'F9 メタ認知（予想してから操作）'],
  match: ['F1 視覚（線で結ぶ）', 'F3 経験学習（操作→気づき→まとめ）', 'F7 足場かけ（ヒント2段階）', 'F9 メタ認知（予想してから操作）'],
}

// ---------- 文字列の整形・検査 ----------

/** 制御文字とタグを除き、長さを制限する。 */
export function cleanText(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/** 児童向け表示は日本語のみ。英字が2字以上続く語を含むものは不可（単位記号などは1字なら可）。 */
function hasLatinWord(s: string): boolean {
  // 単位記号（km, cm など）は許可する
  // 数字の直後の単位（3cm, 10km など）も許可するため、単位の前後は英字でなければよい
  const withoutUnits = s.replace(/(?<![A-Za-z])(km2|cm2|km|cm|mm|kg|mL|dL|m2|m)(?![A-Za-z])/gi, '')
  return /[A-Za-z]{2,}/.test(withoutUnits)
}

function parseJsonLoose(text: string): any | null {
  const cleaned = String(text || '').replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim()
  const m = cleaned.match(/\{[\s\S]*\}/)
  if (!m) return null
  try { return JSON.parse(m[0]) } catch { return null }
}

// ---------- プロンプト ----------

export interface Nb2PromptInput {
  template_type?: Nb2TemplateType
  card_title: string
  problem_text: string
  subject: string
  grade: string
  unit_name: string
  forbidden_answer: string
  previous_errors?: string[]
  edit_instruction?: string
}

const SCHEMA_BY_TYPE: Record<Nb2TemplateType, string> = {
  classify: `{
  "title": "見出し（20字以内）",
  "prompt": "児童への指示（60字以内）。例:「それぞれの国を、特徴でなかまに分けよう」",
  "predict": "操作前の予想を促す問い（60字以内）。例:「どんななかまに分かれるか、先に考えてみよう」",
  "zones": ["分類先1", "分類先2"],          // 2〜3個。名前は10字以内
  "items": [{"label": "項目名", "zone": 0}], // 4〜8個。zone は zones の添字(0始まり)。各分類先に必ず1個以上
  "hints": ["ヒント1（注目する観点）", "ヒント2（最初の1つの考え方）"],
  "insight": "全部正しく分けられたときの気づき（100字以内）。原理・しくみを説明する"
}`,
  order: `{
  "title": "見出し（20字以内）",
  "prompt": "児童への指示（60字以内）",
  "predict": "操作前の予想を促す問い（60字以内）",
  "axis": "並べる基準（例:「小さい順」）",
  "items": ["項目1", "項目2", "項目3", "項目4"], // 3〜6個。正しい順序で並べる（先頭が1番目）。各項目は15字以内
  "hints": ["ヒント1（注目する観点）", "ヒント2（最初の1つの考え方）"],
  "insight": "正しく並べられたときの気づき（100字以内）"
}`,
  match: `{
  "title": "見出し（20字以内）",
  "prompt": "児童への指示（60字以内）",
  "predict": "操作前の予想を促す問い（60字以内）",
  "pairs": [{"left": "左の語（12字以内）", "right": "対応する右の語（16字以内）"}], // 3〜5組
  "hints": ["ヒント1（注目する観点）", "ヒント2（最初の1つの考え方）"],
  "insight": "全部正しく結べたときの気づき（100字以内）"
}`,
}

export function buildNb2Prompt(input: Nb2PromptInput): string {
  const typeLine = input.template_type
    ? `テンプレート種別: ${input.template_type}（固定。変更しないこと）`
    : `テンプレート種別: classify / order / match のうち、この問題の本質に最も合うものを1つ選び、JSON の "template_type" に書くこと`
  const schema = input.template_type
    ? SCHEMA_BY_TYPE[input.template_type]
    : Object.entries(SCHEMA_BY_TYPE).map(([k, v]) => `[${k}]\n${v}`).join('\n\n')
  const forbidden = cleanText(input.forbidden_answer, 100)
  const editNote = input.edit_instruction ? `\n\n【修正指示（児童の教材に反映すること）】${cleanText(input.edit_instruction, 200)}` : ''
  const errorNote = input.previous_errors && input.previous_errors.length
    ? `\n\n【前回の出力の問題（必ず直すこと）】\n${input.previous_errors.map(e => `- ${e}`).join('\n')}`
    : ''

  return `あなたは小学校の教材設計者です。児童が画面で「さわって・考えて・気づく」ための教材の「中身のデータ」だけを作ってください。
HTML や JavaScript は書かないこと。出力は JSON 1つだけ。説明文は不要。

【学習カード】
タイトル: ${cleanText(input.card_title, 100)}
教科: ${cleanText(input.subject, 20)} / 学年: ${cleanText(input.grade, 20)} / 単元: ${cleanText(input.unit_name, 60)}
問題文: ${cleanText(input.problem_text, 500)}

${typeLine}

【出力 JSON の形】
${schema}

【必ず守ること】
1. 答えそのものを、どの項目にも・どの文にも書かない。${forbidden ? `禁止語: 「${forbidden}」（この語や言い換えを一切使わない）` : ''}
2. ヒントは答えを言わない。考え方の観点だけを示す。
3. insight は「なぜそうなるか」のしくみを説明する。答えの語は含めない。
4. 表示文字は日本語だけ。英字の語（例: km 以外の英単語）、記号の羅列、ルビは使わない。
5. 問題文に出てくる実在の名前・数量を使う。架空の名前は使わない。
6. 数量を扱う問題は、問題文の数をそのまま使い、個数を勝手に増やさない。
7. 「○か×か」「A・B・Cのどれか」のような選択式の問いにしない。児童は分類・並べ替え・結びつけで答える。
8. JSON の文字列の中に改行や「"」を入れない。${editNote}${errorNote}`
}

// ---------- 検証 ----------

export interface Nb2ValidationResult {
  ok: boolean
  spec?: Nb2Spec
  errors: string[]
  leak_checked: boolean
}

export function validateNb2Spec(type: Nb2TemplateType, raw: any, forbiddenAnswer: string): Nb2ValidationResult {
  const errors: string[] = []
  const forbidden = cleanText(forbiddenAnswer, 300)
  const texts: string[] = []
  const put = (label: string, v: unknown, max: number, required = true): string => {
    const full = cleanText(v, 1000)
    if (full.length > max) errors.push(`${label} が ${max} 字を超えています（${full.length} 字）`)
    const s = full.slice(0, max)
    if (required && !s) errors.push(`${label} が空です`)
    if (s) {
      if (hasLatinWord(s)) errors.push(`${label} に英字の語があります（日本語のみ）: ${s}`)
      texts.push(s)
    }
    return s
  }

  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['JSON として読めません'], leak_checked: false }
  }

  const title = put('title', raw.title, 20)
  const prompt = put('prompt', raw.prompt, 60)
  const predict = put('predict', raw.predict, 60)
  const insight = put('insight', raw.insight, 100)
  const hintsRaw = Array.isArray(raw.hints) ? raw.hints : []
  const hint1 = put('hints[0]', hintsRaw[0], 60)
  const hint2 = put('hints[1]', hintsRaw[1], 60)
  const base = {
    type,
    title, prompt, predict, insight,
    hints: [hint1, hint2] as [string, string],
    theory_map: THEORY_MAP[type],
  }

  let spec: Nb2Spec | undefined

  if (type === 'classify') {
    const zones = (Array.isArray(raw.zones) ? raw.zones : []).map((z: unknown) => put('zones', z, 10)).filter(Boolean)
    const itemsRaw = Array.isArray(raw.items) ? raw.items : []
    if (zones.length < 2 || zones.length > 3) errors.push(`分類先は2〜3個必要です（現在 ${zones.length}）`)
    if (new Set(zones).size !== zones.length) errors.push('分類先の名前が重複しています')
    const items = itemsRaw.map((it: any) => ({
      label: put('items.label', it?.label, 12),
      zone: Number.isInteger(it?.zone) ? it.zone : -1,
    }))
    if (items.length < 4 || items.length > 8) errors.push(`項目は4〜8個必要です（現在 ${items.length}）`)
    if (new Set(items.map((i: { label: string }) => i.label)).size !== items.length) errors.push('項目名が重複しています')
    for (const it of items) {
      if (it.zone < 0 || it.zone >= zones.length) errors.push(`項目「${it.label}」の分類先が不正です`)
    }
    for (let z = 0; z < zones.length; z++) {
      if (!items.some((it: { zone: number }) => it.zone === z)) errors.push(`分類先「${zones[z]}」に項目がありません`)
    }
    if (errors.length === 0) {
      spec = { ...base, type: 'classify', zones, items } as ClassifySpec
    }
  } else if (type === 'order') {
    const axis = put('axis', raw.axis, 20)
    const items = (Array.isArray(raw.items) ? raw.items : []).map((s: unknown) => put('items', s, 15))
    if (items.length < 3 || items.length > 6) errors.push(`項目は3〜6個必要です（現在 ${items.length}）`)
    if (new Set(items).size !== items.length) errors.push('項目が重複しています')
    if (errors.length === 0) {
      spec = { ...base, type: 'order', axis, items } as OrderSpec
    }
  } else if (type === 'match') {
    const pairsRaw = Array.isArray(raw.pairs) ? raw.pairs : []
    const pairs = pairsRaw.map((p: any) => ({
      left: put('pairs.left', p?.left, 12),
      right: put('pairs.right', p?.right, 16),
    }))
    if (pairs.length < 3 || pairs.length > 5) errors.push(`対応は3〜5組必要です（現在 ${pairs.length}）`)
    if (new Set(pairs.map((p: { left: string }) => p.left)).size !== pairs.length) errors.push('左の語が重複しています')
    if (new Set(pairs.map((p: { right: string }) => p.right)).size !== pairs.length) errors.push('右の語が重複しています')
    if (errors.length === 0) {
      spec = { ...base, type: 'match', pairs } as MatchSpec
    }
  }

  // 答え混入の検査（表示される全文が対象）
  let leakChecked = false
  if (forbidden.length >= 2) {
    leakChecked = true
    for (const t of texts) {
      const r = findAnswerLeaks(t, [forbidden])
      if (r.leaked) errors.push(`答えの語が含まれています: 「${t}」`)
    }
  }
  // 答えが未設定のカードでは答え混入検査はできない（leak_checked=false を返して呼び出し側に伝える）

  if (errors.length > 0) return { ok: false, errors, leak_checked: leakChecked }
  return { ok: true, spec, errors: [], leak_checked: leakChecked }
}

/** AI の生の出力から JSON を取り出し、テンプレート種別を決めて検証する。 */
export function parseAndValidateNb2(
  text: string,
  requested: Nb2TemplateType | undefined,
  forbiddenAnswer: string
): Nb2ValidationResult & { template_type?: Nb2TemplateType } {
  const raw = parseJsonLoose(text)
  if (!raw) return { ok: false, errors: ['JSON を取り出せませんでした'], leak_checked: false }
  const type: Nb2TemplateType | undefined = requested || raw.template_type
  if (!type || !NB2_TEMPLATE_TYPES.includes(type)) {
    return { ok: false, errors: ['template_type が classify / order / match のいずれでもありません'], leak_checked: false }
  }
  const r = validateNb2Spec(type, raw, forbiddenAnswer)
  return { ...r, template_type: type }
}
