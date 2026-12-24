import html,re,sys,json
# Генератор читаемых протоколов: данные -> HTML и MD
V={'ok':('Принято','🟢'),'fix':('Исправить','🟠'),'done':('Закрыть: уже сделано','⚪'),'wait':('Отложено с условием','🔵'),'own':('Предложено вам','🟣')}
CSS='''*{box-sizing:border-box}body{margin:0;background:#f6f5f2;color:#22252b;font:17px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:820px;margin:0 auto;padding:28px 18px 60px}h1{font-size:28px;line-height:1.2;margin:0 0 6px}h2{font-size:21px;margin:38px 0 12px}.sub{color:#676c76;margin:0 0 22px;font-size:15px}.lead{background:#fff;border:1px solid #dedcd6;border-radius:12px;padding:16px 20px}.lead ul,.lead ol{margin:6px 0;padding-left:22px}.lead li{margin:7px 0}.sum{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0}.sum a{text-decoration:none;color:inherit;background:#fff;border:1px solid #dedcd6;border-radius:10px;padding:8px 14px;font-size:15px}.sum b{font-size:19px;margin-right:6px}.c{background:#fff;border:1px solid #dedcd6;border-left:5px solid var(--k);border-radius:10px;padding:14px 18px;margin:12px 0}.c h3{font-size:17.5px;margin:0 0 6px;line-height:1.35}.c p{margin:5px 0}.c .m{background:rgba(125,125,125,.1);border-radius:7px;padding:8px 12px}.c .r{font-weight:600}.c details{margin-top:8px;color:#676c76;font-size:14px}.c summary{cursor:pointer}.ok{--k:#3d8b5a}.fix{--k:#c9762b}.done{--k:#9a9da3}.wait{--k:#3f73b5}.own{--k:#7d57b5}table{border-collapse:collapse;width:100%;background:#fff;font-size:15.5px}td,th{border:1px solid #dedcd6;padding:9px 11px;text-align:left;vertical-align:top}th{background:#eeece7}.tw{overflow-x:auto}code{font-size:.9em}
@media(prefers-color-scheme:dark){body{background:#17191d;color:#e4e5e8}.lead,.c,.sum a,table{background:#20232a;border-color:#373b44}td,th{border-color:#373b44}th{background:#2a2e36}.sub,.c details{color:#a2a7b1}}
@media print{body{background:#fff}.c{break-inside:avoid}}'''
def h(s): return re.sub(r'`(.+?)`',r'<code>\1</code>',re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False)))
def page(t,b): return f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(t)}</title><style>{CSS}</style></head><body><main>{b}</main></body></html>'
def table(rows):
    H='<div class="tw"><table><tr>'+''.join(f'<th>{h(x)}</th>' for x in rows[0])+'</tr>'+''.join('<tr>'+''.join(f'<td>{h(x)}</td>' for x in r)+'</tr>' for r in rows[1:])+'</table></div>'
    M='| '+' | '.join(rows[0])+' |\n|'+'---|'*len(rows[0])+'\n'+''.join('| '+' | '.join(r)+' |\n' for r in rows[1:])
    return H,M
def proto(d,out):
    n={k:sum(c.get('n',1) for c in d['cards'] if c['v']==k) for k in V}
    b=f"<h1>{h(d['title'])}</h1><p class=sub>{h(d['sub'])}</p><div class=lead><b>Главное за минуту</b><ul>"+''.join(f'<li>{h(x)}</li>' for x in d['lead'])+'</ul></div><div class=sum>'
    m=f"# {d['title']}\n\n{d['sub']}\n\n## Главное за минуту\n\n"+''.join(f'- {x}\n' for x in d['lead'])+'\n'
    for k in d['order']: b+=f'<a href="#{k}">{V[k][1]} <b>{n[k]}</b>{V[k][0]}</a>'
    b+='</div>'; m+=' · '.join(f'{V[k][1]} {V[k][0]}: **{n[k]}**' for k in d['order'])+'\n'
    for k in d['order']:
        b+=f'<h2 id="{k}">{V[k][1]} {V[k][0]}</h2><p class=sub>{h(d["intro"][k])}</p>'; m+=f'\n## {V[k][1]} {V[k][0]}\n\n{d["intro"][k]}\n'
        for c in [c for c in d['cards'] if c['v']==k]:
            b+=f'<div class="c {k}"><h3>{h(c["t"])}</h3><p class=m><b>Смысл.</b> {h(c["m"])}</p><p><b>{c.get("l","Что нашёл")}.</b> {h(c["w"])}</p><p class=r>→ {h(c["r"])}</p><details><summary>Где записано</summary>{h(c["s"])}</details></div>'
            m+=f'\n### {c["t"]}\n\n**Смысл.** {c["m"]}\n\n**{c.get("l","Что нашёл")}.** {c["w"]}\n\n→ **{c["r"]}**\n\n*Где записано: {c["s"]}*\n'
    for t,x in d['tail']:
        b+=f'<h2>{h(t)}</h2>'; m+=f'\n## {t}\n\n'
        if isinstance(x[0],list): H,M=table(x); b+=H; m+=M
        else: b+='<div class=lead><ul>'+''.join(f'<li>{h(i)}</li>' for i in x)+'</ul></div>'; m+=''.join(f'- {i}\n' for i in x)
    open(out+'.html','w').write(page(d['title'],b)); open(out+'.md','w').write(m); print(n,sum(n.values()))
