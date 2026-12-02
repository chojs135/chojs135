import { useEffect, useState } from 'react'
import { api, TYPE_LABEL, type Category, type Member, type TxType } from '../api'
import type { Ctx } from '../App'
import { MODEL_INFO, testApiKey, type AnalysisContext } from '../claude'

type Rule = { keyword: string; type: TxType; category: string; subcategory: string }

function Budgets({ ctx }: { ctx: Ctx }) {
  const [values, setValues] = useState<Record<number, string>>({})
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    api<{ category_id: number; amount: number }[]>('/budgets').then((b) =>
      setValues(Object.fromEntries(b.map((x) => [x.category_id, x.amount.toLocaleString('ko-KR')]))),
    )
  }, [])
  const expense = ctx.categories.filter((c) => c.type === 'expense')
  async function save() {
    await api('/budgets', {
      method: 'PUT',
      body: { items: expense.map((c) => ({ category_id: c.id, amount: Number((values[c.id] ?? '').replace(/[^0-9]/g, '')) })) },
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }
  const total = expense.reduce((a, c) => a + Number((values[c.id] ?? '').replace(/[^0-9]/g, '')), 0)
  return (
    <section className="card">
      <h3>월 예산</h3>
      <p className="small muted">비워 두면 예산 없음. 대시보드에서 사용률과 초과 여부를 보여 드려요.</p>
      <div className="budget-grid">
        {expense.map((c) => (
          <label key={c.id} className="inline">
            <span>
              {c.icon} {c.name}
            </span>
            <input
              inputMode="numeric"
              placeholder="0"
              value={values[c.id] ?? ''}
              onChange={(e) => {
                const n = e.target.value.replace(/[^0-9]/g, '')
                setValues({ ...values, [c.id]: n ? Number(n).toLocaleString('ko-KR') : '' })
              }}
            />
          </label>
        ))}
      </div>
      <div className="actions">
        <span className="small muted">합계 {total.toLocaleString('ko-KR')}원</span>
        <span style={{ flex: 1 }} />
        <button className="primary" onClick={save}>
          {saved ? '저장됨 ✓' : '예산 저장'}
        </button>
      </div>
    </section>
  )
}

function Categories({ ctx }: { ctx: Ctx }) {
  const [type, setType] = useState<TxType>('expense')
  const [newName, setNewName] = useState('')
  const list = ctx.categories.filter((c) => c.type === type)

  async function updateSubs(c: Category, text: string) {
    const subs = text.split(',').map((s) => s.trim()).filter(Boolean)
    await api(`/categories/${c.id}`, { method: 'PUT', body: { subcategories: subs } })
    ctx.reloadCategories()
  }
  return (
    <section className="card">
      <h3>카테고리</h3>
      <div className="segmented">
        {(Object.keys(TYPE_LABEL) as TxType[]).map((k) => (
          <button key={k} className={type === k ? 'active' : ''} onClick={() => setType(k)}>
            {TYPE_LABEL[k]}
          </button>
        ))}
      </div>
      <ul className="cat-edit">
        {list.map((c) => (
          <li key={c.id}>
            <input
              className="cat-icon"
              defaultValue={c.icon}
              onBlur={(e) => e.target.value !== c.icon && api(`/categories/${c.id}`, { method: 'PUT', body: { icon: e.target.value } }).then(ctx.reloadCategories)}
            />
            <input
              defaultValue={c.name}
              onBlur={(e) => e.target.value && e.target.value !== c.name && api(`/categories/${c.id}`, { method: 'PUT', body: { name: e.target.value } }).then(ctx.reloadCategories)}
            />
            <input
              className="grow"
              defaultValue={c.subcategories.join(', ')}
              placeholder="세부항목 (쉼표로 구분)"
              onBlur={(e) => e.target.value !== c.subcategories.join(', ') && updateSubs(c, e.target.value)}
            />
            <button
              className="icon-btn"
              aria-label="삭제"
              onClick={async () => {
                if (!confirm(`'${c.name}' 카테고리를 삭제할까요? 기존 내역은 미분류가 됩니다.`)) return
                await api(`/categories/${c.id}`, { method: 'DELETE' })
                ctx.reloadCategories()
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <form
        className="inline"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!newName.trim()) return
          await api('/categories', { body: { type, name: newName.trim(), icon: '🏷️' } })
          setNewName('')
          ctx.reloadCategories()
        }}
      >
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="새 카테고리 이름" />
        <button>추가</button>
      </form>
    </section>
  )
}

function Rules() {
  const [rules, setRules] = useState<Rule[]>([])
  const load = () => api<Rule[]>('/rules').then(setRules)
  useEffect(() => {
    load()
  }, [])
  return (
    <section className="card">
      <h3>자동 분류 규칙</h3>
      <p className="small muted">내역의 분류를 고치면 가맹점별로 자동 저장돼요. 다음 업로드부터 AI보다 우선 적용됩니다.</p>
      {rules.length === 0 && <p className="muted small">아직 규칙이 없어요.</p>}
      <table className="simple">
        <tbody>
          {rules.map((r) => (
            <tr key={r.keyword}>
              <td>"{r.keyword}"</td>
              <td>
                {TYPE_LABEL[r.type]} › {r.category}
                {r.subcategory && ` › ${r.subcategory}`}
              </td>
              <td>
                <button className="icon-btn" aria-label="삭제" onClick={() => api(`/rules/${encodeURIComponent(r.keyword)}`, { method: 'DELETE' }).then(load)}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Members({ ctx }: { ctx: Ctx }) {
  const [form, setForm] = useState({ name: '', email: '' })
  const [msg, setMsg] = useState('')
  async function add(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    try {
      const r = await api<{ shared: boolean }>('/members', { body: form })
      setMsg(
        r.shared
          ? `${form.name}님을 추가하고 구글 시트도 공유했어요. 이 페이지 주소를 보내 주세요.`
          : `${form.name}님을 추가했어요. 구글 시트의 [공유] 버튼으로 ${form.email}을(를) 편집자로 추가해 주세요.`,
      )
      setForm({ name: '', email: '' })
      ctx.reloadMe()
    } catch (err) {
      setMsg((err as Error).message)
    }
  }
  return (
    <section className="card">
      <h3>구성원</h3>
      <table className="simple">
        <tbody>
          {ctx.me.members.map((m) => (
            <tr key={m.id}>
              <td>{m.name}</td>
              <td className="muted small">{m.email}</td>
              <td>
                <BankName member={m} onSaved={ctx.reloadMe} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted" style={{ marginTop: 12 }}>
        배우자의 <b>구글 계정 이메일</b>을 추가하면 같은 가계부를 함께 써요. 각자 자기 구글 계정으로 들어오고, 올린 내역은 올린 사람 것으로 기록돼요.
      </p>
      <form className="inline" onSubmit={add}>
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="이름" style={{ width: 90 }} required />
        <input className="grow" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="구글 계정 이메일" required />
        <button>추가</button>
      </form>
      {msg && <p className="small">{msg}</p>}
      <p className="small muted">
        <b>통장 이름</b>: 통장 내역에 찍히는 실명(예: 조진수, 이솔아)을 적어 두면 부부끼리 주고받은 이체는 지출로 잡지 않고 빼요.
      </p>
    </section>
  )
}

function BankName({ member, onSaved }: { member: Member; onSaved: () => void }) {
  const [value, setValue] = useState(member.bank_name ?? '')
  const [state, setState] = useState('')
  async function save() {
    if (value.trim() === (member.bank_name ?? '')) return
    setState('…')
    try {
      await api(`/members/${member.id}`, { method: 'PUT', body: { bank_name: value } })
      setState('✓')
      onSaved()
    } catch (err) {
      setState((err as Error).message)
    }
  }
  return (
    <span className="inline">
      <input value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} placeholder="통장 이름" style={{ width: 90 }} aria-label={`${member.name} 통장 이름`} />
      {state && <span className="small muted">{state}</span>}
    </span>
  )
}

function ApiKey({ ctx }: { ctx: Ctx }) {
  const [key, setKey] = useState('')
  const [msg, setMsg] = useState('')
  return (
    <section className="card">
      <h3>AI 분석 (Anthropic API 키)</h3>
      <p className="small">
        {ctx.me.hasApiKey ? (
          <>
            저장된 키: <code>{ctx.me.apiKeyHint}</code>
            <br />
            <span className="muted">console.anthropic.com의 키와 앞뒤 글자가 같은지 비교해 보세요. 정상 키는 sk-ant-api03- 으로 시작하고 100자 정도예요.</span>
          </>
        ) : (
          '⚠️ 아직 없어요. 키가 있어야 문서·사진을 자동으로 분석할 수 있어요.'
        )}
      </p>
      {ctx.me.hasApiKey && (
        <div className="actions" style={{ marginTop: 0, marginBottom: 8 }}>
          <button
            type="button"
            onClick={async () => {
              setMsg('확인 중…')
              try {
                const c = await api<AnalysisContext>('/analysis-context')
                await testApiKey(c.apiKey)
                setMsg('✅ 키가 정상이에요. 이제 올리기에서 분석할 수 있어요.')
              } catch (e) {
                setMsg(`❌ ${(e as Error).message}`)
              }
            }}
          >
            🔌 연결 확인
          </button>
        </div>
      )}
      <form
        className="inline"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!/^sk-ant-api/.test(key.trim())) {
            setMsg('❌ 이 키는 API 키가 아니에요. console.anthropic.com → API Keys → Create Key로 만든, sk-ant-api 로 시작하는 키를 넣어 주세요.')
            return
          }
          await api('/settings', { method: 'PUT', body: { apiKey: key } })
          setKey('')
          ctx.reloadMe()
          setMsg('저장했어요. 연결 확인 중…')
          try {
            const c = await api<AnalysisContext>('/analysis-context')
            await testApiKey(c.apiKey)
            setMsg('✅ 저장했고, 키도 정상이에요.')
          } catch (err) {
            setMsg(`❌ 저장은 했지만 키가 거절됐어요: ${(err as Error).message}`)
          }
        }}
      >
        <input className="grow" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-... (바꿀 때만 입력)" autoComplete="off" required />
        <button>저장</button>
      </form>
      {msg && <p className="small">{msg}</p>}
    </section>
  )
}

function SheetReports({ ctx }: { ctx: Ctx }) {
  const [info, setInfo] = useState<{ year: number; years: number[] } | null>(null)
  const [year, setYear] = useState(0)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    api<{ year: number; years: number[] }>('/reports').then((r) => {
      setInfo(r)
      setYear(r.year)
    })
  }, [])
  if (!info) return null
  return (
    <section className="card">
      <h3>구글 시트 정리</h3>
      <p className="small muted">
        시트의 <b>통합시트</b>와 <b>1월~12월</b> 탭은 보내주신 엑셀 가계부처럼 자동으로 정리돼요(내역을 올리거나 고칠 때마다 갱신). 원본은 <b>거래내역</b> 탭이라, 정리 탭에 직접 적은 내용은 다시 그릴 때 지워져요.
      </p>
      <div className="actions">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {info.years.map((y) => (
            <option key={y} value={y}>
              {y}년
            </option>
          ))}
        </select>
        <button
          onClick={async () => {
            setMsg('정리하는 중… (10초쯤 걸려요)')
            try {
              const r = await api<{ year: number }>('/reports', { body: { year } })
              setMsg(`✅ ${r.year}년 기준으로 다시 정리했어요.`)
            } catch (e) {
              setMsg(`❌ ${(e as Error).message}`)
            }
          }}
        >
          🔄 이 연도로 다시 정리
        </button>
        <span style={{ flex: 1 }} />
        <a className="button-link" href={ctx.me.sheetUrl} target="_blank" rel="noreferrer">
          📗 시트 열기
        </a>
      </div>
      {msg && <p className="small">{msg}</p>}
    </section>
  )
}

function ModelPicker({ ctx }: { ctx: Ctx }) {
  const [msg, setMsg] = useState('')
  return (
    <section className="card">
      <h3>AI 분석 모델</h3>
      <p className="small muted">비용은 대략적인 추정이에요(사진 영수증 1장 / 카드·은행 내역 PDF 몇 쪽). 검토 화면에서 결과가 이상하면 그때만 Opus로 다시 분석할 수 있어요.</p>
      <ul className="model-list">
        {Object.entries(MODEL_INFO).map(([id, m]) => (
          <li key={id}>
            <label className="check">
              <input
                type="radio"
                name="model"
                checked={ctx.me.model === id}
                onChange={async () => {
                  await api('/settings', { method: 'PUT', body: { model: id } })
                  setMsg('바꿨어요.')
                  ctx.reloadMe()
                }}
              />
              <span>
                <b>{m.label}</b> <span className="small muted">영수증 {m.receipt} · 내역서 {m.statement}</span>
                <br />
                <span className="small muted">{m.note}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {msg && <p className="small">{msg}</p>}
    </section>
  )
}

export default function Settings({ ctx }: { ctx: Ctx }) {
  return (
    <div className="settings">
      <section className="card">
        <h3>{ctx.me.household.name}</h3>
        <p className="small">
          로그인: {ctx.me.user.name} ({ctx.me.user.email})
        </p>
        <p className="small muted">
          모든 데이터는 구글 시트에 저장돼요. 시트의 [파일 → 버전 기록]으로 예전 상태를 되돌릴 수도 있어요.
        </p>
        <a className="button-link" href={ctx.me.sheetUrl} target="_blank" rel="noreferrer">
          📗 구글 시트 열기
        </a>
      </section>
      <SheetReports ctx={ctx} />
      <Members ctx={ctx} />
      <ApiKey ctx={ctx} />
      <ModelPicker ctx={ctx} />
      <Budgets ctx={ctx} />
      <Categories ctx={ctx} />
      <Rules />
    </div>
  )
}
