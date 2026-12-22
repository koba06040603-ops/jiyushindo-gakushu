// ====================================================================
// NB2 テンプレート描画（固定テンプレート）
// AI は教材のデータ（項目・分類先・順序・対応・ヒント・気づき）だけを返す。
// この中のコードだけが画面を組み立てる。AI の HTML / JavaScript は実行しない。
//
// 理論との対応:
//  - F3 経験学習（Kolb）: ① よそう → ② やってみよう → ③ きづこう の順に進む
//  - F7 足場かけ: まちがいが続いたときだけヒントを段階的に出す。答えは出さない
//  - F9 メタ認知: 操作の前に予想を書き、③で予想と結果を比べられる
//  - F1 視覚: 分類先の箱・並び・線で関係を示す
// ====================================================================
(function () {
  'use strict';

  var STAGES = [
    { label: '① よそう', hint: 'まず予想しよう' },
    { label: '② やってみよう', hint: 'さわって考えよう' },
    { label: '③ きづこう', hint: 'しくみを確かめよう' }
  ];

  var S = {
    wrap: 'background:linear-gradient(135deg,#F5F3FF,#FDF2F8);border:2px solid #C4B5FD;border-radius:16px;padding:12px;',
    head: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;',
    title: 'font-size:1rem;font-weight:bold;color:#5B21B6;',
    tag: 'font-size:0.65rem;color:#7C3AED;background:#EDE9FE;border-radius:6px;padding:2px 6px;',
    stageBar: 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;',
    stage: 'flex:1;min-width:120px;text-align:center;font-size:0.78rem;font-weight:bold;border-radius:10px;padding:6px 8px;',
    prompt: 'font-size:0.95rem;color:#1F2937;margin:6px 0 10px;line-height:1.7;',
    btn: 'border:none;border-radius:10px;padding:8px 14px;font-weight:bold;cursor:pointer;font-size:0.85rem;margin:4px 4px 4px 0;',
    btnMain: 'background:linear-gradient(135deg,#7C3AED,#EC4899);color:#fff;',
    btnSub: 'background:#EDE9FE;color:#5B21B6;',
    chip: 'display:inline-block;margin:4px;padding:8px 12px;border-radius:10px;border:2px solid #C4B5FD;background:#fff;cursor:pointer;font-size:0.95rem;',
    chipSel: 'display:inline-block;margin:4px;padding:8px 12px;border-radius:10px;border:3px solid #7C3AED;background:#F5F3FF;cursor:pointer;font-size:0.95rem;font-weight:bold;',
    chipBad: 'display:inline-block;margin:4px;padding:8px 12px;border-radius:10px;border:3px solid #EF4444;background:#FEF2F2;cursor:pointer;font-size:0.95rem;',
    zone: 'flex:1;min-width:130px;min-height:100px;border:2px dashed #A78BFA;border-radius:12px;padding:8px;background:#FAFAFF;',
    zoneTitle: 'font-size:0.85rem;font-weight:bold;color:#6D28D9;margin-bottom:4px;',
    row: 'display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;',
    msg: 'font-size:0.88rem;border-radius:10px;padding:8px 10px;margin-top:8px;',
    msgInfo: 'background:#EFF6FF;color:#1E40AF;',
    msgWarn: 'background:#FEF2F2;color:#B91C1C;',
    msgOk: 'background:#F0FDF4;color:#166534;',
    hint: 'background:#FFFBEB;color:#92400E;border-radius:10px;padding:8px 10px;margin-top:8px;font-size:0.88rem;',
    insight: 'background:#F0FDF4;border:2px solid #86EFAC;color:#14532D;border-radius:12px;padding:10px 12px;margin-top:10px;font-size:0.95rem;line-height:1.7;',
    predict: 'width:100%;box-sizing:border-box;border:2px solid #C4B5FD;border-radius:10px;padding:8px;font-size:0.9rem;min-height:60px;'
  };

  function mk(tag, props, kids) {
    var el = document.createElement(tag);
    var p = props || {};
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') el.textContent = String(v);
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'onclick') el.addEventListener('click', v);
      else if (k === 'oninput') el.addEventListener('input', v);
      else if (k === 'className') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, String(v));
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  function permutation(n) {
    var a = [];
    for (var i = 0; i < n; i++) a.push(i);
    return a;
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // 正解の並びと同じにならないように並べ替える（項目が2つ以上のとき）
  function shuffleNotIdentity(n) {
    var a = permutation(n);
    if (n < 2) return a;
    for (var k = 0; k < 20; k++) {
      a = shuffle(a);
      var same = true;
      for (var i = 0; i < n; i++) if (a[i] !== i) { same = false; break; }
      if (!same) break;
    }
    return a;
  }

  /**
   * 教材を container に描画する。
   * @param {HTMLElement} container
   * @param {object} spec  サーバーの検証済み spec
   */
  function renderNb2Template(container, spec) {
    if (!container || !spec) return;
    container.innerHTML = '';

    var state = {
      stage: 0,
      predict: '',
      wrong: 0,
      done: false,
      msg: '',
      msgKind: 'info',
      // classify
      placed: {},
      selected: null,
      // order
      pool: shuffleNotIdentity(spec.items ? spec.items.length : 0),
      seq: [],
      // match
      rightOrder: shuffleNotIdentity(spec.pairs ? spec.pairs.length : 0),
      pending: null,
      pairs: {}
    };

    function reset() {
      state.stage = 0;
      state.wrong = 0;
      state.done = false;
      state.msg = '';
      state.msgKind = 'info';
      state.placed = {};
      state.selected = null;
      state.pool = shuffleNotIdentity(spec.items ? spec.items.length : 0);
      state.seq = [];
      state.rightOrder = shuffleNotIdentity(spec.pairs ? spec.pairs.length : 0);
      state.pending = null;
      state.pairs = {};
      draw();
    }

    function setMsg(kind, text) {
      state.msgKind = kind;
      state.msg = text;
    }

    function hintText() {
      if (state.wrong <= 0 || state.done) return '';
      return state.wrong === 1 ? spec.hints[0] : spec.hints[1];
    }

    function goStage(n) {
      state.stage = n;
      state.msg = '';
      draw();
    }

    // ---------- 種類ごとの作業画面 ----------

    function classifyWork(wrongSet) {
      var pool = [];
      spec.items.forEach(function (it, idx) {
        if (state.placed[idx] === undefined) {
          pool.push(mk('span', {
            style: state.selected === idx ? S.chipSel : S.chip,
            text: it.label,
            onclick: function () { state.selected = (state.selected === idx) ? null : idx; draw(); }
          }));
        }
      });
      var zones = spec.zones.map(function (zoneName, z) {
        var inZone = [];
        spec.items.forEach(function (it, idx) {
          if (state.placed[idx] === z) {
            inZone.push(mk('span', {
              style: wrongSet && wrongSet[idx] ? S.chipBad : S.chip,
              text: it.label,
              title: 'タップではずす',
              onclick: function () { delete state.placed[idx]; setMsg('info', ''); draw(); }
            }));
          }
        });
        return mk('div', {
          style: S.zone,
          onclick: function () {
            if (state.selected === null) return;
            state.placed[state.selected] = z;
            state.selected = null;
            setMsg('info', '');
            draw();
          }
        }, [mk('div', { style: S.zoneTitle, text: zoneName }), mk('div', { style: S.row }, inZone)]);
      });
      return [
        mk('p', { style: 'font-size:0.8rem;color:#6B7280;margin:0 0 4px;', text: 'ことばをタップ → 箱をタップで入れられます（入れたものは、タップではずせます）' }),
        mk('div', { style: S.row }, pool),
        mk('div', { style: S.row + 'margin-top:8px;' }, zones)
      ];
    }

    function orderWork(wrongFlag) {
      var poolEls = state.pool.map(function (idx) {
        return mk('span', {
          style: S.chip,
          text: spec.items[idx],
          onclick: function () { state.seq.push(idx); state.pool = state.pool.filter(function (x) { return x !== idx; }); setMsg('info', ''); draw(); }
        });
      });
      var seqEls = state.seq.map(function (idx, pos) {
        return mk('span', {
          style: wrongFlag ? S.chipBad : S.chipSel,
          text: (pos + 1) + '. ' + spec.items[idx],
          title: 'タップではずす',
          onclick: function () {
            state.seq.splice(pos, 1);
            state.pool.push(idx);
            setMsg('info', '');
            draw();
          }
        });
      });
      return [
        mk('p', { style: 'font-size:0.8rem;color:#6B7280;margin:0 0 4px;', text: '並べる基準: ' + (spec.axis || '') + '　（上から順にタップ。並べたものはタップではずせます）' }),
        mk('div', { style: S.row }, poolEls),
        mk('p', { style: 'font-size:0.8rem;color:#6B7280;margin:10px 0 4px;', text: 'ならんだじゅん' }),
        mk('div', { style: S.row + 'min-height:44px;border:2px dashed #A78BFA;border-radius:12px;padding:6px;' }, seqEls)
      ];
    }

    function matchWork() {
      var lefts = spec.pairs.map(function (p, i) {
        var paired = state.pairs[i] !== undefined;
        var sel = state.pending === i;
        return mk('button', {
          style: S.btn + (sel ? 'background:#7C3AED;color:#fff;' : paired ? 'background:#DDD6FE;color:#5B21B6;' : 'background:#fff;color:#1F2937;border:2px solid #C4B5FD;'),
          text: p.left,
          onclick: function () {
            if (paired) { delete state.pairs[i]; state.pending = null; setMsg('info', ''); draw(); return; }
            state.pending = (state.pending === i) ? null : i; setMsg('info', ''); draw();
          }
        });
      });
      var rights = state.rightOrder.map(function (j) {
        var usedBy = Object.keys(state.pairs).filter(function (k) { return state.pairs[k] === j; });
        return mk('button', {
          style: S.btn + (usedBy.length ? 'background:#DDD6FE;color:#5B21B6;' : 'background:#fff;color:#1F2937;border:2px solid #FBCFE8;'),
          text: spec.pairs[j].right,
          onclick: function () {
            if (state.pending === null) { setMsg('info', 'まず左のことばをタップしてね'); draw(); return; }
            state.pairs[state.pending] = j;
            state.pending = null;
            setMsg('info', '');
            draw();
          }
        });
      });
      var lines = Object.keys(state.pairs).map(function (k) {
        return mk('div', { style: 'font-size:0.85rem;color:#374151;', text: spec.pairs[k].left + '  ↔  ' + spec.pairs[state.pairs[k]].right });
      });
      return [
        mk('p', { style: 'font-size:0.8rem;color:#6B7280;margin:0 0 4px;', text: '左のことばをタップ → 右のことばをタップで線をつなげます（つないだ左をタップするとはずれます）' }),
        mk('div', { style: 'display:flex;gap:12px;flex-wrap:wrap;' }, [
          mk('div', { style: 'flex:1;min-width:140px;display:flex;flex-direction:column;gap:6px;' }, lefts),
          mk('div', { style: 'flex:1;min-width:140px;display:flex;flex-direction:column;gap:6px;' }, rights)
        ]),
        mk('div', { style: 'margin-top:8px;' }, lines)
      ];
    }

    // ---------- 判定 ----------

    function check() {
      if (spec.type === 'classify') {
        var missing = spec.items.some(function (_, idx) { return state.placed[idx] === undefined; });
        if (missing) { setMsg('warn', 'まだ箱に入っていないことばがあるよ'); draw(); return; }
        var bad = {};
        var anyBad = false;
        spec.items.forEach(function (it, idx) {
          if (state.placed[idx] !== it.zone) { bad[idx] = true; anyBad = true; }
        });
        if (!anyBad) return finish();
        state.wrong++;
        state.wrongSet = bad;
        setMsg('warn', '赤いことばは、ちがう箱かもしれないよ。ほかの箱も考えてみよう');
        draw();
        return;
      }
      if (spec.type === 'order') {
        if (state.seq.length < spec.items.length) { setMsg('warn', 'ぜんぶのことばを並べてから確かめよう'); draw(); return; }
        var ok = state.seq.every(function (idx, pos) { return idx === pos; });
        if (ok) return finish();
        state.wrong++;
        state.wrongFlag = true;
        setMsg('warn', '並びがちがうところがあるよ。もう一度考えてみよう');
        draw();
        return;
      }
      if (spec.type === 'match') {
        var all = spec.pairs.every(function (_, i) { return state.pairs[i] !== undefined; });
        if (!all) { setMsg('warn', 'ぜんぶの左のことばに、右のことばをつなごう'); draw(); return; }
        var allOk = spec.pairs.every(function (_, i) { return state.pairs[i] === i; });
        if (allOk) return finish();
        state.wrong++;
        setMsg('warn', 'つながりがちがうものがあるよ。もう一度考えてみよう');
        draw();
      }
    }

    function finish() {
      state.done = true;
      state.stage = 2;
      state.msg = '';
      state.wrongSet = null;
      state.wrongFlag = false;
      draw();
    }

    // ---------- 画面組み立て ----------

    function draw() {
      container.innerHTML = '';
      var stageBar = mk('div', { style: S.stageBar }, STAGES.map(function (st, i) {
        var active = state.stage === i;
        var colors = active ? 'background:#7C3AED;color:#fff;' : (i < state.stage || (i === 2 && state.done)) ? 'background:#DDD6FE;color:#5B21B6;' : 'background:#F3F4F6;color:#6B7280;';
        return mk('div', {
          style: S.stage + colors,
          text: st.label,
          title: st.hint,
          onclick: function () { if (i === 2 && !state.done) return; goStage(i); }
        });
      }));

      var body = [];
      if (state.stage === 0) {
        body.push(mk('p', { style: S.prompt, text: spec.prompt }));
        body.push(mk('p', { style: 'font-size:0.85rem;color:#5B21B6;font-weight:bold;margin:0 0 4px;', text: spec.predict }));
        body.push(mk('textarea', {
          style: S.predict,
          placeholder: 'ここに予想を書いてみよう（書かなくてもOK）',
          value: state.predict,
          oninput: function (e) { state.predict = e.target.value; }
        }));
        body.push(mk('div', { style: 'margin-top:8px;' }, [
          mk('button', { style: S.btn + S.btnMain, text: 'よそうできたので、やってみる', onclick: function () { goStage(1); } })
        ]));
      } else if (state.stage === 1) {
        body.push(mk('p', { style: S.prompt, text: spec.prompt }));
        if (state.predict) body.push(mk('p', { style: 'font-size:0.8rem;color:#6B7280;margin:0 0 6px;', text: 'さっきの予想：' + state.predict }));
        if (spec.type === 'classify') body.push.apply(body, classifyWork(state.wrongSet));
        if (spec.type === 'order') body.push.apply(body, orderWork(state.wrongFlag));
        if (spec.type === 'match') body.push.apply(body, matchWork());
        body.push(mk('div', { style: 'margin-top:10px;' }, [
          mk('button', { style: S.btn + S.btnMain, text: 'これでかくにん', onclick: check }),
          mk('button', { style: S.btn + S.btnSub, text: 'やりなおす', onclick: function () { reset(); } })
        ]));
        if (state.msg) body.push(mk('div', { style: S.msg + (state.msgKind === 'warn' ? S.msgWarn : state.msgKind === 'ok' ? S.msgOk : S.msgInfo), text: state.msg }));
        var h = hintText();
        if (h) body.push(mk('div', { style: S.hint, text: 'ヒント：' + h }));
      } else {
        body.push(mk('div', { style: S.insight }, [
          mk('div', { style: 'font-weight:bold;margin-bottom:4px;', text: 'できたね！ きづいたこと' }),
          mk('div', { text: spec.insight })
        ]));
        if (state.predict) body.push(mk('p', { style: 'font-size:0.8rem;color:#6B7280;margin:8px 0 0;', text: 'さっきの予想：' + state.predict + '　→　やってみて、どうだったかな？' }));
        body.push(mk('div', { style: 'margin-top:10px;' }, [
          mk('button', { style: S.btn + S.btnSub, text: 'もういちどやってみる', onclick: function () { reset(); } })
        ]));
      }

      container.appendChild(mk('div', { style: S.wrap }, [
        mk('div', { style: S.head }, [
          mk('div', { style: S.title, text: spec.title || 'やってみよう' }),
          mk('span', { style: S.tag, text: 'NB2 テンプレート教材' })
        ]),
        stageBar,
        mk('div', null, body)
      ]));
    }

    draw();
  }

  window.renderNb2Template = renderNb2Template;
})();
