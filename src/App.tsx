import { useEffect, useState, useCallback } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase as db } from './supabase'

type Project = { id: string; name: string; client: string | null; description: string | null; opened_on: string; notes: string | null; updated_at: string }
type Plan = { id: string; project_id: string; name: string }
type Item = { id: string; plan_id: string; parent_id: string | null; title: string; explanation: string | null; done: boolean; not_relevant: boolean; note: string | null; position: number }
type Tpl = { id: string; name: string }
type TItem = { id: string; template_id: string; parent_id: string | null; title: string; explanation: string | null; position: number }
type View = { n: 'projects' } | { n: 'project'; id: string } | { n: 'plan'; id: string; pid: string } | { n: 'admin' }

const pct = (items: Item[]) => { const r = items.filter(i => !i.not_relevant); return r.length ? Math.round(100 * r.filter(i => i.done).length / r.length) : 0 }
const status = (p: number, items: Item[]) => p === 100 ? 'הושלמה' : items.some(i => i.done) ? 'בתהליך' : 'טרם התחילה'
const Bar = ({ v }: { v: number }) => <div className="h-2 bg-sage-light rounded-full"><div className="h-2 bg-olive rounded-full" style={{ width: v + '%' }} /></div>

export default function App() {
  const [s, setS] = useState<Session | null>(null); const [ready, setReady] = useState(false)
  const [admin, setAdmin] = useState(false); const [v, setV] = useState<View>({ n: 'projects' })
  useEffect(() => { db.auth.getSession().then(({ data }) => { setS(data.session); setReady(true) }); const { data } = db.auth.onAuthStateChange((_, x) => setS(x)); return () => data.subscription.unsubscribe() }, [])
  useEffect(() => { if (s) db.from('profiles').select('role').eq('id', s.user.id).single().then(({ data }) => setAdmin(data?.role === 'admin')); else setAdmin(false) }, [s])
  if (!ready) return null
  if (!s) return <Auth />
  return <div className="min-h-screen">
    <header className="noprint bg-white border-b border-sage-light"><div className="max-w-5xl mx-auto p-3 flex items-center gap-3 flex-wrap">
      <button onClick={() => setV({ n: 'projects' })} className="text-right"><div className="text-xl font-bold text-olive">NofCheck</div><div className="text-xs text-gray-500">כל התכניות. כל הפרטים. בלי לפספס.</div></button>
      <div className="flex-1" />
      {admin && <button className="btn2" onClick={() => setV({ n: 'admin' })}>ספריית תבניות</button>}
      <span className="text-sm text-gray-500">{s.user.email}</span>
      <button className="btn2" onClick={() => db.auth.signOut()}>יציאה</button></div></header>
    <main className="max-w-5xl mx-auto p-4">
      {v.n === 'projects' && <Projects open={id => setV({ n: 'project', id })} />}
      {v.n === 'project' && <ProjectView id={v.id} back={() => setV({ n: 'projects' })} open={(id) => setV({ n: 'plan', id, pid: (v as any).id })} />}
      {v.n === 'plan' && <PlanView id={v.id} back={() => setV({ n: 'project', id: v.pid })} />}
      {v.n === 'admin' && admin && <Admin />}
    </main></div>
}

function Auth() {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in'); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [msg, setMsg] = useState('')
  const go = async () => {
    setMsg('')
    if (mode === 'in') { const { error } = await db.auth.signInWithPassword({ email, password: pw }); if (error) setMsg('פרטי ההתחברות שגויים') }
    else if (mode === 'up') { const { data, error } = await db.auth.signUp({ email, password: pw }); if (error) setMsg(error.message); else if (!data.session) setMsg('נשלח אלייך מייל אישור. לחצי על הקישור ואז התחברי.') }
    else { const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin }); setMsg(error ? error.message : 'נשלח מייל לשחזור סיסמה') }
  }
  return <div className="min-h-screen flex items-center justify-center p-4"><div className="card w-full max-w-sm space-y-3">
    <div className="text-center"><div className="text-3xl font-bold text-olive">NofCheck</div><div className="text-sm text-gray-500">כל התכניות. כל הפרטים. בלי לפספס.</div></div>
    <input className="inp" type="email" placeholder="דוא״ל" value={email} onChange={e => setEmail(e.target.value)} />
    {mode !== 'reset' && <input className="inp" type="password" placeholder="סיסמה (לפחות 6 תווים)" value={pw} onChange={e => setPw(e.target.value)} />}
    <button className="btn w-full" onClick={go}>{mode === 'in' ? 'התחברות' : mode === 'up' ? 'הרשמה' : 'שלחי קישור לשחזור'}</button>
    {msg && <p className="text-sm text-olive-dark">{msg}</p>}
    <div className="flex justify-between text-sm text-olive-dark"><button onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'פתיחת חשבון' : 'חזרה להתחברות'}</button><button onClick={() => setMode('reset')}>שכחתי סיסמה</button></div></div></div>
}

function Projects({ open }: { open: (id: string) => void }) {
  const [list, setList] = useState<Project[]>([]); const [plans, setPlans] = useState<Plan[]>([]); const [items, setItems] = useState<Item[]>([])
  const [q, setQ] = useState(''); const [form, setForm] = useState<Partial<Project> | null>(null)
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([db.from('projects').select('*').order('updated_at', { ascending: false }), db.from('project_plans').select('*'), db.from('checklist_items').select('*')])
    setList(a.data ?? []); setPlans(b.data ?? []); setItems(c.data ?? [])
  }, [])
  useEffect(() => { load() }, [load])
  const save = async () => {
    if (!form?.name) return
    const row = { name: form.name, client: form.client, description: form.description, opened_on: form.opened_on || undefined, notes: form.notes, updated_at: new Date().toISOString() }
    if (form.id) await db.from('projects').update(row).eq('id', form.id); else { const { data, error } = await db.from('projects').insert(row).select().single(); if (error) { alert('שגיאה: ' + error.message); return } if (data) { setForm(null); return open(data.id) } }
    setForm(null); load()
  }
  const del = async (p: Project) => { if (confirm(`למחוק את הפרויקט "${p.name}" וכל התכניות שבו? אי אפשר לשחזר.`)) { await db.from('projects').delete().eq('id', p.id); load() } }
  const shown = list.filter(p => (p.name + (p.client ?? '')).includes(q))
  return <div className="space-y-4">
    <div className="flex gap-2 flex-wrap"><h1 className="text-2xl font-bold flex-1">הפרויקטים שלי</h1><input className="inp !w-56" placeholder="חיפוש פרויקט" value={q} onChange={e => setQ(e.target.value)} /><button className="btn" onClick={() => setForm({ opened_on: new Date().toISOString().slice(0, 10) })}>+ פרויקט חדש</button></div>
    {form && <div className="card space-y-2"><h2 className="font-bold">{form.id ? 'עריכת פרויקט' : 'פרויקט חדש'}</h2>
      <input className="inp" placeholder="שם הפרויקט" value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} />
      <input className="inp" placeholder="לקוח / יישוב" value={form.client ?? ''} onChange={e => setForm({ ...form, client: e.target.value })} />
      <input className="inp" placeholder="תיאור קצר" value={form.description ?? ''} onChange={e => setForm({ ...form, description: e.target.value })} />
      <input className="inp" type="date" value={form.opened_on ?? ''} onChange={e => setForm({ ...form, opened_on: e.target.value })} />
      <textarea className="inp" placeholder="הערות כלליות" value={form.notes ?? ''} onChange={e => setForm({ ...form, notes: e.target.value })} />
      <div className="flex gap-2"><button className="btn" onClick={save}>שמירה</button><button className="btn2" onClick={() => setForm(null)}>ביטול</button></div></div>}
    {!shown.length && <p className="text-gray-500">אין פרויקטים עדיין. לחצי על "פרויקט חדש".</p>}
    <div className="grid gap-3 sm:grid-cols-2">{shown.map(p => {
      const pp = plans.filter(x => x.project_id === p.id); const its = items.filter(i => pp.some(x => x.id === i.plan_id)); const v = pct(its)
      return <div key={p.id} className="card space-y-2"><div className="flex justify-between"><button className="font-bold text-lg text-olive-dark" onClick={() => open(p.id)}>{p.name}</button><span className="text-xs bg-sage-light rounded px-2 py-1 h-fit">{!pp.length ? 'ללא תכניות' : status(v, its)}</span></div>
        <div className="text-sm text-gray-500">{p.client} · נפתח {p.opened_on} · {pp.length} תכניות</div><Bar v={v} /><div className="text-sm">{v}% התקדמות</div>
        <div className="flex gap-2"><button className="btn2" onClick={() => open(p.id)}>כניסה</button><button className="btn2" onClick={() => setForm(p)}>עריכה</button><button className="btn2 text-red-700" onClick={() => del(p)}>מחיקה</button></div></div>
    })}</div></div>
}

function ProjectView({ id, back, open }: { id: string; back: () => void; open: (id: string) => void }) {
  const [p, setP] = useState<Project | null>(null); const [plans, setPlans] = useState<Plan[]>([]); const [items, setItems] = useState<Item[]>([]); const [tpls, setTpls] = useState<Tpl[]>([]); const [sel, setSel] = useState('')
  const load = useCallback(async () => {
    const a = await db.from('projects').select('*').eq('id', id).single(); setP(a.data)
    const b = await db.from('project_plans').select('*').eq('project_id', id).order('created_at'); setPlans(b.data ?? [])
    const c = await db.from('checklist_items').select('*').in('plan_id', (b.data ?? []).map(x => x.id)); setItems(c.data ?? [])
    const d = await db.from('templates').select('id,name').eq('published', true).order('position'); setTpls(d.data ?? [])
  }, [id])
  useEffect(() => { load() }, [load])
  const add = async () => { if (!sel) return; const { error } = await db.rpc('add_plan_from_template', { p_project: id, p_template: sel }); if (error) alert(error.message); setSel(''); load() }
  const rm = async (pl: Plan) => { if (confirm(`להסיר את "${pl.name}" מהפרויקט?`)) { await db.from('project_plans').delete().eq('id', pl.id); load() } }
  const summary = () => { const t = plans.map(pl => { const its = items.filter(i => i.plan_id === pl.id); return `${pl.name}: ${pct(its)}% (${its.filter(i => i.done).length}/${its.filter(i => !i.not_relevant).length})` }).join('\n'); const w = window.open('', '_blank'); w?.document.write(`<pre dir="rtl" style="font:16px sans-serif">${p?.name}\n\n${t}</pre>`); w?.print() }
  if (!p) return null
  return <div className="space-y-4"><div className="flex gap-2 items-center flex-wrap"><button className="btn2 noprint" onClick={back}>← חזרה</button><h1 className="text-2xl font-bold flex-1">{p.name}</h1><button className="btn2 noprint" onClick={summary}>סיכום התקדמות / PDF</button></div>
    <p className="text-gray-500">{p.client} {p.description && '· ' + p.description}</p>
    <div className="card noprint flex gap-2 flex-wrap"><select className="inp !w-64" value={sel} onChange={e => setSel(e.target.value)}><option value="">הוספת תכנית מהספרייה…</option>{tpls.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select><button className="btn" onClick={add}>הוספה</button></div>
    <div className="grid gap-3 sm:grid-cols-2">{plans.map(pl => { const its = items.filter(i => i.plan_id === pl.id); const v = pct(its)
      return <div key={pl.id} className="card space-y-2"><div className="flex justify-between"><b>{pl.name}</b><span className="text-xs bg-sage-light rounded px-2 py-1">{status(v, its)}</span></div><Bar v={v} />
        <div className="text-sm">{its.filter(i => i.done).length} מתוך {its.filter(i => !i.not_relevant).length} סעיפים · {v}%</div>
        <div className="flex gap-2 noprint"><button className="btn" onClick={() => open(pl.id)}>לצ׳קליסט</button><button className="btn2" onClick={() => rm(pl)}>הסרה</button></div></div> })}</div></div>
}

function PlanView({ id, back }: { id: string; back: () => void }) {
  const [plan, setPlan] = useState<Plan | null>(null); const [items, setItems] = useState<Item[]>([]); const [q, setQ] = useState(''); const [f, setF] = useState('all'); const [saved, setSaved] = useState('')
  const load = useCallback(async () => { setPlan((await db.from('project_plans').select('*').eq('id', id).single()).data); setItems((await db.from('checklist_items').select('*').eq('plan_id', id).order('position')).data ?? []) }, [id])
  useEffect(() => { load() }, [load])
  const upd = async (it: Item, patch: Partial<Item>) => { setItems(xs => xs.map(x => x.id === it.id ? { ...x, ...patch } : x)); await db.from('checklist_items').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', it.id); setSaved(new Date().toLocaleTimeString('he-IL')) }
  const add = async (parent: string | null) => { const title = prompt('שם הסעיף'); if (!title) return; await db.from('checklist_items').insert({ plan_id: id, parent_id: parent, title, position: items.length + 1 }); load() }
  const edit = async (it: Item) => { const t = prompt('עריכת סעיף', it.title); if (t) upd(it, { title: t }) }
  const del = async (it: Item) => { if (confirm('למחוק את הסעיף ותתי הסעיפים?')) { await db.from('checklist_items').delete().eq('id', it.id); load() } }
  const match = (i: Item) => i.title.includes(q) && (f === 'all' || (f === 'open' && !i.done && !i.not_relevant) || (f === 'done' && i.done) || (f === 'na' && i.not_relevant))
  const row = (it: Item, depth: number): JSX.Element | null => { const kids = items.filter(x => x.parent_id === it.id); const show = match(it) || kids.some(k => match(k))
    if (!show) return null
    return <div key={it.id} style={{ marginInlineStart: depth * 20 }} className="border-b border-gray-100 py-2">
      <div className="flex items-center gap-2 flex-wrap"><input type="checkbox" className="w-5 h-5 accent-olive" checked={it.done} disabled={it.not_relevant} onChange={e => upd(it, { done: e.target.checked })} />
        <span className={it.not_relevant ? 'line-through text-gray-400' : it.done ? 'text-gray-500' : ''}>{it.title}</span><span className="flex-1" />
        <span className="noprint flex gap-1 text-xs"><button className="btn2" onClick={() => upd(it, { not_relevant: !it.not_relevant })}>{it.not_relevant ? 'החזרה' : 'לא רלוונטי'}</button><button className="btn2" onClick={() => add(it.id)}>+ תת סעיף</button><button className="btn2" onClick={() => edit(it)}>עריכה</button><button className="btn2" onClick={() => del(it)}>מחיקה</button></span></div>
      {it.explanation && <p className="text-xs text-gray-500 ms-7">{it.explanation}</p>}
      <input className="inp !py-1 text-sm ms-7 mt-1 !w-[calc(100%-1.75rem)]" placeholder="הערות" defaultValue={it.note ?? ''} onBlur={e => e.target.value !== (it.note ?? '') && upd(it, { note: e.target.value })} />
      {kids.map(k => row(k, depth + 1))}</div> }
  const v = pct(items)
  if (!plan) return null
  return <div className="space-y-3"><div className="flex gap-2 items-center flex-wrap"><button className="btn2 noprint" onClick={back}>← חזרה</button><h1 className="text-2xl font-bold flex-1">{plan.name}</h1><button className="btn2 noprint" onClick={() => window.print()}>הדפסה / PDF</button></div>
    <Bar v={v} /><div className="text-sm text-gray-500">{v}% הושלם {saved && `· נשמר אוטומטית ${saved}`}</div>
    <div className="noprint flex gap-2 flex-wrap"><input className="inp !w-56" placeholder="חיפוש סעיף" value={q} onChange={e => setQ(e.target.value)} />
      <select className="inp !w-48" value={f} onChange={e => setF(e.target.value)}><option value="all">כל הסעיפים</option><option value="open">שטרם הושלמו</option><option value="done">שהושלמו</option><option value="na">לא רלוונטיים</option></select><button className="btn" onClick={() => add(null)}>+ סעיף</button></div>
    <div className="card">{items.filter(i => !i.parent_id).map(i => row(i, 0))}</div></div>
}

function Admin() {
  const [tpls, setTpls] = useState<(Tpl & { description: string | null })[]>([]); const [cur, setCur] = useState<string>(''); const [items, setItems] = useState<TItem[]>([])
  const lt = useCallback(async () => setTpls((await db.from('templates').select('*').order('position')).data ?? []), [])
  const li = useCallback(async () => { if (cur) setItems((await db.from('template_items').select('*').eq('template_id', cur).order('position')).data ?? []) }, [cur])
  useEffect(() => { lt() }, [lt]); useEffect(() => { li() }, [li])
  const newT = async () => { const name = prompt('שם סוג התכנית החדש'); if (name) { await db.from('templates').insert({ name, position: tpls.length + 1 }); lt() } }
  const renT = async () => { const t = tpls.find(x => x.id === cur); const name = prompt('שם חדש', t?.name); if (name) { await db.from('templates').update({ name, updated_at: new Date().toISOString() }).eq('id', cur); lt() } }
  const delT = async () => { if (confirm('למחוק את התבנית? פרויקטים קיימים לא יושפעו.')) { await db.from('templates').delete().eq('id', cur); setCur(''); lt() } }
  const add = async (parent: string | null) => { const title = prompt('שם הסעיף'); if (title) { await db.from('template_items').insert({ template_id: cur, parent_id: parent, title, position: items.length + 1 }); li() } }
  const edit = async (i: TItem) => { const title = prompt('שם הסעיף', i.title); if (!title) return; const explanation = prompt('הסבר מקצועי (אפשר להשאיר ריק)', i.explanation ?? ''); await db.from('template_items').update({ title, explanation }).eq('id', i.id); li() }
  const del = async (i: TItem) => { if (confirm('למחוק?')) { await db.from('template_items').delete().eq('id', i.id); li() } }
  const move = async (i: TItem, d: number) => { const sib = items.filter(x => x.parent_id === i.parent_id); const k = sib.findIndex(x => x.id === i.id); const o = sib[k + d]; if (!o) return; await Promise.all([db.from('template_items').update({ position: o.position }).eq('id', i.id), db.from('template_items').update({ position: i.position }).eq('id', o.id)]); li() }
  const ver = async () => { const { count } = await db.from('template_versions').select('*', { count: 'exact', head: true }).eq('template_id', cur); await db.from('template_versions').insert({ template_id: cur, version: (count ?? 0) + 1, snapshot: items }); alert('נשמרה גרסה ' + ((count ?? 0) + 1)) }
  const row = (i: TItem, d: number): JSX.Element => <div key={i.id} style={{ marginInlineStart: d * 20 }} className="py-1 border-b border-gray-100"><div className="flex gap-1 items-center flex-wrap"><span className="flex-1">{i.title}</span>
    <button className="btn2" onClick={() => move(i, -1)}>↑</button><button className="btn2" onClick={() => move(i, 1)}>↓</button><button className="btn2" onClick={() => add(i.id)}>+ תת</button><button className="btn2" onClick={() => edit(i)}>עריכה</button><button className="btn2" onClick={() => del(i)}>מחיקה</button></div>
    {i.explanation && <p className="text-xs text-gray-500">{i.explanation}</p>}{items.filter(x => x.parent_id === i.id).map(x => row(x, d + 1))}</div>
  return <div className="space-y-3"><h1 className="text-2xl font-bold">ספריית התבניות (מנהלת)</h1>
    <p className="text-sm text-gray-500">שינוי בתבנית לא משנה פרויקטים קיימים — רק פרויקטים חדשים יקבלו את הגרסה העדכנית.</p>
    <div className="flex gap-2 flex-wrap"><select className="inp !w-64" value={cur} onChange={e => setCur(e.target.value)}><option value="">בחרי תבנית…</option>{tpls.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select><button className="btn" onClick={newT}>+ תבנית חדשה</button>
      {cur && <><button className="btn2" onClick={renT}>שינוי שם</button><button className="btn2" onClick={ver}>שמירת גרסה</button><button className="btn2 text-red-700" onClick={delT}>מחיקה</button></>}</div>
    {cur && <div className="card"><button className="btn mb-2" onClick={() => add(null)}>+ סעיף</button>{items.filter(i => !i.parent_id).map(i => row(i, 0))}</div>}</div>
}
