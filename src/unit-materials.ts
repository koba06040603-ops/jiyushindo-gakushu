// 単元の資料（教科書・資料集・テスト・その他）の種類、読み取り指示、生成プロンプトへの反映。
// 種類は R2 の保存キー（private/textbooks/<種類>/...）で区別する。種類のないキーは教科書として扱う。

export type MaterialKind = 'textbook' | 'reference' | 'test' | 'other'

export const MATERIAL_R2_PREFIX = 'private/textbooks/'

export const MATERIAL_KINDS: Record<MaterialKind, { label: string, maxChars: number }> = {
  textbook: { label: '教科書', maxChars: 16000 },
  reference: { label: '資料集', maxChars: 8000 },
  test: { label: 'テスト', maxChars: 6000 },
  other: { label: 'その他', maxChars: 4000 }
}

export function isMaterialKind(v: string): v is MaterialKind {
  return Object.prototype.hasOwnProperty.call(MATERIAL_KINDS, v)
}

export function materialKindFromKey(r2Key: string): MaterialKind {
  const rest = String(r2Key || '').startsWith(MATERIAL_R2_PREFIX) ? r2Key.slice(MATERIAL_R2_PREFIX.length) : ''
  const seg = rest.includes('/') ? rest.split('/')[0] : ''
  return isMaterialKind(seg) ? seg : 'textbook'
}

export function buildMaterialExtractPrompt(kind: MaterialKind, row: any): string {
  const target = `${row.grade}・${row.subject}「${row.unit_name}」`
  const page = row.page_label ? `（対象: ${row.page_label}）` : ''
  const head = 'あなたは小学校の教師の授業準備を助けるアシスタントです。'
  const tail = '読み取れない文字は推測せず「（読み取れません）」と書くこと。添付にない内容は書かないこと。前置きやあいさつは書かず、見出しから始めること。'

  if (kind === 'test') {
    return `${head}添付は${target}の単元テストです${page}。
学習カードに落ちがないかを調べるため、次の見出しで「何が問われているか」を教師向けに整理してください。
1. 出題の観点の一覧（大問・小問ごとに1行。例: 「比例の関係を式に表す（知識・技能）」）
2. 答え方の種類（計算、用語、作図、グラフをかく、資料の読み取り、理由の記述など）を観点ごとに
3. この単元の学習で必ず扱っておくべき用語・技能・考え方
4. つまずきやすい点
注意: 問題文・選択肢・数値・解答を書き写さないこと。児童の氏名や点数が写っていても書かないこと。${tail}`
  }
  if (kind === 'reference') {
    return `${head}添付は${target}の資料集のページです${page}。
次の見出しで、この単元の学習に使える内容を教師向けに整理してください。
1. 取り上げられている事柄（見出しの順）
2. 用語・人名・地名・年号・数値（資料の記述どおりに正確に。統計は年と出典も）
3. 図・表・グラフ・地図・写真の内容（読み取れることを文章で）
4. 比べる・関連付ける・理由を考える学習に使える資料と、その視点
注意: 文章を長く引用せず、要点を整理した言葉で書くこと。${tail}`
  }
  if (kind === 'other') {
    return `${head}添付は${target}の授業で使う資料です${page}。
次の見出しで、学習内容を教師向けに整理してください。
1. 資料の種類と内容
2. 用語・決まり・数値（資料の記述どおりに正確に）
3. 図・表・グラフの内容（文章で説明）
4. 学習活動や問いに使える点
注意: 文章を長く引用せず、要点を整理した言葉で書くこと。児童の氏名などの個人情報は書かないこと。${tail}`
  }
  return `${head}添付は「${row.textbook_company || '教科書'}」の${target}の教科書ページです${page}。
次の見出しで、この単元の学習内容を教師向けに整理してください。
1. 学習の流れ（見出し・小単元の順）
2. 用語と定義、公式・決まり（教科書の記述どおりに正確に）
3. 例題の型と解き方の手順（数値・条件は教科書どおり）
4. 学習活動（作図、グラフをかく、調べる、比べる、話し合う、説明するなど）
5. 図・表・グラフの内容（文章で説明）
6. つまずきやすい点
注意: 教科書の文章を長く引用せず、要点を整理した言葉で書くこと。${tail}`
}

// 上限を超えるときは後ろのファイルを丸ごと捨てず、全ファイルに均等に割り当てる（短いファイルの余りは長いファイルに回す）
export function fitTextsToLimit(texts: string[], limit: number): string[] {
  const total = texts.reduce((n, t) => n + t.length, 0)
  if (total <= limit) return texts
  const caps = new Array(texts.length).fill(0)
  let left = limit
  const order = texts.map((t, i) => ({ i, len: t.length })).sort((a, b) => a.len - b.len)
  order.forEach((o, n) => {
    caps[o.i] = Math.min(o.len, Math.floor(left / (order.length - n)))
    left -= caps[o.i]
  })
  return texts.map((t, i) => t.slice(0, caps[i]))
}

export function buildMaterialsSection(rows: { r2_key: string, page_label?: string, extracted_text: string }[], opts: { includeTest?: boolean } = {}): string {
  const includeTest = opts.includeTest !== false
  const parts: string[] = []
  const has: Partial<Record<MaterialKind, boolean>> = {}
  for (const kind of Object.keys(MATERIAL_KINDS) as MaterialKind[]) {
    if (kind === 'test' && !includeTest) continue
    const list = rows.filter(r => materialKindFromKey(r.r2_key) === kind && (r.extracted_text || '').trim())
    if (!list.length) continue
    has[kind] = true
    const texts = fitTextsToLimit(list.map(r => r.extracted_text.trim()), MATERIAL_KINDS[kind].maxChars)
    const title = kind === 'test' ? 'テストで問われる観点' : `${MATERIAL_KINDS[kind].label}の内容`
    parts.push(`【${title}（教師が確認済み）】\n${texts.map((t, i) => `${list[i].page_label ? `（${list[i].page_label}）\n` : ''}${t}`).join('\n\n')}`)
  }
  if (!parts.length) return ''
  const rules: string[] = []
  if (has.textbook) rules.push('教科書の用語・公式・例題の型・手順・学習活動に沿って作成し、学習項目に落ちがないようにすること。')
  if (has.reference || has.other) rules.push('資料の事実・数値は記載どおりに使い、比べる・関連付ける・理由を考える学習にも生かすこと。')
  if (has.textbook || has.reference || has.other) rules.push('上記の資料で確かめられない事実や数値を付け加えないこと。')
  if (has.test) rules.push('テストの観点は学習の落ちを防ぐためだけに使うこと。すべての観点をどこかで学べるようにし、テストの問題文・数値・選択肢・答えをそのまま、または少し変えただけで出題しないこと。「テストに出る」とも書かないこと。')
  return `\n${parts.join('\n\n')}\n【上記の資料の使い方】\n${rules.map(r => `- ${r}`).join('\n')}\n- 出力は、指定されたJSON形式を必ず守ること。\n`
}
